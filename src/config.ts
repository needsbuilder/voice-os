import { join, resolve } from "node:path";

export const ROOT = resolve(import.meta.dir, "..");

function need(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`.env에 ${name} 값이 없습니다`);
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 4173),
  apiKey: need("DASHSCOPE_API_KEY"),
  realtimeUrl: need("QWEN_REALTIME_WS_URL"),
  realtimeModel: process.env.QWEN_REALTIME_MODEL ?? "qwen3.8-omni-flash-realtime",
  textBaseUrl: need("QWEN_BASE_URL"),
  textModel: process.env.QWEN_TEXT_MODEL ?? "qwen3.8-flash",
  asrModel: "qwen3-asr-flash-realtime",
  voice: process.env.QWEN_VOICE ?? "Liora Mira",
  corpusDir: join(ROOT, "demo-data"),
  autoragConfig: join(ROOT, ".autorag", "config.json"),
  autoragWorkspace: join(ROOT, ".autorag", "workspace"),
};

export function realtimeEndpoint(): string {
  const url = config.realtimeUrl;
  return url.includes("model=") ? url : `${url}${url.includes("?") ? "&" : "?"}model=${config.realtimeModel}`;
}
