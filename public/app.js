// 셸 계층: 마이크와 스피커, 그리고 들은 말·답·호출 기록을 보여 주는 화면
const $ = (id) => document.getElementById(id);
const els = {
  mic: $("mic"),
  state: $("state"),
  user: $("user"),
  assistant: $("assistant"),
  results: $("results"),
  calls: $("calls"),
  counts: $("counts"),
  metrics: $("metrics"),
  meter: $("meter"),
  form: $("text-form"),
  text: $("text"),
  kernelModel: $("kernel-model"),
};

const STATE_TEXT = {
  ready: "연결됨",
  listening: "듣는 중",
  hearing: "말씀하세요",
  thinking: "생각하는 중",
  working: "실행하는 중",
  speaking: "답하는 중",
  offline: "실시간 모델 연결 끊김. 글자로 시킬 수 있습니다",
};

let ws;
let micOn = false;
let captureCtx;
let playCtx;
let playHead = 0;
let playing = [];
let analyser;
let level = 0;
const counts = { qwen: 0, autorag: 0, driver: 0 };
const metrics = { firstAudioMs: null, tokens: 0 };

// ---------- 서버 연결 ----------
function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.addEventListener("message", (message) => handle(JSON.parse(message.data)));
  ws.addEventListener("close", () => {
    setState("offline");
    setTimeout(connect, 1500);
  });
}

function send(event) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(event));
}

function handle(event) {
  switch (event.type) {
    case "state":
      if (event.model) els.kernelModel.textContent = event.model;
      setState(event.state);
      break;
    case "user":
      els.user.textContent = event.text;
      els.user.classList.toggle("pending", !event.final);
      if (event.final) pulse("shell");
      break;
    case "assistant":
      els.assistant.textContent = event.text;
      els.assistant.classList.toggle("pending", !event.final);
      break;
    case "audio":
      playChunk(event.data);
      break;
    case "flush":
      flushPlayback();
      break;
    case "results":
      renderResults(event);
      break;
    case "opened":
      markOpened(event.path);
      break;
    case "calls":
      for (const entry of event.entries) addCall(entry, false);
      break;
    case "call":
      addCall(entry(event), true);
      break;
    case "latency":
      metrics.firstAudioMs = event.firstAudioMs;
      renderMetrics();
      break;
    case "usage":
      metrics.tokens += event.usage?.total_tokens ?? 0;
      renderMetrics();
      break;
    case "error":
      els.assistant.textContent = event.message;
      break;
  }
}

const entry = (event) => event.entry;

function setState(state) {
  els.state.textContent = STATE_TEXT[state] ?? state;
  els.mic.classList.toggle("hearing", state === "hearing");
  if (state === "hearing") {
    els.user.textContent = "";
    pulse("shell");
  }
  if (state === "thinking" || state === "speaking") pulse("kernel");
}

// ---------- OS 계층 띠 ----------
const layerTimers = {};
function pulse(layer) {
  const el = document.querySelector(`[data-layer="${layer}"]`);
  if (!el) return;
  el.classList.add("on");
  clearTimeout(layerTimers[layer]);
  layerTimers[layer] = setTimeout(() => el.classList.remove("on"), 1400);
}

const KIND = {
  qwen: { text: "Qwen", layer: "kernel" },
  autorag: { text: "AutoRAG", layer: "fs" },
  driver: { text: "macOS", layer: "driver" },
};

function addCall(call, live) {
  const kind = KIND[call.kind] ?? { text: call.kind, layer: "" };
  counts[call.kind] = (counts[call.kind] ?? 0) + 1;
  els.counts.textContent = `Qwen ${counts.qwen} · AutoRAG ${counts.autorag} · macOS ${counts.driver}`;

  const row = document.createElement("div");
  row.className = `call ${call.kind}${call.ok ? "" : " fail"}`;
  const kindEl = document.createElement("div");
  kindEl.className = "call-kind";
  kindEl.textContent = kind.text;
  const body = document.createElement("div");
  const label = document.createElement("div");
  label.className = "call-label";
  label.textContent = call.label;
  const detail = document.createElement("div");
  detail.className = "call-detail";
  detail.textContent = call.detail;
  body.append(label, detail);
  if (call.result) {
    const result = document.createElement("div");
    result.className = "call-result";
    result.textContent = call.result;
    body.append(result);
  }
  const ms = document.createElement("div");
  ms.className = "call-ms";
  ms.textContent = call.ms != null ? `${call.ms} ms` : "";
  row.append(kindEl, body, ms);
  els.calls.append(row);
  els.calls.scrollTop = els.calls.scrollHeight;
  if (live) pulse(kind.layer);
}

function renderMetrics() {
  els.metrics.replaceChildren();
  const add = (value, label) => {
    const box = document.createElement("div");
    box.className = "metric";
    const b = document.createElement("b");
    b.textContent = value;
    const span = document.createElement("span");
    span.textContent = label;
    box.append(b, span);
    els.metrics.append(box);
  };
  if (metrics.firstAudioMs != null) add(`${(metrics.firstAudioMs / 1000).toFixed(1)}초`, "첫 소리까지");
  if (metrics.tokens) add(metrics.tokens.toLocaleString(), "Qwen 토큰");
}

