// 셸 계층: 마이크와 스피커, 대화 기록, AutoRAG·Qwen 호출 패널
const $ = (id) => document.getElementById(id);
const els = {
  log: $("log"),
  status: $("status"),
  hint: $("hint"),
  form: $("form"),
  text: $("text"),
  mic: $("mic"),
  screen: $("screen"),
  meter: $("meter"),
  latency: $("latency"),
  autorag: $("autorag"),
  autoragCount: $("autorag-count"),
  qwen: $("qwen"),
  qwenCount: $("qwen-count"),
  kernelModel: $("kernel-model"),
};

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text != null) node.textContent = text;
  return node;
}

function stick(container) {
  container.scrollTop = container.scrollHeight;
}

let ws;
let micOn = false;
let ptt = false;
let talking = false;
let sharing = false;
let kernelState = "connecting";
let captureCtx;
let playCtx;
let playHead = 0;
let playing = [];
let analyser;
let pendingUser = null;
let pendingSay = null;
let runningTools = [];
let lastFiles = null;
const totals = { qwen: 0, tokens: 0, autorag: 0 };

// ---------- 서버 연결 ----------
function connect() {
  ws = new WebSocket(`ws://${location.host}/ws`);
  ws.addEventListener("open", () => ptt && send({ type: "mode", pushToTalk: true }));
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
      if (event.model) {
        els.kernelModel.textContent = event.model;
        check("kernel", "ok", `${event.model} 연결됨`);
      }
      setState(event.state);
      break;
    case "user":
      showUser(event.text, event.final);
      break;
    case "assistant":
      showSay(event.text, event.final);
      break;
    case "audio":
      playChunk(event.data);
      break;
    case "flush":
      flushPlayback();
      if (pendingSay) {
        pendingSay.classList.remove("pending");
        pendingSay.classList.add("cut");
        pendingSay = null;
      }
      break;
    case "tool":
      showTool(event);
      break;
    case "results":
      showFiles(event);
      break;
    case "versions":
      showFiles(event);
      break;
    case "opened":
      markOpened(event.path);
      break;
    case "cursor":
      showCursor(event);
      break;
    case "calls":
      for (const call of event.entries) addCall(call, false);
      break;
    case "call":
      addCall(event.entry, true);
      break;
    case "latency":
      els.latency.textContent = `첫 소리 ${(event.firstAudioMs / 1000).toFixed(1)}s`;
      break;
    case "error":
      addEntry("say", "●", event.message).classList.add("cut");
      break;
  }
}

// ---------- 상태 줄 ----------
const STATUS = {
  connecting: ["Qwen 실시간 모델에 연결하는 중…", ""],
  hearing: ["듣는 중…", ""],
  thinking: ["생각하는 중…", "esc로 끊기"],
  working: ["실행하는 중…", ""],
  speaking: ["답하는 중…", "말을 걸거나 esc로 끊기"],
};

function setState(state) {
  kernelState = state;
  els.status.className = "status mono";
  els.status.replaceChildren();
  els.mic.classList.toggle("hearing", state === "hearing");
  if (state === "offline" || state === "text-only") {
    els.status.classList.add("off");
    els.status.textContent = "실시간 음성 모델에 닿지 않습니다. 글자로 시키면 qwen3.8-flash가 대신 처리합니다";
    check("kernel", "fail", "실시간 모델 끊김, 글자 입력은 가능");
  } else if (STATUS[state]) {
    const [text, paren] = STATUS[state];
    els.status.append(el("span", "spin", "✳"), text);
    if (paren) els.status.append(el("span", "paren", ` (${paren})`));
  } else {
    els.status.classList.add("idle");
    els.status.textContent = !micOn
      ? "마이크가 꺼져 있습니다. 글자로 시킬 수 있습니다"
      : ptt
        ? "스페이스를 누른 채로 말씀하세요"
        : "말씀하세요";
  }
  if (state === "hearing") {
    activate("shell");
    if (!pendingUser) pendingUser = addEntry("user pending", ">", "…");
  }
  if (state === "thinking" || state === "speaking") activate("kernel");
  renderHint();
}

