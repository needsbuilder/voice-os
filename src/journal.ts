// 일지: 누가 언제 무슨 말을 했고 어떤 호출이 있었는지 시각과 함께 남긴다.
// 시연 영상의 자막과 호출 표시는 이 파일의 실제 기록으로 만든다.
import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { ROOT } from "./config";

const DIR = join(ROOT, "recordings");
const FILE = join(DIR, "journal.jsonl");

export function journal(entry: Record<string, unknown>): void {
  try {
    mkdirSync(DIR, { recursive: true });
    appendFileSync(FILE, `${JSON.stringify({ at: Date.now(), ...entry })}\n`);
  } catch {}
}
