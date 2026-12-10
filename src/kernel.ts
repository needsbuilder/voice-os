// 커널 계층: Qwen 실시간 모델과의 세션. 듣고, 도구를 고르고, 말로 답한다.
import { config, realtimeEndpoint } from "./config";
import { recordCall } from "./calllog";
import { newToolContext, runTool, toolDefinitions } from "./tools";
import type { ToolContext } from "./tools/types";

export const INSTRUCTIONS = `너는 Voice OS다. 사용자의 맥에서 도는 음성 운영 계층이고, 사용자가 말로 시키면 파일을 찾아 실제로 실행한다.

규칙:
- 항상 한국어 존댓말로, 한두 문장으로 짧게 말한다. 목록을 길게 읽지 않는다.
- 파일, 문서, 카톡, 메일, 금액, 계약 조건에 관한 말은 반드시 find_files를 먼저 호출해 찾는다. 기억이나 추측으로 답하지 않는다.
- 사용자가 열어 달라고 하면 find_files로 찾은 뒤 open_file을 호출한다. 찾은 결과가 분명하면 되묻지 않고 바로 연다.
- find_files 결과에 versions가 있으면 열기 전에 반드시 되묻는다. 예: "최종본이 세 개 있는데, 11월 14일 수정본으로 열까요?"
- 사용자가 "이거", "그 파일", "방금 그거"라고 하면 직전에 다룬 파일이다.
- 도구가 실패하면 실패했다고 솔직하게 말한다.
- 파일 이름을 말할 때는 확장자와 밑줄을 읽지 않고 자연스럽게 풀어 말한다.`;

type Send = (event: Record<string, unknown>) => void;

// 도구 결과를 화면 한 줄로 줄인다
function summarize(output: string): string {
  try {
    const o = JSON.parse(output);
    if (o.error) return `실패: ${o.error}`;
    if (o.results) {
      const versions = o.versions?.files?.length;
      return `${o.results.length}개 찾음${versions ? ` · 같은 문서의 버전 ${versions}개` : ""}`;
    }
    if (o.answer) return String(o.answer);
    if (o.opened) return `${o.opened} 열림`;
    if (o.revealed) return `Finder에 표시`;
    if (o.launched) return `${o.launched} 실행됨`;
    if (o.drafted) return `초안 작성 · 받는 사람 ${o.drafted.to ?? ""} · 첨부 ${o.drafted.attachment ?? ""}`;
    if (o.done) return `${o.done} 완료`;
    if (o.note) return String(o.note);
    return "완료";
  } catch {
    return "완료";
  }
}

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

  constructor(private toClient: Send) {
    this.ctx = newToolContext((event) => this.toClient(event));
  }

  connect(): void {
    const started = performance.now();
    const ws = new WebSocket(realtimeEndpoint(), {
      headers: { Authorization: `Bearer ${config.apiKey}` },
    } as any);
    this.ws = ws;

    ws.addEventListener("open", () => {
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
      recordCall({
        kind: "qwen",
        label: config.realtimeModel,
        detail: "실시간 세션 끊김",
        ok: false,
        result: `code ${event.code} ${event.reason ?? ""}`.trim(),
      });
      this.toClient({ type: "state", state: "offline" });
    });

    ws.addEventListener("error", () => {
      this.toClient({ type: "state", state: "offline" });
    });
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
      this.toClient({ type: "tool", name: call.name, args: call.arguments, status: "done", summary: summarize(output) });
      this.send({
        type: "conversation.item.create",
        item: { type: "function_call_output", call_id: call.call_id, output },
      });
    }
    this.send({ type: "response.create" });
  }
}
