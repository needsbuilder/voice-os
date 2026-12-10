// Keyvo 광고에서 쓴 ElevenLabs Oki 목소리로 시연 대사 6줄을 생성하고 16kHz PCM으로 변환한다.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../src/config";

const VOICE_ID = "IQt4I2Udet4gAwcFGAlU"; // Oki - Eccentric character
const OUT_DIR = join(ROOT, "tmp", "demo-vo");
mkdirSync(OUT_DIR, { recursive: true });

export const DEMO_LINES = [
  { id: "01", text: "오성전자 지원할 때 쓴 자기소개서 최종본 열어 줘." },
  { id: "02", text: "응, 그걸로 열어 줘." },
  { id: "03", text: "이거 채용 담당자한테 메일 초안으로 붙여 줘." },
  { id: "04", text: "받은 사업계획서 양식 문서로 옮겨 줘." },
  { id: "05", text: "이제 내 예전 기록 찾아서 채워 줘." },
  { id: "06", text: "코덱스 켜서 내 자기소개서 내용으로 포트폴리오 웹사이트 하나 만들어 달라고 해 줘." },
];

function readEnvKey(file: string, names: string[]): string | undefined {
  if (!existsSync(file)) return undefined;
  const text = readFileSync(file, "utf8");
  for (const name of names) {
    const m = text.match(new RegExp(`^${name}=["']?([^"'\\r\\n]+)["']?`, "m"));
    if (m?.[1]) return m[1].trim();
  }
  return undefined;
}

const apiKey =
  process.env.ELEVENLABS_TTS_API_KEY ??
  process.env.ELEVENLABS_API_KEY ??
  readEnvKey(join(homedir(), "projects/products/keyvo/.env"), [
    "ELEVENLABS_KEYVO_TTS_API_KEY",
    "ELEVENLABS_TTS_API_KEY",
    "ELEVENLABS_API_KEY",
  ]) ??
  readEnvKey(join(homedir(), ".env"), ["ELEVENLABS_API_KEY"]);

if (!apiKey) {
  console.error("ELEVENLABS API 키를 찾지 못했습니다.");
  process.exit(1);
}

async function synthOne(line: { id: string; text: string }) {
  const mp3 = join(OUT_DIR, `${line.id}.mp3`);
  const pcm = join(OUT_DIR, `${line.id}.pcm`);
  if (!existsSync(mp3)) {
    // eleven_v4 우선 시도 후 폴백
    for (const model_id of ["eleven_v4", "eleven_v3", "eleven_multilingual_v2"]) {
      const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${VOICE_ID}`, {
        method: "POST",
        headers: {
          "xi-api-key": apiKey!,
          "Content-Type": "application/json",
          Accept: "audio/mpeg",
        },
        body: JSON.stringify({
          text: line.text,
          model_id,
          voice_settings: { stability: 0.5, similarity_boost: 0.78, style: 0.2 },
        }),
      });
      if (res.ok) {
        const buf = new Uint8Array(await res.arrayBuffer());
        writeFileSync(mp3, buf);
        console.log(`ok ${line.id} (${model_id}, ${buf.length} bytes): ${line.text}`);
        break;
      }
      const errText = await res.text();
      console.warn(`warn ${line.id} (${model_id}): ${res.status} ${errText.slice(0, 140)}`);
    }
  }
  if (!existsSync(mp3)) throw new Error(`${line.id} 생성 실패`);
  await Bun.spawn(["ffmpeg", "-loglevel", "error", "-y", "-i", mp3, "-ac", "1", "-ar", "16000", "-f", "s16le", pcm]).exited;
  const durProc = Bun.spawn(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", mp3], {
    stdout: "pipe",
  });
  const dur = Number((await new Response(durProc.stdout).text()).trim());
  return { ...line, mp3, pcm, durationSec: dur };
}

if (import.meta.main) {
  const manifest = [];
  for (const line of DEMO_LINES) {
    manifest.push(await synthOne(line));
  }
  writeFileSync(join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
  console.log(`saved ${manifest.length} lines to ${OUT_DIR}`);
}
