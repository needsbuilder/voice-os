// 시연 녹화에 얹을 자막을 일지(recordings/journal.jsonl)의 실제 기록으로 만든다.
// 아래쪽: 사람이 한 말과 Voice OS의 답. 왼쪽 위: 그 순간 일어난 Qwen·AutoRAG·macOS 호출.
// 사용: bun scripts/subtitles.ts <녹화 시작 시각(ms)> <길이(초)> <out.ass>
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [startArg, lengthArg, out = "tmp/demo.ass"] = process.argv.slice(2);
const t0 = Number(startArg);
const length = Number(lengthArg);
const journal = readFileSync(join(import.meta.dir, "..", "recordings", "journal.jsonl"), "utf8")
  .split("\n")
  .filter(Boolean)
  .map((line) => JSON.parse(line))
  .filter((entry) => entry.at >= t0 - 2000 && entry.at <= t0 + length * 1000);

const stamp = (seconds: number) => {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  return `${h}:${String(m).padStart(2, "0")}:${(s % 60).toFixed(2).padStart(5, "0")}`;
};
const clean = (text: string) => String(text).replace(/\s+/g, " ").replace(/[{}]/g, "").trim();

const lines: string[] = [];
const add = (style: string, from: number, to: number, text: string) => {
  if (to <= 0 || from >= length) return;
  lines.push(`Dialogue: 0,${stamp(from)},${stamp(Math.min(to, length))},${style},,0,0,0,,${text}`);
};

// 긴 답은 문장 단위로 나눠 말하는 속도에 맞춘다
function sentences(text: string): string[] {
  const parts = clean(text).match(/[^.!?]+[.!?]*/g) ?? [clean(text)];
  const merged: string[] = [];
  for (const part of parts.map((p) => p.trim()).filter(Boolean)) {
    if (merged.length && (merged.at(-1)!.length < 14 || part.length < 8)) merged[merged.length - 1] += ` ${part}`;
    else merged.push(part);
  }
  return merged;
}

let slot = 0;
for (const entry of journal) {
  if (entry.t === "user" && !entry.typed) {
    add("User", (entry.start - t0) / 1000, (entry.end - t0) / 1000 + 0.5, `“${clean(entry.text)}”`);
  } else if (entry.t === "assistant") {
    const parts = sentences(entry.text);
    const total = parts.reduce((sum, part) => sum + part.length, 0) || 1;
    let at = (entry.start - t0) / 1000;
    for (const part of parts) {
      const span = (entry.ms / 1000) * (part.length / total);
      add("Voice", at, at + span, part);
      at += span;
    }
  } else if (entry.t === "call" && entry.ok) {
    let text = "";
    if (entry.kind === "autorag" && entry.label !== "파일 변화 감지") {
      const ms = entry.ms ? ` · ${(entry.ms / 1000).toFixed(1)}s` : "";
      text = `{\\c&H7FD45C&\\b1}AutoRAG{\\b0\\c&HFFFFFF&}  ${clean(entry.label)} ${clean(entry.detail).replace(" --top-k 8", "")}  {\\c&HC8C8C8&}→ ${clean(entry.result ?? "")}${ms}`;
    } else if (entry.kind === "autorag") {
      text = `{\\c&H7FD45C&\\b1}AutoRAG{\\b0\\c&HFFFFFF&}  새 파일 감지 · ${clean(entry.detail)}`;
    } else if (entry.kind === "qwen" && !/세션|받아쓰기/.test(entry.detail)) {
      text = `{\\c&HFF969A&\\b1}Qwen{\\b0\\c&HFFFFFF&}  ${clean(entry.label)}  {\\c&HC8C8C8&}${clean(entry.detail)}`;
    } else if (entry.kind === "driver" && !/session|badge|cursor_enabled|list_windows|get_window_state|launch_app/.test(entry.label)) {
      text = `{\\c&HFFAE6B&\\b1}macOS{\\b0\\c&HFFFFFF&}  ${clean(entry.label)}  {\\c&HC8C8C8&}${clean(entry.detail).slice(0, 48)}`;
    }
    if (!text) continue;
    const at = (entry.at - t0) / 1000;
    // 세 줄을 돌려 쓴다
    const y = 150 + (slot++ % 3) * 46;
    add("Call", at, at + 3.2, `{\\pos(64,${y})\\fad(120,200)}${text.slice(0, 220)}`);
  }
}

const header = `[Script Info]
ScriptType: v4.00+
PlayResX: 1920
PlayResY: 1080
WrapStyle: 0
ScaledBorderAndShadow: yes

[V4+ Styles]
Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding
Style: User,Paperlogy,40,&H00E6E6E6,&H00FFFFFF,&HC0101010,&HC0101010,0,0,0,0,100,100,0,0,3,10,0,2,160,160,112,1
Style: Voice,Paperlogy,46,&H00FFFFFF,&H00FFFFFF,&HC0101010,&HC0101010,1,0,0,0,100,100,0,0,3,10,0,2,160,160,46,1
Style: Call,D2Coding,27,&H00FFFFFF,&H00FFFFFF,&HB0101010,&HB0101010,0,0,0,0,100,100,0,0,3,7,0,7,64,64,64,1

[Events]
Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text
`;
writeFileSync(out, header + lines.join("\n") + "\n");
console.log(`${lines.length}줄 -> ${out}`);
