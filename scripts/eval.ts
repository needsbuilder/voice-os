// 음성 명령 20개를 실제 소리로 넣어 성공률과 지연을 잰다.
// 명령은 macOS 합성 음성(say)으로 만들어 16kHz PCM으로 실시간 모델에 흘려보낸다.
// 사용: PORT=4175 VOICE_OS_OPEN_BG=1 bun src/server.ts  (다른 터미널)
//       PORT=4175 bun scripts/eval.ts
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const PORT = process.env.PORT ?? "4175";
const VOICE = process.env.EVAL_VOICE ?? "Jian (Premium)";
const TMP = join(import.meta.dir, "..", "tmp", "eval");
mkdirSync(TMP, { recursive: true });

interface Case {
  say: string;
  // 불려야 하는 도구(하나라도 불리면 통과). 묻고 답하는 명령은 비워 두고 답의 내용만 본다.
  tools: string[];
  // 도구 인자, 열린 파일, 답 어딘가에 나와야 하는 것
  expect?: RegExp;
  // 되물어야 하는 명령: 이 차례에는 파일이 열리면 안 된다
  noOpen?: boolean;
}

// 세션 하나는 이어지는 대화 하나다
const SESSIONS: Case[][] = [
  [
    { say: "박팀장이 카톡으로 말한 견적 금액이 얼마였지?", tools: [], expect: /1,?650|천육백오십/ },
    { say: "한빛커머스 견적서 최종본 열어 줘.", tools: ["find_files", "open_file"], expect: /버전이 세 개|버전 3개/, noOpen: true },
    { say: "응, 그걸로 열어 줘.", tools: ["open_file"], expect: /v3\(수정\)\.pdf 열림/ },
    { say: "그 견적서 총액만 읽어 줘.", tools: ["read_file"], expect: /1,?815|천팔백십오/ },
    { say: "이 파일 파인더에서 보여 줘.", tools: ["reveal_in_finder"] },
  ],
  [
    { say: "한빛커머스 용역계약서 한글 파일 열어 줘.", tools: ["open_file"], expect: /용역계약서/ },
    { say: "그 계약서에 하자보수 조건이 어떻게 돼 있어?", tools: ["read_file"], expect: /하자|개월/ },
    { say: "산출내역서 엑셀 파일 열어 줘.", tools: ["open_file"], expect: /산출내역서/ },
    { say: "박팀장이 보낸 견적 합의 메일 찾아 줘.", tools: ["find_files"], expect: /견적확정|합의/ },
    { say: "그 메일에서 지식재산권은 누구한테 귀속된다고 했지?", tools: [], expect: /한빛커머스/ },
  ],
  [
    { say: "십일월 카드 명세서 열어 줘.", tools: ["open_file"], expect: /카드명세서/ },
    { say: "스트림박스에서 환불받은 거 있었나?", tools: [], expect: /환불/ },
    { say: "실손보험 약관 최신 버전 열어 줘.", tools: ["open_file"], expect: /2026최신/ },
    { say: "오픈에이아이 영수증 메일 열어 줘.", tools: ["open_file"], expect: /OpenAI/ },
    { say: "통신사 십일월 청구서 메일 찾아 줘.", tools: ["find_files"], expect: /텔레콤|청구/ },
  ],
  [
    { say: "계산기 열어 줘.", tools: ["manage_app"], expect: /Calculator|계산기/ },
    { say: "소리 좀 줄여 줘.", tools: ["mac_control"], expect: /volume_down/ },
    { say: "박팀장이 카톡에서 검수 기한은 며칠이라고 했지?", tools: [], expect: /10일|열흘|십 ?일/ },
    { say: "한빛커머스 견적서 초안 열어 줘.", tools: ["open_file"], expect: /초안/ },
    { say: "무상 수정은 몇 번까지 해 주기로 했지?", tools: [], expect: /2회|두 번|두 차례/ },
  ],
];