function renderHint() {
  els.hint.replaceChildren();
  const mark = el("span", "mark", "▸▸ ");
  const mic = el("a", micOn ? "" : "off", micOn ? "마이크 켜짐" : "마이크 꺼짐");
  mic.onclick = toggleMic;
  const screen = el("a", sharing ? "" : "off", sharing ? "화면 보는 중" : "화면 안 봄");
  screen.onclick = toggleScreen;
  const mode = el("a", "", ptt ? "눌러서 말하기(스페이스)" : "항상 듣기");
  mode.onclick = togglePtt;
  els.hint.append(mark, mic, " · ", mode, " · ", screen, " · esc 말 끊기");
}

// ---------- OS 계층 탭 ----------
function activate(layer) {
  for (const tab of document.querySelectorAll(".tab")) tab.classList.toggle("active", tab.dataset.layer === layer);
}

// ---------- 대화 기록 ----------
function addEntry(kind, bullet, text) {
  els.log.querySelector(".hello")?.remove();
  const entry = el("div", `entry ${kind}`);
  entry.append(el("span", "bullet", bullet), el("div", "body"));
  entry.lastChild.append(el("span", "text", text));
  els.log.append(entry);
  stick(els.log);
  return entry;
}

function showUser(text, final) {
  if (!pendingUser) pendingUser = addEntry("user pending", ">", "");
  if (text) pendingUser.querySelector(".text").textContent = text;
  if (final) {
    if (!text) pendingUser.remove();
    pendingUser.classList.remove("pending");
    pendingUser = null;
    activate("shell");
  }
  stick(els.log);
}

function showSay(text, final) {
  if (!pendingSay) pendingSay = addEntry("say pending", "●", "");
  pendingSay.querySelector(".text").textContent = text;
  if (final) {
    pendingSay.classList.remove("pending");
    pendingSay = null;
  }
  stick(els.log);
}

function prettyArgs(raw) {
  try {
    const args = JSON.parse(raw || "{}");
    return Object.values(args)
      .map((value) => {
        if (Array.isArray(value)) return value.map((item) => item.app ?? JSON.stringify(item)).join(" + ");
        const text = String(value);
        const short = text.includes("/demo-data/") ? text.split("/").pop() : text;
        return `"${short.length > 54 ? `${short.slice(0, 54)}…` : short}"`;
      })
      .join(", ");
  } catch {
    return "";
  }
}

function showTool(event) {
  if (event.status === "running") {
    // 도구가 불리면 모델의 말은 한 번 끝난 것이다
    if (pendingSay) {
      pendingSay.classList.remove("pending");
      pendingSay = null;
    }
    els.log.querySelector(".hello")?.remove();
    const entry = el("div", "entry tool running");
    const body = el("div", "body");
    const head = el("div");
    head.append(el("span", "tool-name", event.name), el("span", "tool-args", `(${prettyArgs(event.args)})`));
    body.append(head);
    entry.append(el("span", "bullet", "●"), body);
    els.log.append(entry);
    runningTools.push({ key: event.name + event.args, entry });
    activate(event.name === "find_files" ? "fs" : event.name === "read_file" ? "kernel" : "driver");
    stick(els.log);
    return;
  } else {
    const index = runningTools.findIndex((tool) => tool.key === event.name + event.args);
    if (index < 0) return;
    const { entry } = runningTools.splice(index, 1)[0];
    entry.classList.remove("running");
    const summary = event.summary ?? "완료";
    if (summary.startsWith("실패")) entry.classList.add("failed");
    const sub = el("div", "sub");
    sub.append(el("span", "", summary));
    const files = entry.querySelector(".files");
    entry.querySelector(".body").insertBefore(sub, files);
  }
  stick(els.log);
}

function showFiles(event) {
  const tool = runningTools.findLast((item) => /^(find_files|open_file)/.test(item.key));
  if (!tool || !event.versions?.length) {
    lastFiles = null;
    return;
  }
  const files = el("div", "files");
  for (const version of event.versions) {
    const row = el("div", "file");
    row.dataset.path = version.path;
    const name = el("span", "name", version.name);
    row.append(el("span", "tag", "버전"), name, el("span", "date", version.modified.slice(5)));
    if (version.identical_copies?.length) name.append(el("span", "copy", `  + 내용이 같은 사본 ${version.identical_copies.length}개`));
    files.append(row);
  }
  tool.entry.querySelector(".body").append(files);
  lastFiles = files;
  stick(els.log);
}

