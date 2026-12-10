// 예비 커널의 목소리: qwen3-tts-flash로 글자를 소리로 바꾼다.
import { config } from "./config";
import { recordCall } from "./calllog";

const TTS_MODEL = "qwen3-tts-flash";

// 24kHz 16비트 모노 PCM을 돌려준다
export async function speak(text: string): Promise<Uint8Array | undefined> {
  const started = performance.now();
  const host = new URL(config.textBaseUrl).origin;
  try {
    const res = await fetch(`${host}/api/v1/services/aigc/multimodal-generation/generation`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${config.apiKey}` },
      body: JSON.stringify({
        model: TTS_MODEL,
        input: { text, voice: process.env.QWEN_TTS_VOICE ?? "Cherry", language_type: "Korean" },
      }),
    });
    if (!res.ok) throw new Error(`TTS ${res.status}: ${(await res.text()).slice(0, 160)}`);
    const json = (await res.json()) as { output?: { audio?: { url?: string } } };
    const url = json.output?.audio?.url;
    if (!url) throw new Error("TTS 응답에 소리 주소가 없습니다");
    const wav = new Uint8Array(await (await fetch(url)).arrayBuffer());
    const view = new DataView(wav.buffer);
    const rate = view.getUint32(24, true);
    // "data" 청크를 찾아 그 뒤를 PCM으로 쓴다
    let offset = 12;
    while (offset + 8 < wav.length) {
      const id = String.fromCharCode(...wav.subarray(offset, offset + 4));
      const size = view.getUint32(offset + 4, true);
      if (id === "data") {
        offset += 8;
        break;
      }
      offset += 8 + size;
    }
    recordCall({
      kind: "qwen",
      label: TTS_MODEL,
      detail: "예비 커널: 답을 소리로",
      ms: Math.round(performance.now() - started),
      ok: true,
      result: `${text.length}자 · ${rate}Hz`,
    });
    return rate === 24000 ? wav.subarray(offset) : undefined;
  } catch (error) {
    recordCall({
      kind: "qwen",
      label: TTS_MODEL,
      detail: "예비 커널: 답을 소리로",
      ms: Math.round(performance.now() - started),
      ok: false,
      result: error instanceof Error ? error.message : String(error),
    });
    return undefined;
  }
}
