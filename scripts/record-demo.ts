// ElevenLabs Oki 음성(PCM)을 실제 Voice OS 커널로 스트리밍해 화면 녹화를 원샷으로 찍는다.
// 사용: bun scripts/record-demo.ts
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../src/config";

const PORT = process.env.PORT ?? "4173";
const VO_DIR = join(ROOT, "tmp", "demo-vo");
const CHUNK = 3200; // 16kHz 16-bit mono 100ms
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const b64 = (buf: Uint8Array) => Buffer.from(buf).toString("base64");

async function runCmd(cmd: string[]) {
  const p = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: out.trim(), err: err.trim() };
}

async function clearStage() {
  await runCmd(["osascript", "-e", 'tell application "Finder" to close every window']).catch(() => {});
  const mailRunning = (await runCmd(["pgrep", "-x", "Mail"])).code === 0;
  if (mailRunning) {
    await runCmd(["osascript", "-e", 'tell application "Mail" to close every outgoing message saving no']).catch(() => {});
  }
  await runCmd([
    "osascript",
    "-e",
    'tell application "System Events" to repeat with p in (every application process whose visible is true and name is not "Finder" and name is not "VoiceOS")\ntry\nset visible of p to false\nend try\nend repeat',
  ]).catch(() => {});
  await sleep(600);
}

async function cleanupBeforeDemo() {
  // 1. 양식 파일 원복 확인
  const inboxFile = join(ROOT, "demo-inbox", "2027_예비창업패키지_사업계획서_양식.hwpx");
  const movedFile = join(ROOT, "demo-data", "문서", "2027_예비창업패키지_사업계획서_양식.hwpx");
  const filledFile = join(ROOT, "demo-data", "문서", "2027_예비창업패키지_사업계획서_작성본.hwpx");
  if (!existsSync(inboxFile) && existsSync(movedFile)) {
    await runCmd(["mv", movedFile, inboxFile]);
  }
  if (existsSync(movedFile)) rmSync(movedFile, { force: true });
  if (existsSync(filledFile)) rmSync(filledFile, { force: true });

  // 2. 데모 코딩 폴더 비우기
  const proj = join(homedir(), "voice-os-demo");
  rmSync(proj, { recursive: true, force: true });
  mkdirSync(proj, { recursive: true });

  // 3. 열린 데모 앱 창 정리 + 다른 앱 모두 숨기기 (Terminal은 AppleScript로 건드리지 않고 실행 중일 때만 조용히 종료)
  await runCmd(["pkill", "-x", "Terminal"]).catch(() => {});
  await clearStage();
  await sleep(400);
}

async function restoreAfterDemo() {
  await runCmd([
    "osascript",
    "-e",
    'tell application "System Events" to repeat with p in (every application process whose name contains "T3")\ntry\nset visible of p to true\nend try\nend repeat',
  ]).catch(() => {});
}

