// 글자 한 줄을 서버에 넣고 커널이 도구를 부르는지 본다.
// 사용: bun scripts/smoke.ts "박팀장이 카톡으로 말한 견적 금액 알려 줘"
const text = process.argv[2] ?? "박팀장이 카톡으로 말한 견적 금액이 얼마였지?";
const port = process.env.PORT ?? "4173";
const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
let audioBytes = 0;
let sent = false;
// 코어는 대화 하나를 붙들고 있으니, 새 대화로 시작한다 (SMOKE_KEEP=1이면 이어서)
let fresh = !!process.env.SMOKE_KEEP;
ws.addEventListener("open", () => {
  ws.send(JSON.stringify({ type: "hello", audio: true }));
  if (!fresh) ws.send(JSON.stringify({ type: "reset" }));
});
const started = performance.now();
const stamp = () => `${((performance.now() - started) / 1000).toFixed(1)}s`;

ws.addEventListener("message", (message) => {
  const event = JSON.parse(String(message.data));
  if (event.type === "audio") {
    audioBytes += event.data.length;
    return;
  }
  if (event.type === "calls") return;
  if (event.type === "state" && !fresh) {
    if (event.state === "ready") fresh = true;
    return;
  }
  if (event.type === "state") {
    if ((event.state === "listening" || event.state === "offline") && !sent) {
      sent = true;
      ws.send(JSON.stringify({ type: "text", text }));
    } else if ((event.state === "listening" || event.state === "text-only") && sent) {
      console.log(stamp(), `끝. 받은 소리 ${Math.round((audioBytes * 0.75) / 48000)}초 분량`);
      ws.close();
      process.exit(0);
    }
    return;
  }
  if ((event.type === "assistant" || event.type === "user") && !event.final) return;
  console.log(stamp(), JSON.stringify(event).slice(0, 500));
});

setTimeout(() => {
  console.log("시간 초과");
  process.exit(1);
}, 40000);
