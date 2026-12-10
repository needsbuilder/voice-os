// 커널 계층: Qwen 실시간 모델과의 세션. 듣고, 도구를 고르고, 말로 답한다.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { config, realtimeEndpoint, ROOT } from "./config";
import { recordCall } from "./calllog";
import { journal } from "./journal";
import { newToolContext, runTool, toolDefinitions } from "./tools";
import type { ToolContext } from "./tools/types";
import { summarizeOutput, TextKernel } from "./textkernel";

export const INSTRUCTIONS = `너는 Voice OS다. 사용자의 맥에서 도는 음성 운영 계층이고, 사용자가 말로 시키면 파일을 찾아 실제로 실행한다.

말하기:
- 항상 한국어 존댓말로, 한두 문장으로 짧게 말한다. 목록을 길게 읽지 않는다.
- 파일 이름은 확장자와 밑줄을 읽지 않고 자연스럽게 풀어 말한다.
- 숫자, 날짜, 이름은 도구 결과에 적힌 것만 말한다. 결과에 없는 금액이나 조건을 덧붙이지 않는다.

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
- "받은 ...", "다운로드 받은 ...", "... 문서로 옮겨 줘"처럼 파일을 폴더로 옮겨 달라고 하면 find_files를 부르지 말고 곧바로 move_file을 호출한다. 옮긴 뒤 그 파일로 이어서 할 일(채우기, 열기, 읽기)이 있으면 move_file이 돌려준 path로 같은 차례에 이어서 한다.
- 양식(사업계획서, 신청서 등 한글 문서)을 채워 달라고 하면 그 양식의 path로 fill_form을 호출한다. path를 모르면 find_files로 먼저 찾는다. 끝나면 어떤 기록을 찾아 썼는지와 확인이 필요한 것을 한두 문장으로 말한다.
- 메모해 달라, 적어 둬라고 하면 write_note를 호출한다. 앞에서 찾았거나 계산한 결과를 적으라고 하면 그 값을 body에 넣는다. 텍스트 편집기는 쓰지 않는다.
- 코덱스나 클로드 코드에게 시켜 달라거나 웹사이트·기능을 만들어 달라, 코드를 고쳐 달라고 하면 되묻지 않고 바로 code_agent를 호출한다. 문서가 언급돼도 먼저 찾지 않는다(도구가 찾는다). 시킨 뒤에는 어떤 문서를 넘겼는지와 함께 "코덱스에게 시켜 놨어요"처럼 짧게 말한다.
- "메일 초안으로 붙여 줘"는 draft_mail을 호출한다. 받는 사람 주소는 find_files 결과에서 알 수 있으면 넣는다.
- 이 맥에 깔린 어떤 앱이든 다룰 수 있다. 앱을 열고, 닫고, 숨기는 것은 manage_app을 호출한다. 앱 이름은 사용자가 말한 그대로 넘긴다. 여러 앱을 한꺼번에 말하면 앱마다 호출한다.
- 앱 안에서 무언가를 하는 일(누르기, 적기, 메뉴 고르기, 계산하기, 검색하기 등)은 use_mac을 호출한다. app에는 사용자가 말한 앱 이름을, goal에는 그 앱에서 할 일을 구체적으로 적는다. 여러 일을 한꺼번에 시키면 tasks에 모두 넣어 한 번에 호출한다.
- 지금 켜져 있는 앱을 묻거나 "다 꺼 줘"처럼 대상이 분명하지 않으면 running_apps로 먼저 확인한다.
- 도구가 실패하면 실패했다고 솔직하게 말한다.

화면:
- 화면 이미지가 함께 오면 사용자가 지금 보고 있는 맥 화면이다. "이거", "지금 보이는 것"을 물으면 화면을 보고 답한다.`;

type Send = (event: Record<string, unknown>) => void;

