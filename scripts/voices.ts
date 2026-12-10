// 목소리 고르기: 같은 한국어 문장을 여러 목소리로 읽혀 design/voices/ 아래 WAV로 남긴다.
// 사용: bun scripts/voices.ts Sohee Tina Serena
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { config, realtimeEndpoint, ROOT } from "../src/config";

const LINE = "버전이 세 개 있는데, 가장 최근인 11월 14일 수정본으로 열까요? 네, 열었습니다. 총액은 부가세 포함 1,815만 원이에요.";
const DIR = join(ROOT, "design", "voices");
mkdirSync(DIR, { recursive: true });

function wav(pcm: Buffer, rate = 24000): Buffer {
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + pcm.length, 4);
  header.write("WAVEfmt ", 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(pcm.length, 40);
  return Buffer.concat([header, pcm]);
}

function sample(voice: string): Promise<string> {
  return new Promise((resolve) => {
    const ws = new WebSocket(realtimeEndpoint(), { headers: { Authorization: `Bearer ${config.apiKey}` } } as any);
    const chunks: Buffer[] = [];
    const done = (note: string) => {
      try {
        ws.close();
      } catch {}
      resolve(note);
    };
    const timer = setTimeout(() => done(`${voice}: 시간 초과`), 30000);
    ws.addEventListener("message", (message) => {
      const event = JSON.parse(String(message.data));
      if (event.type === "session.created") {
        ws.send(
          JSON.stringify({
            type: "session.update",
            session: {
              modalities: ["text", "audio"],
              voice,
              turn_detection: null,
              instructions: "너는 낭독기다. 사용자가 준 문장을 한 글자도 바꾸지 않고 자연스러운 한국어로 한 번만 읽는다. 다른 말은 하지 않는다.",
              audio: { output: { voice, format: { type: "pcm", sample_rate: 24000 } } },
            },
          }),
        );
      } else if (event.type === "session.updated") {
        ws.send(JSON.stringify({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: LINE }] } }));
        ws.send(JSON.stringify({ type: "response.create" }));
      } else if (event.type === "response.audio.delta") {
        chunks.push(Buffer.from(event.delta, "base64"));
      } else if (event.type === "response.done") {
        clearTimeout(timer);
        const pcm = Buffer.concat(chunks);
        if (!pcm.length) return done(`${voice}: 소리 없음`);
        const file = join(DIR, `${voice.replace(/\s+/g, "-")}.wav`);
        writeFileSync(file, wav(pcm));
        done(`${voice}: ${(pcm.length / 48000).toFixed(1)}초 ${file}`);
      } else if (event.type === "error") {
        clearTimeout(timer);
        done(`${voice}: 오류 ${event.error?.message ?? ""}`.slice(0, 160));
      }
    });
  });
}

for (const voice of process.argv.slice(2)) console.log(await sample(voice));
process.exit(0);
