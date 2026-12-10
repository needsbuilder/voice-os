// 예비 커널: 실시간 음성 모델이 막혔을 때 글자 모델(qwen3.8-flash)로 같은 도구를 돌린다.
import { INSTRUCTIONS } from "./kernel";
import { chat, type ChatMessage } from "./qwen";
import { runTool, toolDefinitions } from "./tools";
import { speak } from "./tts";
import type { ToolContext } from "./tools/types";

type Send = (event: Record<string, unknown>) => void;

export class TextKernel {
  private messages: ChatMessage[] = [{ role: "system", content: INSTRUCTIONS }];
  private busy = false;

  constructor(
    private toClient: Send,
    private ctx: ToolContext,
  ) {}

  async sendText(text: string): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    this.toClient({ type: "user", text, final: true });
    this.toClient({ type: "state", state: "thinking" });
    this.messages.push({ role: "user", content: text });
    try {
      for (let turn = 0; turn < 6; turn++) {
        const { message } = await chat(this.messages, {
          purpose: turn === 0 ? "예비 커널: 도구 선택" : "예비 커널: 답변",
          tools: toolDefinitions(),
          maxTokens: 400,
        });
        this.messages.push(message);
        const calls = message.tool_calls ?? [];
        if (!calls.length) {
          const answer = (message.content ?? "").replace(/\*\*/g, "");
          this.toClient({ type: "assistant", text: answer, final: true });
          const pcm = answer ? await speak(answer) : undefined;
          if (pcm) {
            this.toClient({ type: "state", state: "speaking" });
            for (let at = 0; at < pcm.length; at += 9600) {
              this.toClient({ type: "audio", data: Buffer.from(pcm.subarray(at, at + 9600)).toString("base64") });
            }
          }
          break;
        }
        this.toClient({ type: "state", state: "working" });
        for (const call of calls) {
          const { name, arguments: args } = call.function;
          this.toClient({ type: "tool", name, args, status: "running" });
          const output = await runTool(name, args, this.ctx);
          this.toClient({ type: "tool", name, args, status: "done", summary: summarizeOutput(output) });
          this.messages.push({ role: "tool", tool_call_id: call.id, content: output });
        }
      }
    } catch (error) {
      this.toClient({ type: "error", message: error instanceof Error ? error.message : String(error) });
    }
    this.busy = false;
    this.toClient({ type: "state", state: "text-only" });
  }
}

// 도구 결과를 화면 한 줄로 줄인다
export function summarizeOutput(output: string): string {
  try {
    const o = JSON.parse(output);
    if (o.error) return `실패: ${o.error}`;
    if (o.results && o.results[0]?.app) {
      const ok = o.results.filter((r: any) => r.ok).length;
      return `${o.results.length}개 중 ${ok}개 완료 · ${o.results.map((r: any) => r.result).filter(Boolean).join(" / ")}`.slice(0, 160);
    }
    if (o.results) {
      const versions = o.versions?.files?.length;
      return `${o.results.length}개 찾음${versions ? ` · 같은 문서의 버전 ${versions}개` : ""}`;
    }
    if (o.moved) return `${o.moved} → ${o.to} 폴더`;
    if (o.noted) return `${o.where}에 "${o.noted}" 적음`;
    if (o.started) return `${o.started} 시작 · ${o.project}`;
    if (o.saved) return `${o.saved} 저장 · ${o.filled}개 항목 작성 · 찾아 쓴 기록 ${(o.sources ?? []).length}개`;
    if (o.needs_confirmation) return `버전 ${o.versions?.length ?? ""}개 · 되묻는 중`;
    if (o.answer) return String(o.answer);
    if (o.opened) return `${o.opened} 열림`;
    if (o.revealed) return "Finder에 표시";
    if (o.launched) return `${o.launched} 실행됨`;
    if (o.quit) return `${o.quit} 종료됨`;
    if (o.hidden) return `${o.hidden} 숨김`;
    if (o.running) return `켜져 있는 앱 ${o.running.length}개`;
    if (o.drafted) return `초안 작성 · 받는 사람 ${o.drafted.to ?? ""} · 첨부 ${o.drafted.attachment ?? ""}`;
    if (o.done) return `${o.done} 완료`;
    if (o.note) return String(o.note);
    return "완료";
  } catch {
    return "완료";
  }
}