// "열어 드릴게요", "열었습니다", "시켜 놨어요"처럼 실행을 말하는 문장
const CLAIMS_ACTION =
  /(열|띄우|띄워|보여|실행|붙여|적어|계산|만들|찾아|줄여|줄이|낮춰|낮추|높여|높이|키워|키우|올려|올리|꺼|켜|바꿔|바꾸|옮겨|채워|시켜)[^.?!]{0,14}(드릴게요|드리겠습니다|할게요|하겠습니다|볼게요|보겠습니다|놨어요|놓았어요|뒀어요|드렸어요)|열었습니다|열었어요|열어 ?드렸|실행했습니다|만들었습니다|붙였습니다|시켜 ?놨|시켜 ?뒀|시작했습니다/;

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
  // 세션이 끊겼다 다시 붙을 때 되살릴 대화 기록
  private history: { role: "user" | "assistant"; text: string }[] = [];
  private everConnected = false;
  private lastResponseAt = Date.now();
  private keepalive = false;
  private keepaliveTimer?: ReturnType<typeof setInterval>;
  private userSpeaking = false;
  // 맥 앱은 단축키를 누른 동안만 듣는 것이 기본이다. VOICE_OS_VAD=1이면 항상 듣기로 시작한다.
  private pushToTalk = !process.env.VOICE_OS_VAD;
  private toolsThisTurn = 0;
  private nudged = false;
  // 자막용: 말이 시작되고 끝난 시각
  private userStartAt = 0;
  private userEndAt = 0;
  private speechStartAt = 0;
  private speechBytes = 0;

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
      this.lastResponseAt = Date.now();
      this.keepalive = false;
      this.responding = false;
      this.pending = [];
      this.startKeepalive();
      recordCall({
        kind: "qwen",
        label: config.realtimeModel,
        detail: "실시간 세션 연결 (WebSocket)",
        ms: Math.round(performance.now() - started),
        ok: true,
      });
      this.updateSession();
      this.restoreHistory();
      this.everConnected = true;
    });

    ws.addEventListener("message", (message) => {
      if (this.ws !== ws) return;
      try {
        this.onEvent(JSON.parse(String(message.data)));
      } catch (error) {
        console.error("realtime event error", error);
      }
    });

    ws.addEventListener("close", (event) => {
      if (this.closed || this.ws !== ws) return;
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

  private updateSession(): void {
    this.send({
      type: "session.update",
      session: {
        modalities: ["text", "audio"],
        voice: config.voice,
        instructions: INSTRUCTIONS,
        // 눌러서 말하기에서는 서버가 말의 끝을 재지 않고, 키를 뗄 때 우리가 끊어 준다
        turn_detection: this.pushToTalk ? null : { type: "semantic_vad" },
        // 받아쓰기는 한국어로 고정한다. 짧은 말("응, 그걸로")이 다른 언어로 받아써지는 것을 막는다.
        input_audio_transcription: { model: config.asrModel, language: "ko" },
        audio: {
          input: { format: { type: "pcm", sample_rate: 16000 } },
          output: { voice: config.voice, format: { type: "pcm", sample_rate: 24000 } },
        },
        tools: toolDefinitions(),
      },
    });
  }

  // 다시 붙은 세션은 앞의 대화를 모른다. 글자로 되살려 준다.
  private restoreHistory(): void {
    if (!this.everConnected) return;
    for (const turn of this.history.slice(-14)) {
      this.send({
        type: "conversation.item.create",
        item: {
          type: "message",
          role: turn.role,
          content: [{ type: turn.role === "user" ? "input_text" : "text", text: turn.text }],
        },
      });
    }
    recordCall({
      kind: "qwen",
      label: config.realtimeModel,
      detail: `세션 다시 연결, 대화 ${Math.min(this.history.length, 14)}개 되살림`,
      ok: true,
    });
  }

  private remember(role: "user" | "assistant", text: string): void {
    if (!text.trim()) return;
    this.history.push({ role, text: text.slice(0, 1800) });
    if (this.history.length > 40) this.history.shift();
  }

  // 5분 동안 응답이 없으면 서버가 세션을 끊는다. 쉬는 동안 소리 없는 짧은 응답으로 이어 둔다.
  private startKeepalive(): void {
    clearInterval(this.keepaliveTimer);
    this.keepaliveTimer = setInterval(() => {
      if (!this.online || this.responding || this.userSpeaking || this.keepalive) return;
      if (Date.now() - this.lastResponseAt < 200_000) return;
      this.keepalive = true;
      this.send({
        type: "response.create",
        response: { modalities: ["text"], instructions: "마침표 하나만 출력한다. 도구를 호출하지 않는다." },
      });
    }, 20_000);
  }

  // 목소리 바꾸기. 대화 도중에도 다음 답부터 바뀐다.
  setVoice(name: string): void {
    config.voice = name;
    this.updateSession();
  }

  // 눌러서 말하기: 시끄러운 곳에서 잡음이 말로 잡히지 않게 한다
  setPushToTalk(on: boolean): void {
    if (this.pushToTalk === on) return;
    this.pushToTalk = on;
    // 듣던 소리가 남아 있으면 서버가 방식 바꾸기를 거절한다. 먼저 비운다.
    this.send({ type: "input_audio_buffer.clear" });
    this.updateSession();
    this.toClient({ type: "mode", pushToTalk: on });
  }

  talk(down: boolean, cancel = false): void {
    if (!this.pushToTalk || !this.online) return;
    if (!down && cancel) {
      // 스치듯 눌린 것: 들은 것을 버리고 아무 일도 하지 않는다
      this.userSpeaking = false;
      this.send({ type: "input_audio_buffer.clear" });
      this.toClient({ type: "state", state: "listening" });
      return;
    }
    if (down) {
      this.userStartAt = Date.now();
      this.interrupt();
      this.send({ type: "input_audio_buffer.clear" });
      this.userSpeaking = true;
      this.toClient({ type: "state", state: "hearing" });
    } else {
      this.userEndAt = Date.now();
      this.userSpeaking = false;
      try {
        writeFileSync(join(ROOT, "tmp", "last-utterance.pcm"), Buffer.concat(this.heard));
      } catch {}
      this.heard = [];
      this.beginTurn();
      this.send({ type: "input_audio_buffer.commit" });
      this.send({ type: "response.create" });
      this.toClient({ type: "state", state: "thinking" });
    }
  }

  private beginTurn(): void {
    this.ctx.turn++;
    this.toolsThisTurn = 0;
    this.nudged = false;
    this.turnStartedAt = performance.now();
    this.firstAudioLogged = false;
  }

  // 새 대화: 기억을 지우고 실시간 세션을 새로 연다
  reset(): void {
    this.history = [];
    this.everConnected = false;
    this.pending = [];
    this.ctx.lastHits = [];
    this.ctx.currentFile = undefined;
    this.ctx.offered.clear();
    this.ctx.turn = 0;
    const old = this.ws;
    this.ws = undefined;
    this.closed = true;
    try {
      old?.close();
    } catch {}
    this.closed = false;
    this.connect();
  }

  snapshot(): Record<string, unknown> {
    return {
      type: "state",
      state: this.online ? (this.responding ? "speaking" : "listening") : "offline",
      model: config.realtimeModel,
      pushToTalk: this.pushToTalk,
    };
  }

  close(): void {
    this.closed = true;
    clearInterval(this.keepaliveTimer);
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

  // 진단용: 마지막으로 들은 말의 소리를 tmp/last-utterance.pcm에 남긴다 (16kHz 16비트 모노)
  private heard: Buffer[] = [];

  appendAudio(base64: string): void {
    if (this.pushToTalk && this.userSpeaking) this.heard.push(Buffer.from(base64, "base64"));
    this.send({ type: "input_audio_buffer.append", audio: base64 });
  }

  appendImage(base64Jpeg: string): void {
    this.send({ type: "input_image_buffer.append", image: base64Jpeg });
  }

  // 글자 입력 예비 경로: 같은 실시간 세션에 글자로 넣는다
  sendText(text: string): void {
    this.beginTurn();
    this.userEndAt = 0;
    this.remember("user", text);
    journal({ t: "user", start: Date.now(), end: Date.now(), text, typed: true });
    if (!this.online) {
      void this.fallback.sendText(text);
      return;
    }
    this.interrupt();
    this.toClient({ type: "user", text, final: true });
    this.send({
      type: "conversation.item.create",
      item: { type: "message", role: "user", content: [{ type: "input_text", text }] },
    });
    this.send({ type: "response.create" });
  }

  interrupt(): void {
    if (this.responding) {
      this.send({ type: "response.cancel" });
      journal({ t: "cut" });
    }
    this.toClient({ type: "flush" });
  }

  private async onEvent(event: any): Promise<void> {
    // 세션 유지용 응답은 화면에도 기록에도 남기지 않는다
    if (this.keepalive && event.type.startsWith("response.")) {
      if (event.type === "response.done") {
        this.keepalive = false;
        this.lastResponseAt = Date.now();
      }
      return;
    }
    switch (event.type) {
      case "session.created":
        this.toClient({ type: "state", state: "ready", model: config.realtimeModel });
        break;
      case "session.updated":
        this.toClient({ type: "state", state: "listening", model: config.realtimeModel });
        break;
      case "input_audio_buffer.speech_started":
        // 끼어들기: 말하던 것을 멈추고 듣는다
        this.userSpeaking = true;
        this.userStartAt = Date.now();
        this.interrupt();
        this.toClient({ type: "state", state: "hearing" });
        break;
      case "input_audio_buffer.speech_stopped":
        this.userEndAt = Date.now();
        this.userSpeaking = false;
        this.beginTurn();
        this.toClient({ type: "state", state: "thinking" });
        break;
      case "conversation.item.input_audio_transcription.delta":
        this.toClient({ type: "user", text: `${event.text ?? ""}${event.stash ?? ""}`, final: false });
        break;
      case "conversation.item.input_audio_transcription.completed":
        // 글자로 넣은 차례에는 받아쓸 소리가 없다. 빈 소리에서 나온 헛글자는 버린다.
        if (!this.userEndAt || !String(event.transcript ?? "").trim()) break;
        recordCall({
          kind: "qwen",
          label: config.asrModel,
          detail: "받아쓰기",
          ok: true,
          result: String(event.transcript ?? "").slice(0, 80),
        });
        this.remember("user", String(event.transcript ?? ""));
        if (event.transcript) journal({ t: "user", start: this.userStartAt, end: this.userEndAt || Date.now(), text: event.transcript });
        this.toClient({ type: "user", text: event.transcript ?? "", final: true });
        break;
      case "response.created":
        this.responding = true;
        this.assistantText = "";
        this.speechStartAt = 0;
        this.speechBytes = 0;
        break;
      case "response.audio.delta":
        if (!this.firstAudioLogged && this.turnStartedAt) {
          this.firstAudioLogged = true;
          this.toClient({ type: "latency", firstAudioMs: Math.round(performance.now() - this.turnStartedAt) });
        }
        if (!this.speechStartAt) this.speechStartAt = Date.now();
        this.speechBytes += Math.floor((String(event.delta).length * 3) / 4);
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
        this.lastResponseAt = Date.now();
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

    this.remember("assistant", this.assistantText);
    if (this.assistantText.trim() && this.speechStartAt) {
      // 24kHz 16비트 모노: 1초에 48,000바이트
      journal({ t: "assistant", start: this.speechStartAt, ms: Math.round(this.speechBytes / 48), text: this.assistantText.trim() });
    }
    if (!calls.length) {
      // 하겠다고 말만 하고 도구를 부르지 않았으면 한 번 더 시킨다
      if (!this.toolsThisTurn && !this.nudged && CLAIMS_ACTION.test(this.assistantText) && !/[?？]\s*$|까요\W*$/.test(this.assistantText.trim())) {
        this.nudged = true;
        recordCall({ kind: "qwen", label: config.realtimeModel, detail: "말만 하고 실행하지 않음, 도구 호출을 다시 요청", ok: true });
        this.send({
          type: "conversation.item.create",
          item: {
            type: "message",
            role: "user",
            content: [{ type: "input_text", text: "(시스템 알림) 방금 하겠다고 말한 동작이 아직 실행되지 않았다. 설명하지 말고 지금 바로 해당 도구를 호출하라." }],
          },
        });
        this.send({ type: "response.create" });
        this.toClient({ type: "state", state: "working" });
        return;
      }
      this.toClient({ type: "state", state: "listening" });
      return;
    }

    this.toolsThisTurn += calls.length;
    this.toClient({ type: "state", state: "working" });
    for (const call of calls) {
      this.toClient({ type: "tool", name: call.name, args: call.arguments, status: "running" });
      const output = await runTool(call.name, call.arguments, this.ctx);
      this.toClient({ type: "tool", name: call.name, args: call.arguments, status: "done", summary: summarizeOutput(output) });
      this.remember("assistant", `(도구 ${call.name} 실행 결과) ${output}`);
      this.send({
        type: "conversation.item.create",
        item: { type: "function_call_output", call_id: call.call_id, output },
      });
    }
    this.send({ type: "response.create" });
  }
}
