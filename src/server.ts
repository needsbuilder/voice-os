// Voice OS 서버: 브라우저(셸)와 Qwen 실시간 모델(커널) 사이를 잇는다.
import { appendFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { ServerWebSocket } from "bun";
import { config, ROOT } from "./config";
import { onCall, recentCalls } from "./calllog";
import { scanDuplicates } from "./autorag";
import { Kernel } from "./kernel";
import { startWatcher } from "./watcher";

interface Session {
  kernel: Kernel;
  offCall: () => void;
}

const PUBLIC = join(ROOT, "public");
const sessions = new WeakMap<ServerWebSocket<unknown>, Session>();
const sockets = new Set<ServerWebSocket<unknown>>();

function broadcast(event: Record<string, unknown>): void {
  const text = JSON.stringify(event);
  for (const ws of sockets) {
    try {
      ws.send(text);
    } catch {}
  }
}

const server = Bun.serve({
  port: config.port,
  hostname: "127.0.0.1",
  async fetch(req, srv) {
    const url = new URL(req.url);
    if (url.pathname === "/ws") {
      if (srv.upgrade(req)) return undefined as unknown as Response;
      return new Response("upgrade failed", { status: 400 });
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
      const send = (event: Record<string, unknown>) => {
        try {
          ws.send(JSON.stringify(event));
        } catch {}
      };
      const kernel = new Kernel(send);
      const offCall = onCall((entry) => send({ type: "call", entry }));
      sessions.set(ws, { kernel, offCall });
      sockets.add(ws);
      send({ type: "calls", entries: recentCalls() });
      kernel.connect();
    },
    message(ws, raw) {
      const session = sessions.get(ws);
      if (!session) return;
      let msg: any;
      try {
        msg = JSON.parse(String(raw));
      } catch {
        return;
      }
      switch (msg.type) {
        case "audio":
          session.kernel.appendAudio(msg.data);
          break;
        case "image":
          session.kernel.appendImage(msg.data);
          break;
        case "text":
          session.kernel.sendText(String(msg.text ?? ""));
          break;
        case "interrupt":
          session.kernel.interrupt();
          break;
        case "mode":
          session.kernel.setPushToTalk(msg.pushToTalk === true);
          break;
        case "talk":
          session.kernel.talk(msg.down === true);
          break;
      }
    },
    close(ws) {
      const session = sessions.get(ws);
      session?.offCall();
      session?.kernel.close();
      sessions.delete(ws);
      sockets.delete(ws);
    },
  },
});

startWatcher(broadcast);
scanDuplicates().catch(() => []);

console.log(`Voice OS  http://${server.hostname}:${server.port}`);
console.log(`kernel    ${config.realtimeModel}`);
console.log(`files     AutoRAG (${config.corpusDir})`);
