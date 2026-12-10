// 실시간 API가 받아 주는 것을 확인하는 실험용 스크립트
import { config, realtimeEndpoint } from "../src/config";
const ws = new WebSocket(realtimeEndpoint(), { headers: { Authorization: `Bearer ${config.apiKey}` } } as any);
const send = (event: object) => ws.send(JSON.stringify(event));
const started = performance.now();
let step = 0;
ws.addEventListener("message", (message) => {
  const event = JSON.parse(String(message.data));
  if (event.type.includes("delta") && event.type.includes("audio.")) return;
  console.log(((performance.now() - started) / 1000).toFixed(1), event.type, JSON.stringify(event.delta ?? event.error ?? event.transcript ?? event.text ?? event.response?.status ?? "").slice(0, 160));
  if (event.type === "session.created") {
    send({ type: "session.update", session: { modalities: ["text", "audio"], instructions: "너는 비서다. 한국어로 짧게 답한다.", turn_detection: null } });
  }
  if (event.type === "session.updated" && step === 0) {
    step = 1;
    // 1) 지난 대화를 글자로 되살릴 수 있는가
    send({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: "내 이름은 용범이야. 기억해." }] } });
    send({ type: "conversation.item.create", item: { type: "message", role: "assistant", content: [{ type: "text", text: "네, 용범 님. 기억했습니다." }] } });
    // 2) 소리 없이 글자만 내는 짧은 응답(세션 유지용)이 되는가
    send({ type: "response.create", response: { modalities: ["text"], instructions: "마침표 하나만 출력한다." } });
  }
  if (event.type === "response.done" && step === 1) {
    step = 2;
    send({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: "내 이름이 뭐였지?" }] } });
    send({ type: "response.create" });
  } else if (event.type === "response.done" && step === 2) {
    process.exit(0);
  }
});
setTimeout(() => process.exit(1), 25000);
