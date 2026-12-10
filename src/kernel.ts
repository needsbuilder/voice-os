// 커널 계층: Qwen 실시간 모델과의 세션. 듣고, 도구를 고르고, 말로 답한다.
import { config, realtimeEndpoint } from "./config";
import { recordCall } from "./calllog";
import { newToolContext, runTool, toolDefinitions } from "./tools";
import type { ToolContext } from "./tools/types";
import { summarizeOutput, TextKernel } from "./textkernel";

export const INSTRUCTIONS = `너는 Voice OS다. 사용자의 맥에서 도는 음성 운영 계층이고, 사용자가 말로 시키면 파일을 찾아 실제로 실행한다.

말하기:
- 항상 한국어 존댓말로, 한두 문장으로 짧게 말한다. 목록을 길게 읽지 않는다.
- 파일 이름은 확장자와 밑줄을 읽지 않고 자연스럽게 풀어 말한다.

찾기:
- 파일, 문서, 카톡, 메일, 금액, 계약 조건에 관한 말에는 매번 find_files를 새로 호출한다. 앞선 결과나 기억, 추측으로 답하지 않는다.
- find_files 결과에 versions가 있고 사용자가 버전을 특정하지 않았으면, 열기 전에 반드시 되묻는다. 개수와 날짜는 versions.files에 있는 그대로 말하고 가장 최근 수정본을 제안한다. 예: "버전이 세 개 있는데, 가장 최근인 11월 14일 수정본으로 열까요?"
- 사용자가 "초안", "v3", "최신 버전"처럼 버전을 특정했거나 versions가 없으면 되묻지 않고 바로 실행한다.

실행:
- 열기, Finder에서 보여 주기, 앱 실행, 메일 초안, 화면 조작은 반드시 해당 도구를 호출해서 한다. 도구를 호출하지 않았으면 "열었습니다", "열어 드릴게요"라고 말하지 않는다.
- 사용자가 "응", "그래", "그걸로 열어 줘"처럼 확인하면 곧바로 open_file을 호출한다. path에는 직전에 제안한 파일의 path를 넣는다.
- open_file이 needs_confirmation을 돌려주면 아직 열리지 않은 것이다. note대로 되묻고, 사용자가 답하면 open_file을 다시 호출한다.
- 사용자가 열어 달라고 하면 find_files로 찾은 다음 같은 차례에 open_file까지 호출한다.
- "이거", "그 파일", "방금 그거"는 직전에 다룬 파일이다. path를 비우면 그 파일로 처리된다.
- 파일 내용(총액, 조건, 요약)을 물으면 read_file을 호출하고 그 answer를 그대로 전한다.
- "메일 초안으로 붙여 줘"는 draft_mail을 호출한다. 받는 사람 주소는 find_files 결과에서 알 수 있으면 넣는다.
- 전용 도구가 없는 앱 조작(계산기로 계산, 텍스트 편집기에 적기 등)은 use_mac을 호출한다. 여러 일을 한꺼번에 시키면 tasks에 모두 넣어 한 번에 호출한다.
- 도구가 실패하면 실패했다고 솔직하게 말한다.

화면:
- 화면 이미지가 함께 오면 사용자가 지금 보고 있는 맥 화면이다. "이거", "지금 보이는 것"을 물으면 화면을 보고 답한다.`;

type Send = (event: Record<string, unknown>) => void;

interface PendingCall {
  call_id: string;
  name: string;
  arguments: string;
}

export class Kernel {
  private ws?: WebSocket;
  private ctx: ToolContext;
  private pending: PendingCall[] = [];
  private responding = false;
  private closed = false;
  private turnStartedAt = 0;
  private firstAudioLogged = false;
  private assistantText = "";
  private fallback: TextKernel;
  private retries = 0;

  constructor(private toClient: Send) {
    this.ctx = newToolContext((event) => this.toClient(event));
    this.fallback = new TextKernel(toClient, this.ctx);
  }

  connect(): void {
    const started = performance.now();
    const ws = new WebSocket(realtimeEndpoint(), {
      headers: { Authorization: `Bearer ${config.apiKey}` },
    } as any);
    this.ws = ws;

    ws.addEventListener("open", () => {
      this.retries = 0;
      recordCall({
        kind: "qwen",
        label: config.realtimeModel,
        detail: "실시간 세션 연결 (WebSocket)",
        ms: Math.round(performance.now() - started),
        ok: true,
      });
      this.send({
        type: "session.update",
        session: {
          modalities: ["text", "audio"],
          voice: config.voice,
          instructions: INSTRUCTIONS,
          turn_detection: { type: "semantic_vad" },
          input_audio_transcription: { model: config.asrModel },
          audio: {
            input: { format: { type: "pcm", sample_rate: 16000 } },
            output: { voice: config.voice, format: { type: "pcm", sample_rate: 24000 } },
          },
          tools: toolDefinitions(),
        },
      });
    });

    ws.addEventListener("message", (message) => {
      try {
        this.onEvent(JSON.parse(String(message.data)));
      } catch (error) {
        console.error("realtime event error", error);
      }
    });

    ws.addEventListener("close", (event) => {
      if (this.closed) return;
      if (this.retries === 0) recordCall({
        kind: "qwen",
        label: config.realtimeModel,
        detail: "실시간 세션 끊김",
        ok: false,
        result: `code ${event.code} ${event.reason ?? ""}`.trim(),
      });
      this.toClient({ type: "state", state: "offline" });
      // 실시간 모델이 막혀도 글자 입력은 예비 커널로 계속 받는다. 그동안 다시 붙어 본다.
      if (this.retries++ < 20) setTimeout(() => !this.closed && this.connect(), 3000);
    });

    ws.addEventListener("error", () => {});
  }