// 화면 조작: 일마다 커서 하나, 한 줄씩 진행을 보여 준다
function showCursor(event) {
  const tool = runningTools.findLast((item) => item.key.startsWith("use_mac"));
  const host = tool?.entry ?? els.log.querySelector(".entry.tool:last-of-type");
  if (!host) return;
  let box = host.querySelector(".cursors");
  if (!box) {
    box = el("div", "cursors");
    host.querySelector(".body").append(box);
  }
  let row = box.querySelector(`[data-id="${event.id}"]`);
  if (!row) {
    row = el("div", "cursor-row");
    row.dataset.id = event.id;
    row.append(el("span", "cursor-label"), el("span", "cursor-action"));
    box.append(row);
  }
  row.classList.toggle("done", !!event.done);
  row.querySelector(".cursor-label").textContent = `➤ ${event.label ?? event.app}`;
  row.querySelector(".cursor-action").textContent = `${event.done ? "✓" : `${event.step}단계`}  ${event.action ?? ""}`;
  activate("driver");
  stick(els.log);
}

function markOpened(path) {
  for (const row of document.querySelectorAll(".file")) row.classList.toggle("opened", row.dataset.path === path);
}

function hello() {
  const box = el("div", "hello");
  box.append(el("div", "", "이렇게 말해 보세요"));
  for (const line of [
    "박팀장이 카톡으로 보낸 견적서 열어 줘",
    "그 견적서 총액만 읽어 줘",
    "이거 박팀장한테 메일 초안으로 붙여 줘",
  ]) {
    const row = el("div");
    row.append("  ", el("b", "", `"${line}"`));
    box.append(row);
  }
  els.log.append(box);
}

// ---------- AutoRAG, Qwen 패널 ----------
function clock(at) {
  const d = new Date(at);
  return [d.getHours(), d.getMinutes(), d.getSeconds()].map((n) => String(n).padStart(2, "0")).join(":");
}

function addCall(call, live) {
  if (call.kind === "autorag") addAutorag(call);
  else if (call.kind === "qwen") addQwen(call);
  if (!live) return;
  if (call.kind === "autorag") activate("fs");
  if (call.kind === "driver") activate("driver");
}

function addAutorag(call) {
  const block = el("div", "block");
  if (call.label === "파일 변화 감지") {
    block.append(el("div", "notice", `● 파일 변화 감지  ${call.detail}`));
  } else {
    totals.autorag++;
    els.autoragCount.textContent = `호출 ${totals.autorag}`;
    const cmd = el("div", "cmd");
    const command = call.command ?? call.label;
    const quoted = command.match(/^(.*?)(".*")(.*)$/);
    cmd.append(el("span", "cwd", "~/demo-data"), " ", el("span", "chev", "❯"), " ");
    if (quoted) cmd.append(quoted[1], el("span", "arg", quoted[2]), quoted[3]);
    else cmd.append(command);
    block.append(cmd);
    for (const [score, origin, name] of call.rows ?? []) {
      const out = el("div", "out");
      out.append(el("span", "score", score), el("span", "origin", origin), el("span", "name", name));
      block.append(out);
    }
    const done = el("div", `done${call.ok ? "" : " fail"}`);
    done.append(el("span", "check", call.ok ? "✓ " : "✗ "), call.result || call.detail || "완료");
    if (call.ms != null) done.append(el("span", "ms", ` [${(call.ms / 1000).toFixed(1)}s]`));
    block.append(done);
  }
  els.autorag.append(block);
  stick(els.autorag);
}

function addQwen(call) {
  totals.qwen++;
  totals.tokens += call.tokens ?? 0;
  els.qwenCount.textContent = `호출 ${totals.qwen} · ${totals.tokens.toLocaleString()} tok`;
  const row = el("div", `q${call.ok ? "" : " fail"}`);
  const body = el("div");
  const first = el("div");
  const kind = call.label.includes("asr") ? " asr" : call.label.includes("realtime") ? "" : " text";
  first.append(el("span", `model${kind}`, `[${call.label}]`), " ", el("span", "what", call.detail));
  const meta = [call.tokens ? `${call.tokens.toLocaleString()} tok` : "", call.ms != null ? `${call.ms}ms` : ""]
    .filter(Boolean)
    .join(" · ");
  if (meta) first.append(el("span", "meta", `  ${meta}`));
  body.append(first);
  if (call.result) body.append(el("div", "more", call.result));
  row.append(el("time", "", clock(call.at)), body);
  els.qwen.append(row);
  stick(els.qwen);
}