async function main() {
  const manifestPath = join(VO_DIR, "manifest.json");
  if (!existsSync(manifestPath)) {
    console.error("먼저 bun scripts/make-demo-vo.ts 를 실행하세요.");
    process.exit(1);
  }
  const allLines: { id: string; text: string; mp3: string; pcm: string; durationSec: number }[] = JSON.parse(
    readFileSync(manifestPath, "utf8"),
  );
  const onlyIds = process.env.DEMO_IDS ? new Set(process.env.DEMO_IDS.split(",")) : undefined;
  const lines = onlyIds ? allLines.filter((l) => onlyIds.has(l.id)) : allLines;

  console.log("[demo] 화면 및 데모 파일 초기화 중...");
  await cleanupBeforeDemo();

  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  let state = "";
  let turnSpeaking = false;
  let turnDone = false;
  let lastAssistant = "";
  let recordingFile = "";
  let recordStartAt = 0;

  ws.addEventListener("message", (ev) => {
    let msg: any;
    try {
      msg = JSON.parse(String(ev.data));
    } catch {
      return;
    }
    if (msg.type === "audio" || msg.type === "calls") return;
    if (msg.type === "state") {
      const prev = state;
      state = msg.state;
      if (state === "speaking") turnSpeaking = true;
      if (prev === "speaking" && state === "listening") turnDone = true;
    } else if (msg.type === "assistant") {
      lastAssistant = String(msg.text ?? "");
      console.log(`  [VoiceOS] ${lastAssistant}`);
    } else if (msg.type === "user") {
      console.log(`  [ASR] ${msg.text}`);
    } else if (msg.type === "tool") {
      console.log(`  [Tool] ${msg.name}(${JSON.stringify(msg.args ?? {}).slice(0, 80)})`);
    } else if (msg.type === "opened") {
      console.log(`  [Opened] ${msg.name}`);
    }
  });

  await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));

  // 새 대화 초기화
  ws.send(JSON.stringify({ type: "reset" }));
  await sleep(1200);
  ws.send(JSON.stringify({ type: "mode", pushToTalk: true }));
  await sleep(400);

  // 녹화 시작 트리거 + journal.jsonl에서 실제 녹화 시작 시각 감지
  const journalFile = join(ROOT, "recordings", "journal.jsonl");
  const prevLen = existsSync(journalFile) ? readFileSync(journalFile, "utf8").length : 0;
  console.log("[demo] 화면 녹화 시작 요청...");
  ws.send(JSON.stringify({ type: "shell_do", do: "record" }));

  for (let i = 0; i < 40; i++) {
    await sleep(200);
    if (existsSync(journalFile)) {
      const tail = readFileSync(journalFile, "utf8").slice(prevLen);
      const m = tail.match(/\{"at":(\d+),.*"note":"recording (take-[^"]+\.mov)"\}/);
      if (m) {
        recordStartAt = Number(m[1]);
        recordingFile = m[2]!;
        break;
      }
    }
  }
  if (!recordingFile) {
    console.error("[demo] 녹화 시작 확인 실패!");
    await restoreAfterDemo();
    process.exit(1);
  }
  console.log(`[demo] 녹화 시작됨: ${recordingFile} (t0=${recordStartAt})`);
  await sleep(1200);

  const timeline: {
    id: string;
    text: string;
    mp3: string;
    startOffsetMs: number;
    durationMs: number;
    assistant?: string;
  }[] = [];

  for (const [idx, line] of lines.entries()) {
    // 컷 전환 시(장면 2 시작 전 id=04, 장면 3 시작 전 id=06) 이전 장면 앱들을 정리해 깨끗한 화면으로 시작한다
    if (idx > 0 && (line.id === "04" || line.id === "06")) {
      console.log(`\n[demo] 컷 전환: 화면 정리...`);
      await clearStage();
      await sleep(400);
    }
    console.log(`\n[demo] 턴 ${idx + 1}/${lines.length} (#${line.id}): "${line.text}"`);
    const pcm = new Uint8Array(await Bun.file(line.pcm).arrayBuffer());
    turnSpeaking = false;
    turnDone = false;
    lastAssistant = "";

    ws.send(JSON.stringify({ type: "talk", down: true }));
    const speakStart = Date.now();
    // 100ms 앞 여백
    ws.send(JSON.stringify({ type: "demo_audio", data: b64(new Uint8Array(CHUNK)) }));
    await sleep(100);

    const voiceStartMs = Date.now() - recordStartAt;
    for (let at = 0; at < pcm.length; at += CHUNK) {
      ws.send(JSON.stringify({ type: "demo_audio", data: b64(pcm.subarray(at, at + CHUNK)) }));
      await sleep(100);
    }
    // 200ms 뒤 여백
    for (let k = 0; k < 2; k++) {
      ws.send(JSON.stringify({ type: "demo_audio", data: b64(new Uint8Array(CHUNK)) }));
      await sleep(100);
    }
    ws.send(JSON.stringify({ type: "talk", down: false }));

    // 응답 완료 대기 (양식 채우기는 최대 75초, 나머지는 최대 35초)
    const maxWait = line.id === "05" ? 75_000 : 35_000;
    const waitStart = Date.now();
    while (!turnDone && Date.now() - waitStart < maxWait) {
      await sleep(200);
    }
    // 스피커 음성 잔여 재생 여유
    await sleep(line.id === "06" ? 16000 : line.id === "05" ? 3000 : 1800);

    timeline.push({
      id: line.id,
      text: line.text,
      mp3: line.mp3,
      startOffsetMs: voiceStartMs,
      durationMs: Math.round(line.durationSec * 1000),
      assistant: lastAssistant,
    });
    console.log(`  [demo] 턴 ${idx + 1} 완료 (${((Date.now() - speakStart) / 1000).toFixed(1)}s)`);
  }

  // 녹화 종료
  console.log("\n[demo] 녹화 종료 요청...");
  ws.send(JSON.stringify({ type: "shell_do", do: "record" }));
  await sleep(2000);
  ws.close();

  const outTimeline = join(VO_DIR, `timeline-${recordingFile.replace(".mov", "")}.json`);
  writeFileSync(outTimeline, JSON.stringify({ recordingFile, recordStartAt, timeline }, null, 2));
  console.log(`[demo] 완료! 녹화: recordings/${recordingFile}, 타임라인: ${outTimeline}`);

  await restoreAfterDemo();
}

main().catch(async (err) => {
  console.error(err);
  await restoreAfterDemo();
  process.exit(1);
});
