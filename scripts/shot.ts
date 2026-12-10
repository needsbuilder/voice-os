// 화면 확인용: 헤드리스 크롬으로 페이지를 열고 글자 명령을 차례로 넣은 뒤 스크린샷을 찍는다.
// 사용: bun scripts/shot.ts tmp/out.png "명령 1" "명령 2"
const [out = "tmp/shot.png", ...commands] = process.argv.slice(2);
const port = 9333;
const chrome = Bun.spawn(
  [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "--headless=new",
    `--remote-debugging-port=${port}`,
    "--window-size=1512,900",
    "--user-data-dir=/tmp/voice-os-shot",
    "--autoplay-policy=no-user-gesture-required",
    "--mute-audio",
    "about:blank",
  ],
  { stdout: "ignore", stderr: "ignore" },
);
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let target: any;
for (let i = 0; i < 40 && !target; i++) {
  await sleep(250);
  try {
    const list = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()) as any[];
    target = list.find((t) => t.type === "page");
  } catch {}
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((resolve) => ws.addEventListener("open", resolve));
let seq = 0;
const waiting = new Map<number, (value: any) => void>();
ws.addEventListener("message", (message) => {
  const data = JSON.parse(String(message.data));
  if (data.id && waiting.has(data.id)) waiting.get(data.id)!(data.result);
});
const cdp = (method: string, params: object = {}) =>
  new Promise<any>((resolve) => {
    const id = ++seq;
    waiting.set(id, resolve);
    ws.send(JSON.stringify({ id, method, params }));
  });
const evaluate = (expression: string) => cdp("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true });

await fetch(`http://127.0.0.1:${process.env.PORT ?? "4173"}/api/reset`, { method: "POST" });
await cdp("Page.enable");
await cdp("Emulation.setDeviceMetricsOverride", { width: 1512, height: 900, deviceScaleFactor: 2, mobile: false });
await cdp("Page.navigate", { url: `http://127.0.0.1:${process.env.PORT ?? "4173"}/?live` });
await sleep(2500);
for (const command of commands) {
  await evaluate(
    `document.getElementById("text").value = ${JSON.stringify(command)}; document.getElementById("form").requestSubmit();`,
  );
  // 답이 끝나 상태 줄이 쉬는 모양이 될 때까지 기다린다
  await sleep(2500);
  for (let i = 0; i < 80; i++) {
    const idle = await evaluate(`document.getElementById("status").classList.contains("idle")`);
    if (idle?.result?.value) break;
    await sleep(500);
  }
  await sleep(600);
}
const shot = await cdp("Page.captureScreenshot", { format: "png" });
await Bun.write(out, Buffer.from(shot.data, "base64"));
console.log("saved", out);
chrome.kill();
process.exit(0);