// ---------- 스피커 ----------
let outGain;
let recDest;

function ensurePlayCtx() {
  if (!playCtx) {
    playCtx = new AudioContext({ sampleRate: 24000 });
    // 모델의 목소리는 스피커와 녹화 양쪽으로 보낸다
    outGain = playCtx.createGain();
    outGain.connect(playCtx.destination);
    recDest = playCtx.createMediaStreamDestination();
    outGain.connect(recDest);
  }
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
  source.connect(outGain);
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
let micStream;

async function startMic() {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
  });
  micStream = stream;
  captureCtx = new AudioContext({ sampleRate: 16000 });
  await captureCtx.audioWorklet.addModule("/worklet.js");
  const source = captureCtx.createMediaStreamSource(stream);
  const node = new AudioWorkletNode(captureCtx, "mic-capture");
  analyser = captureCtx.createAnalyser();
  analyser.fftSize = 256;
  source.connect(analyser);
  source.connect(node);
  node.port.onmessage = (message) => {
    if (!micOn || (ptt && !talking)) return;
    const bytes = new Uint8Array(message.data);
    let binary = "";
    for (let i = 0; i < bytes.length; i += 0x2000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x2000));
    send({ type: "audio", data: btoa(binary) });
  };
  drawMeter();
}

async function toggleMic() {
  ensurePlayCtx();
  if (!captureCtx) {
    try {
      await startMic();
    } catch {
      check("shell", "fail", "마이크 권한이 필요합니다");
      els.status.className = "status mono off";
      els.status.textContent = "마이크 권한이 필요합니다";
      return false;
    }
  }
  micOn = !micOn;
  els.mic.classList.toggle("on", micOn);
  check("shell", micOn ? "ok" : "", micOn ? "마이크 켜짐" : "마이크 꺼짐");
  setState(kernelState);
  return true;
}

els.mic.addEventListener("click", toggleMic);

function drawMeter() {
  const canvas = els.meter;
  const g = canvas.getContext("2d");
  const data = new Uint8Array(analyser.frequencyBinCount);
  const bars = 21;
  const tick = () => {
    analyser.getByteFrequencyData(data);
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < bars; i++) {
      const value = micOn ? data[Math.floor((i / bars) * 70)] / 255 : 0;
      const height = Math.max(4, value * canvas.height);
      g.fillStyle = value > 0.3 ? "#e2702b" : "#c9c9c4";
      g.fillRect(i * 8, (canvas.height - height) / 2, 4, height);
    }
    requestAnimationFrame(tick);
  };
  tick();
}

// ---------- 화면 보여 주기 ----------
let displayStream;
let screenVideo;
let screenTimer;

// 화면 보기와 시연 녹화가 같은 화면 스트림을 나눠 쓴다
async function ensureDisplay() {
  if (displayStream?.active) return displayStream;
  displayStream = await navigator.mediaDevices.getDisplayMedia({
    video: { frameRate: 30, width: { ideal: 1920 } },
    audio: false,
  });
  screenVideo = document.createElement("video");
  screenVideo.srcObject = displayStream;
  screenVideo.muted = true;
  await screenVideo.play();
  displayStream.getVideoTracks()[0].addEventListener("ended", () => {
    if (sharing) toggleScreen();
    if (recorder) toggleRecord();
  });
  return displayStream;
}

function releaseDisplay() {
  if (sharing || recorder) return;
  for (const track of displayStream?.getTracks() ?? []) track.stop();
  displayStream = undefined;
}

async function toggleScreen() {
  if (sharing) {
    sharing = false;
    clearInterval(screenTimer);
    els.screen.classList.remove("on");
    releaseDisplay();
    renderHint();
    return;
  }
  try {
    await ensureDisplay();
    sharing = true;
    els.screen.classList.add("on");
    // 말하는 동안에만 1초에 한 장씩 보낸다
    screenTimer = setInterval(() => {
      if (kernelState === "hearing") sendFrame();
    }, 1000);
    renderHint();
  } catch {}
}