async function synth(text: string, index: number): Promise<Uint8Array> {
  const aiff = join(TMP, `${index}.aiff`);
  const pcm = join(TMP, `${index}.pcm`);
  await Bun.spawn(["say", "-v", VOICE, "-o", aiff, text]).exited;
  await Bun.spawn(["ffmpeg", "-loglevel", "error", "-y", "-i", aiff, "-ac", "1", "-ar", "16000", "-f", "s16le", pcm]).exited;
  return new Uint8Array(await Bun.file(pcm).arrayBuffer());
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64");
const CHUNK = 3200; // 100ms
const SILENCE = b64(new Uint8Array(CHUNK));

interface Result {
  say: string;
  heard: string;
  tools: string[];
  answer: string;
  pass: boolean;
  why: string;
  openMs?: number;
  firstAudioMs?: number;
  tokens: number;
}

async function runSession(cases: Case[], offset: number): Promise<Result[]> {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}/ws`);
  let state = "";
  let events: any[] = [];
  ws.addEventListener("message", (message) => {
    const event = JSON.parse(String(message.data));
    if (event.type === "audio" || event.type === "calls") return;
    if (event.type === "state") state = event.state;
    events.push({ ...event, _at: performance.now() });
  });
  // 세션마다 새 대화로 시작한다
  await new Promise((resolve) => ws.addEventListener("open", resolve, { once: true }));
  ws.send(JSON.stringify({ type: "reset" }));
  while (state !== "ready") await sleep(50);
  while (state !== "listening") await sleep(50);
  ws.send(JSON.stringify({ type: "mode", pushToTalk: false }));
  await sleep(300);
  // EVAL_PTT=1이면 눌러서 말하기(서버 VAD 없이 직접 끊기)로 잰다
  const PTT = !!process.env.EVAL_PTT;
  if (PTT) {
    ws.send(JSON.stringify({ type: "mode", pushToTalk: true }));
    await sleep(500);
  }

  const results: Result[] = [];
  for (const [i, test] of cases.entries()) {
    const pcm = await synth(test.say, offset + i);
    events = [];
    // 말하기 전 0.3초의 조용함
    for (let k = 0; k < 3; k++) {
      ws.send(JSON.stringify({ type: "audio", data: SILENCE }));
      await sleep(100);
    }
    if (PTT) ws.send(JSON.stringify({ type: "talk", down: true }));
    for (let at = 0; at < pcm.length; at += CHUNK) {
      ws.send(JSON.stringify({ type: "audio", data: b64(pcm.subarray(at, at + CHUNK)) }));
      await sleep(100);
    }
    if (PTT) ws.send(JSON.stringify({ type: "talk", down: false }));
    const spokeAt = performance.now();
    // 답이 끝날 때까지 조용한 소리를 계속 보낸다
    let finished = false;
    let quietSince = 0;
    while (performance.now() - spokeAt < 30000) {
      if (!PTT) ws.send(JSON.stringify({ type: "audio", data: SILENCE }));
      await sleep(100);
      const said = events.some((e) => e.type === "assistant" && e.final);
      if (said && state === "listening") {
        quietSince ||= performance.now();
        if (performance.now() - quietSince > 700) {
          finished = true;
          break;
        }
      } else quietSince = 0;
    }

    const heard = events.findLast((e) => e.type === "user" && e.final)?.text ?? "";
    const toolEvents = events.filter((e) => e.type === "tool" && e.status === "running");
    const tools = toolEvents.map((e) => e.name as string);
    const answer = events.filter((e) => e.type === "assistant" && e.final).map((e) => e.text).join(" ");
    const opened = events.filter((e) => e.type === "opened");
    // 답은 실제로 말한 것만, 열림은 실제로 열린 것만 본다
    const haystack = [
      answer,
      ...toolEvents.map((e) => e.args),
      ...opened.map((e) => e.name),
      ...events.filter((e) => e.type === "tool" && e.status === "done").map((e) => e.summary ?? ""),
      ...events.filter((e) => e.type === "results").map((e) => e.hits.slice(0, 3).map((h: any) => h.name).join(" ")),
    ].join(" ");
    const toolOk = !test.tools.length || test.tools.some((name) => tools.includes(name));
    const expectOk =
      (!test.expect || test.expect.test(test.tools.length ? haystack : answer)) && !(test.noOpen && opened.length);
    const openedAt = opened[0]?._at;
    const tokens = events
      .filter((e) => e.type === "call" && e.entry.kind === "qwen")
      .reduce((sum, e) => sum + (e.entry.tokens ?? 0), 0);
    const result: Result = {
      say: test.say,
      heard,
      tools,
      answer,
      pass: finished && toolOk && expectOk,
      why: !finished ? "시간 초과" : !toolOk ? `도구 ${test.tools.join("|")} 안 불림` : !expectOk ? "기대한 내용 없음" : "",
      openMs: openedAt ? Math.round(openedAt - spokeAt) : undefined,
      firstAudioMs: events.find((e) => e.type === "latency")?.firstAudioMs,
      tokens,
    };
    results.push(result);
    console.log(
      `${result.pass ? "PASS" : "FAIL"} ${String(offset + i + 1).padStart(2)}. ${test.say}\n` +
        `        들음: ${heard}\n        도구: ${tools.join(" → ") || "-"}${result.openMs ? `  (말 끝 → 열림 ${result.openMs}ms)` : ""}\n` +
        `        답: ${answer.slice(0, 90)}${result.why ? `\n        이유: ${result.why}` : ""}`,
    );
    await sleep(800);
  }
  ws.close();
  return results;
}

// 한 문장만 넣어 볼 때: EVAL_SAY="문장 하나|이어서 한 문장" bun scripts/eval.ts
if (process.env.EVAL_SAY) {
  await runSession(process.env.EVAL_SAY.split("|").map((say) => ({ say, tools: [] })), 100);
  process.exit(0);
}

const all: Result[] = [];
let offset = 0;
for (const session of SESSIONS) {
  all.push(...(await runSession(session, offset)));
  offset += session.length;
}

const median = (values: number[]) => {
  const sorted = values.slice().sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)]! : 0;
};
const summary = {
  when: new Date().toISOString(),
  voice: VOICE,
  mode: process.env.EVAL_PTT ? "눌러서 말하기" : "항상 듣기(semantic VAD)",
  total: all.length,
  passed: all.filter((r) => r.pass).length,
  medianOpenMs: median(all.filter((r) => r.pass && r.openMs).map((r) => r.openMs!)),
  medianFirstAudioMs: median(all.filter((r) => r.firstAudioMs).map((r) => r.firstAudioMs!)),
  tokens: all.reduce((sum, r) => sum + r.tokens, 0),
};
console.log("\n", summary);
writeFileSync(join(import.meta.dir, "..", "docs", process.env.EVAL_PTT ? "eval-result-ptt.json" : "eval-result.json"), JSON.stringify({ summary, results: all }, null, 2));
process.exit(0);