  close(): void {
    this.closed = true;
    try {
      this.ws?.close();
    } catch {}
  }

  get online(): boolean {
    return this.ws?.readyState === WebSocket.OPEN;
  }

  private send(event: Record<string, unknown>): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(event));
  }

  appendAudio(base64: string): void {
    this.send({ type: "input_audio_buffer.append", audio: base64 });
  }

  appendImage(base64Jpeg: string): void {
    this.send({ type: "input_image_buffer.append", image: base64Jpeg });
  }

  // 글자 입력 예비 경로: 같은 실시간 세션에 글자로 넣는다
  sendText(text: string): void {
    this.ctx.turn++;
    if (!this.online) {
      void this.fallback.sendText(text);
      return;
    }
    this.interrupt();
    this.turnStartedAt = performance.now();
    this.firstAudioLogged = false;
    this.toClient({ type: "user", text, final: true });
    this.send({
      type: "conversation.item.create",
      item: { type: "message", role: "user", content: [{ type: "input_text", text }] },
    });
    this.send({ type: "response.create" });
  }

  interrupt(): void {
    if (this.responding) this.send({ type: "response.cancel" });
    this.toClient({ type: "flush" });
  }

  private async onEvent(event: any): Promise<void> {
    switch (event.type) {
      case "session.created":
        this.toClient({ type: "state", state: "ready", model: config.realtimeModel });
        break;
      case "session.updated":
        this.toClient({ type: "state", state: "listening", model: config.realtimeModel });
        break;
      case "input_audio_buffer.speech_started":
        // 끼어들기: 말하던 것을 멈추고 듣는다
        this.interrupt();
        this.toClient({ type: "state", state: "hearing" });
        break;
      case "input_audio_buffer.speech_stopped":
        this.ctx.turn++;
        this.turnStartedAt = performance.now();
        this.firstAudioLogged = false;
        this.toClient({ type: "state", state: "thinking" });
        break;
      case "conversation.item.input_audio_transcription.delta":
        this.toClient({ type: "user", text: `${event.text ?? ""}${event.stash ?? ""}`, final: false });
        break;
      case "conversation.item.input_audio_transcription.completed":
        recordCall({
          kind: "qwen",
          label: config.asrModel,
          detail: "받아쓰기",
          ok: true,
          result: String(event.transcript ?? "").slice(0, 80),
        });
        this.toClient({ type: "user", text: event.transcript ?? "", final: true });
        break;
      case "response.created":
        this.responding = true;
        this.assistantText = "";
        break;
      case "response.audio.delta":
        if (!this.firstAudioLogged && this.turnStartedAt) {
          this.firstAudioLogged = true;
          this.toClient({ type: "latency", firstAudioMs: Math.round(performance.now() - this.turnStartedAt) });
        }
        this.toClient({ type: "audio", data: event.delta });
        this.toClient({ type: "state", state: "speaking" });
        break;
      case "response.audio_transcript.delta":
      case "response.text.delta":
        this.assistantText += event.delta ?? "";
        this.toClient({ type: "assistant", text: this.assistantText, final: false });
        break;
      case "response.audio_transcript.done":
      case "response.text.done":
        this.toClient({ type: "assistant", text: event.transcript ?? event.text ?? this.assistantText, final: true });
        break;
      case "response.function_call_arguments.done":
        this.pending.push({ call_id: event.call_id, name: event.name, arguments: event.arguments ?? "{}" });
        break;
      case "response.done":
        this.responding = false;
        await this.afterResponse(event);
        break;
      case "error":
        // 취소할 응답이 없을 때 나는 오류는 흘려보낸다
        if (/cancel|no active response/i.test(JSON.stringify(event.error ?? ""))) break;
        recordCall({
          kind: "qwen",
          label: config.realtimeModel,
          detail: "오류",
          ok: false,
          result: String(event.error?.message ?? JSON.stringify(event.error)).slice(0, 200),
        });
        this.toClient({ type: "error", message: event.error?.message ?? "실시간 모델 오류" });
        break;
    }
  }

  private async afterResponse(event: any): Promise<void> {
    const usage = event.response?.usage;
    const calls = this.pending;
    this.pending = [];

    recordCall({
      kind: "qwen",
      label: config.realtimeModel,
      detail: calls.length ? `도구 선택: ${calls.map((c) => c.name).join(", ")}` : "음성 응답",
      ok: event.response?.status !== "failed",
      tokens: usage?.total_tokens,
      result: [
        calls.length ? calls.map((c) => c.arguments).join(" ").slice(0, 90) : this.assistantText.slice(0, 70),
      ]
        .filter(Boolean)
        .join(" · "),
    });
    if (usage) this.toClient({ type: "usage", usage });

    if (!calls.length) {
      this.toClient({ type: "state", state: "listening" });
      return;
    }

    this.toClient({ type: "state", state: "working" });
    for (const call of calls) {
      this.toClient({ type: "tool", name: call.name, args: call.arguments, status: "running" });
      const output = await runTool(call.name, call.arguments, this.ctx);
      this.toClient({ type: "tool", name: call.name, args: call.arguments, status: "done", summary: summarizeOutput(output) });
      this.send({
        type: "conversation.item.create",
        item: { type: "function_call_output", call_id: call.call_id, output },
      });
    }
    this.send({ type: "response.create" });
  }
}