// ---------- 시연 녹화: 화면 + 내 목소리 + 모델 목소리를 한 파일로 ----------
let recorder;

async function toggleRecord() {
  if (recorder) {
    recorder.stop();
    recorder = undefined;
    $("record").classList.remove("rec");
    releaseDisplay();
    return;
  }
  try {
    ensurePlayCtx();
    const display = await ensureDisplay();
    if (micStream) playCtx.createMediaStreamSource(micStream).connect(recDest);
    const stream = new MediaStream([...display.getVideoTracks(), ...recDest.stream.getAudioTracks()]);
    const id = `take-${new Date().toTimeString().slice(0, 8).replaceAll(":", "")}`;
    let queue = Promise.resolve();
    recorder = new MediaRecorder(stream, {
      mimeType: "video/webm;codecs=vp9,opus",
      videoBitsPerSecond: 10_000_000,
      audioBitsPerSecond: 128_000,
    });
    recorder.ondataavailable = (event) => {
      if (!event.data.size) return;
      queue = queue.then(() => fetch(`/api/recording?id=${id}`, { method: "POST", body: event.data }));
    };
    recorder.start(1000);
    $("record").classList.add("rec");
  } catch {}
}

$("record").addEventListener("click", toggleRecord);

function sendFrame() {
  if (!sharing || !screenVideo?.videoWidth) return;
  const scale = Math.min(1, 1280 / screenVideo.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(screenVideo.videoWidth * scale);
  canvas.height = Math.round(screenVideo.videoHeight * scale);
  canvas.getContext("2d").drawImage(screenVideo, 0, 0, canvas.width, canvas.height);
  let quality = 0.6;
  let data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
  while (data.length > 250000 && quality > 0.2) {
    quality -= 0.1;
    data = canvas.toDataURL("image/jpeg", quality).split(",")[1];
  }
  if (data.length <= 250000) send({ type: "image", data });
}

els.screen.addEventListener("click", toggleScreen);

// ---------- 글자 입력(예비) ----------
els.form.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = els.text.value.trim();
  if (!text) return;
  ensurePlayCtx();
  send({ type: "text", text });
  els.text.value = "";
});

document.addEventListener("keydown", (event) => {
  if (event.code === "Escape") send({ type: "interrupt" });
  if (event.code === "Space" && ptt && micOn && document.activeElement !== els.text) {
    event.preventDefault();
    if (event.repeat || talking) return;
    talking = true;
    flushPlayback();
    send({ type: "talk", down: true });
  }
});

document.addEventListener("keyup", (event) => {
  if (event.code !== "Space" || !talking) return;
  // 말끝이 잘리지 않게 조금 더 듣고 끊는다
  setTimeout(() => {
    talking = false;
    send({ type: "talk", down: false });
  }, 250);
});

// 눌러서 말하기: 시끄러운 곳에서는 스페이스를 누른 동안만 듣는다
function togglePtt() {
  ptt = !ptt;
  send({ type: "mode", pushToTalk: ptt });
  els.text.blur();
  setState(kernelState === "hearing" ? "listening" : kernelState);
}

// ---------- 온보딩 ----------
function check(name, state, text) {
  const row = $(`check-${name}`);
  if (!row) return;
  row.className = state;
  if (text) row.querySelector("span").textContent = text;
}

function goLive() {
  document.body.classList.add("live");
  setState(kernelState);
}

$("start-voice").addEventListener("click", async () => {
  if (!micOn) await toggleMic();
  goLive();
});

$("start-text").addEventListener("click", () => {
  ensurePlayCtx();
  goLive();
  els.text.focus();
});

check("kernel", "wait");
check("fs", "wait");
fetch("/api/info")
  .then((res) => res.json())
  .then((info) => check("fs", "ok", `AutoRAG · ${info.corpus} ${info.files}개 파일 색인됨`))
  .catch(() => check("fs", "fail", "서버에 닿지 않습니다"));

hello();
setState("connecting");
renderHint();
if (new URLSearchParams(location.search).has("live")) {
  document.body.classList.add("instant");
  goLive();
  setTimeout(() => document.body.classList.remove("instant"), 300);
}
connect();
