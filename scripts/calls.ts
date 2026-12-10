// 서버에 쌓인 최근 호출 기록을 한 줄씩 찍는다. 사용: bun scripts/calls.ts [개수]
const ws = new WebSocket(`ws://127.0.0.1:${process.env.PORT ?? "4173"}/ws`);
const count = Number(process.argv[2] ?? 12);
ws.addEventListener("message", (message) => {
  const event = JSON.parse(String(message.data));
  if (event.type !== "calls") return;
  for (const call of event.entries.slice(-count)) {
    const time = new Date(call.at).toTimeString().slice(0, 8);
    console.log(time, call.ok ? "ok " : "ERR", call.kind.padEnd(7), call.label, "|", call.detail, "|", call.ms ?? "", "|", (call.result ?? "").slice(0, 70));
  }
  ws.close();
  process.exit(0);
});