// ---------- 찾은 결과 ----------
function hitRow(hit, extraClass = "") {
  const row = document.createElement("div");
  row.className = `hit ${extraClass}`.trim();
  row.dataset.path = hit.path;
  const origin = document.createElement("div");
  origin.className = "hit-origin";
  origin.textContent = hit.origin ?? "버전";
  const body = document.createElement("div");
  body.style.minWidth = "0";
  const name = document.createElement("div");
  name.className = "hit-name";
  name.textContent = hit.name;
  body.append(name);
  if (hit.snippet) {
    const snippet = document.createElement("div");
    snippet.className = "hit-snippet";
    snippet.textContent = hit.snippet;
    body.append(snippet);
  }
  const date = document.createElement("div");
  date.className = "hit-date";
  date.textContent = hit.modified ?? "";
  row.append(origin, body, date);
  return row;
}

function renderResults(event) {
  els.results.replaceChildren();
  const title = document.createElement("div");
  title.className = "results-title";
  title.textContent = `AutoRAG가 찾은 것 · "${event.query}"`;
  els.results.append(title);
  if (event.versions?.length) {
    const note = document.createElement("div");
    note.className = "results-title";
    note.textContent = `같은 문서의 버전 ${event.versions.length}개`;
    for (const hit of event.hits) els.results.append(hitRow(hit));
    els.results.append(note);
    for (const version of event.versions) els.results.append(hitRow(version, "version"));
    return;
  }
  for (const hit of event.hits) els.results.append(hitRow(hit));
}

function markOpened(path) {
  let found = false;
  for (const row of els.results.querySelectorAll(".hit")) {
    const match = row.dataset.path === path;
    row.classList.toggle("opened", match);
    if (match && !found) {
      found = true;
      row.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
  }
}

// ---------- 스피커 ----------
function ensurePlayCtx() {
  if (!playCtx) playCtx = new AudioContext({ sampleRate: 24000 });
  if (playCtx.state === "suspended") playCtx.resume();
  return playCtx;
}

function playChunk(base64) {
  const ctx = ensurePlayCtx();
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const pcm = new Int16Array(bytes.buffer, 0, Math.floor(bytes.byteLength / 2));
  if (!pcm.length) return;
  const buffer = ctx.createBuffer(1, pcm.length, 24000);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < pcm.length; i++) channel[i] = pcm[i] / 0x8000;
  const source = ctx.createBufferSource();
  source.buffer = buffer;
  source.connect(ctx.destination);
  playHead = Math.max(playHead, ctx.currentTime + 0.04);
  source.start(playHead);
  playHead += buffer.duration;
  playing.push(source);
  source.onended = () => {
    playing = playing.filter((s) => s !== source);
  };
}

function flushPlayback() {
  for (const source of playing) {
    try {
      source.stop();
    } catch {}
  }
  playing = [];
  playHead = 0;
}

// ---------- 마이크 ----------
async function startMic() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  captureCtx = new AudioContext({ sampleRate: 16000 });
  await captureCtx.audioWorklet.addModule("/worklet.js");
  const source = captureCtx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(captureCtx, "mic-capture");
  analyser = captureCtx.createAnalyser();
  analyser.fftSize = 256;
  source.connect(analyser);
  source.connect(node);
  node.port.onmessage = (message) => {
    if (!micOn) return;
    const bytes = new Uint8Array(message.data);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x2000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
    send({ type: "audio", data: btoa(binary) });
  };
  drawMeter();
}

els.mic.addEventListener("click", async () => {
  ensurePlayCtx();
  if (!captureCtx) {
    try {
      await startMic();
    } catch (error) {
      els.state.textContent = "마이크 권한이 필요합니다";
      return;
    }
  }
  micOn = !micOn;
  els.mic.classList.toggle("live", micOn);
  els.state.textContent = micOn ? STATE_TEXT.listening : "마이크 꺼짐";
});

function drawMeter() {
  const canvas = els.meter;
  const g = canvas.getContext("2d");
  const data = new Uint8Array(analyser.frequencyBinCount);
  const bars = 36;
  const tick = () => {
    analyser.getByteFrequencyData(data);
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < bars; i++) {
      const value = micOn ? data[Math.floor((i / bars) * 80)] / 255 : 0;
      const height = Math.max(3, value * canvas.height);
      g.fillStyle = value > 0.35 ? "#3d5afe" : "#c9cdd6";
      g.fillRect(i * 10, (canvas.height - height) / 2, 5, height);
    }
    requestAnimationFrame(tick);
  };
  tick();
}

// ---------- 글자 입력(예비) ----------
els.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = els.text.value.trim();
  if (!text) return;
  ensurePlayCtx();
  send({ type: "text", text });
  els.text.value = "";
});

// Esc로 끼어들기(말 끊기)
document.addEventListener("keydown", (event) => {
  if (event.code === "Escape") send({ type: "interrupt" });
});

connect();
