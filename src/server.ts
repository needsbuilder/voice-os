// Voice OS 서버: 브라우저(셸)와 Qwen 실시간 모델(커널) 사이를 잇는다.
import { appendFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { ServerWebSocket } from "bun";
import { config, ROOT } from "./config";
import { onCall, recentCalls } from "./calllog";
import { scanDuplicates } from "./autorag";
import { journal } from "./journal";
import { Kernel } from "./kernel";
import { startWatcher } from "./watcher";

// 코어는 대화 하나를 붙들고 뒤에서 돈다. 맥 앱(셸)과 검사 창은 모두 여기에 붙는 손님이다.
const PUBLIC = join(ROOT, "public");
const sockets = new Set<ServerWebSocket<unknown>>();
// 소리를 받아 틀 수 있는 손님(맥 앱, 마이크를 켠 브라우저)
const speakers = new Set<ServerWebSocket<unknown>>();


// 맥 앱(셸). 붙어 있는 동안에는 이 손님의 마이크 소리만 받는다. 열려 있는 검사 창의 마이크와 섞이면 말이 깨진다.
const shells = new Set<ServerWebSocket<unknown>>();

function broadcast(event: Record<string, unknown>): void {
  const text = JSON.stringify(event);
  // 소리는 맥 앱이 붙어 있으면 맥 앱에만 보낸다. 열려 있는 검사 창까지 같이 틀면 소리가 겹쳐 울린다.
  for (const ws of event.type === "audio" ? (shells.size ? shells : speakers) : sockets) {
    try {
      ws.send(text);
    } catch {}
  }
}

const kernel = new Kernel(broadcast);
onCall((entry) => broadcast({ type: "call", entry }));

const server = Bun.serve({
  port: config.port,
  hostname: "127.0.0.1",
  async fetch(req, srv) {
    const url = new URL(req.url);
    if (url.pathname === "/ws") {
      if (srv.upgrade(req)) return undefined as unknown as Response;
      return new Response("upgrade failed", { status: 400 });
    }
    // 맥 앱의 단축키와 스크립트가 쓰는 제어 통로
    if (req.method === "POST" && url.pathname === "/api/talk") {
      kernel.talk(url.searchParams.get("down") === "1");
      return Response.json({ ok: true });
    }
    if (req.method === "POST" && url.pathname === "/api/mode") {
      kernel.setPushToTalk(url.searchParams.get("ptt") === "1");
      return Response.json({ ok: true });
    }
    if (req.method === "POST" && url.pathname === "/api/text") {
      kernel.sendText((await req.text()).trim());
      return Response.json({ ok: true });
    }
    // 맥 앱에 시키기: /api/shell?do=record (녹화 켜고 끄기), do=vision (화면 같이 보기)
    if (req.method === "POST" && url.pathname === "/api/shell") {
      broadcast({ type: "shell", do: url.searchParams.get("do") });
      return Response.json({ ok: true });
    }
    if (req.method === "POST" && url.pathname === "/api/voice") {
      kernel.setVoice(url.searchParams.get("name") ?? config.voice);
      return Response.json({ ok: true, voice: config.voice });
    }
    if (req.method === "POST" && url.pathname === "/api/reset") {
      kernel.reset();
      return Response.json({ ok: true });
    }
    if (url.pathname === "/api/info") {
      return Response.json({
        realtimeModel: config.realtimeModel,
        textModel: config.textModel,
        asrModel: config.asrModel,
        corpus: "demo-data",
        files: readdirSync(config.corpusDir, { recursive: true, withFileTypes: true }).filter(
          (entry) => entry.isFile() && !entry.name.startsWith("."),
        ).length,
      });
    }
    // 시연 영상용: 브라우저가 녹화한 조각을 받아 recordings/ 아래 한 파일로 이어 붙인다
    if (url.pathname === "/api/recording" && req.method === "POST") {
      const id = (url.searchParams.get("id") ?? "take").replace(/[^\w-]/g, "");
      const dir = join(ROOT, "recordings");
      mkdirSync(dir, { recursive: true });
      appendFileSync(join(dir, `${id}.webm`), new Uint8Array(await req.arrayBuffer()));
      return Response.json({ ok: true, file: `recordings/${id}.webm` });
    }
    const path = url.pathname === "/" ? "/index.html" : url.pathname;
    if (path.includes("..")) return new Response("bad path", { status: 400 });
    const file = Bun.file(join(PUBLIC, path));
    if (await file.exists()) return new Response(file);
    return new Response("not found", { status: 404 });
  },
  websocket: {
    open(ws) {
      sockets.add(ws);
      ws.send(JSON.stringify({ type: "calls", entries: recentCalls() }));
      ws.send(JSON.stringify(kernel.snapshot()));
    },
    message(ws, raw) {
      let msg: any;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      switch (msg.type) {
        case "hello":
          if (msg.audio) {
            speakers.add(ws);
            shells.add(ws);
          }
          break;
        case "status":
          // 맥 앱이 알려 주는 자기 상태(마이크 권한, 단축키 등록)
          console.log("shell", JSON.stringify(msg));
          journal({ t: "shell", mic: msg.mic, hotkey: msg.hotkey, note: msg.note });
          // 깨끗한 화면 녹화를 위해 녹화 시작 시 자동 켜지는 오버레이를 바로 끈다(자막·호출은 journal.jsonl로 편집 시 얹는다)
          if (typeof msg.note === "string" && msg.note.startsWith("recording take-")) {
            ws.send(JSON.stringify({ type: "shell", do: "captions" }));
          }
          break;
        case "audio":
          if (shells.size && !shells.has(ws)) break;
          speakers.add(ws);
          kernel.appendAudio(msg.data);
          break;
        case "demo_audio":
          // 자동 시연 스크립트가 깨진 현장 마이크 대신 깨끗한 음성(PCM)을 직접 커널로 보낸다
          kernel.appendAudio(msg.data);
          break;
        case "shell_do":
          // 자동 시연 스크립트가 맥 앱(녹화 시작/종료 등)을 제어한다
          for (const shell of shells) {
            if (shell.readyState === 1) shell.send(JSON.stringify({ type: "shell", do: String(msg.do ?? "") }));
          }
          break;
        case "image":
          kernel.appendImage(msg.data);
          break;
        case "text":
          kernel.sendText(String(msg.text ?? ""));
          break;
        case "interrupt":
          kernel.interrupt();
          break;
        case "mode":
          kernel.setPushToTalk(msg.pushToTalk === true);
          break;
        case "talk":
          kernel.talk(msg.down === true, msg.cancel === true);
          break;
        case "reset":
          kernel.reset();
          break;
      }
    },
    close(ws) {
      sockets.delete(ws);
      speakers.delete(ws);
      shells.delete(ws);
    },
  },
});

kernel.connect();
startWatcher(broadcast);
scanDuplicates().catch(() => []);

console.log(`Voice OS  http://${server.hostname}:${server.port}`);
console.log(`kernel    ${config.realtimeModel}`);
console.log(`files     AutoRAG (${config.corpusDir})`);
