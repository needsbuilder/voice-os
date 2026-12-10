// 최종 3분 이하 시연 영상(tmp/video/voice-os-final.mp4)을 빌드한다.
// Screen Studio 스타일 둥근 프레임 + 바깥 여백 Qwen·AutoRAG 상태바 + Oki 원본 음성 믹싱 + 도입·구조·마무리 카드.
import { mkdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { ROOT } from "../src/config";

const OUT_DIR = join(ROOT, "tmp", "video", "final");
mkdirSync(OUT_DIR, { recursive: true });

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FONT_DIR = join(homedir(), "Library", "Fonts");

// 1920x1080 캔버스 안의 녹화 화면 배치 (1920x1246 비율 유지 -> 1406x912)
const VID_W = 1406;
const VID_H = 912;
const VID_X = 257;
const VID_Y = 74;

interface SceneSpec {
  id: string;
  badge: string;
  title: string;
  tags: { kind: "qwen" | "autorag" | "macos"; label: string; value: string }[];
  source: string;
  startSec: number;
  endSec: number;
  blurMail?: boolean;
  vos: { file: string; rawOffsetMs: number }[];
}

const SCENES: SceneSpec[] = [
  {
    id: "scene1",
    badge: "SCENE 01",
    title: "버전이 섞인 파일 찾기 & 메일 초안 첨부",
    tags: [
      { kind: "qwen", label: "Qwen", value: "qwen3.8-omni-flash-realtime" },
      { kind: "autorag", label: "AutoRAG", value: "autorag lite retrieve · duplicates" },
      { kind: "macos", label: "macOS", value: "Hancom HWP · Mail" },
    ],
    source: join(ROOT, "recordings", "take-171525.mov"),
    startSec: 0.5,
    endSec: 34.8,
    blurMail: true,
    vos: [
      { file: join(ROOT, "tmp", "demo-vo", "01.mp3"), rawOffsetMs: 1355 },
      { file: join(ROOT, "tmp", "demo-vo", "02.mp3"), rawOffsetMs: 13031 },
      { file: join(ROOT, "tmp", "demo-vo", "03.mp3"), rawOffsetMs: 19473 },
    ],
  },
  {
    id: "scene2",
    badge: "SCENE 02",
    title: "Finder CUA 드래그 & 한글 사업계획서 자동 작성",
    tags: [
      { kind: "qwen", label: "Qwen", value: "qwen3.8-omni-flash-realtime · qwen4-max" },
      { kind: "autorag", label: "AutoRAG", value: "autorag lite refresh · retrieve" },
      { kind: "macos", label: "CUA", value: "cua-driver drag · HWPX writer" },
    ],
    source: join(ROOT, "recordings", "take-171734.mov"),
    startSec: 0.5,
    endSec: 32.5,
    vos: [
      { file: join(ROOT, "tmp", "demo-vo", "04.mp3"), rawOffsetMs: 1350 },
      { file: join(ROOT, "tmp", "demo-vo", "05.mp3"), rawOffsetMs: 12913 },
    ],
  },
  {
    id: "scene3",
    badge: "SCENE 03",
    title: "AutoRAG 한글 파싱 → 코딩 에이전트 포트폴리오 생성",
    tags: [
      { kind: "qwen", label: "Qwen", value: "qwen3.8-omni-flash-realtime" },
      { kind: "autorag", label: "AutoRAG", value: "autorag lite retrieve (HWPX → Markdown)" },
      { kind: "macos", label: "Agent", value: "Codex CLI · Terminal" },
    ],
    source: join(ROOT, "recordings", "take-172000.mov"),
    startSec: 0.5,
    endSec: 27.3,
    vos: [{ file: join(ROOT, "tmp", "demo-vo", "06.mp3"), rawOffsetMs: 1345 }],
  },
];

async function run(cmd: string[], label: string) {
  const p = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  if (code !== 0) {
    console.error(`[FAIL] ${label}:\n${err || out}`);
    process.exit(1);
  }
  return out.trim();
}

function stageHtml(scene: SceneSpec): string {
  const pillColor = (kind: string) =>
    kind === "qwen"
      ? { dot: "#E5E7EB", text: "#FFFFFF" }
      : kind === "autorag"
        ? { dot: "#D1D5DB", text: "#FFFFFF" }
        : { dot: "#9CA3AF", text: "#E5E7EB" };

  const pills = scene.tags
    .map((t) => {
      const c = pillColor(t.kind);
      return `<div class="pill"><span class="dot" style="background:${c.dot}"></span><span class="k" style="color:${c.text}">${t.label}</span><span class="v">${t.value}</span></div>`;
    })
    .join("");

  const miniMascot = `<svg width="20" height="20" viewBox="0 0 16 16" shape-rendering="crispEdges"><path fill="#F5F2F0" d="M2 0h1v1h1v1h1v1h6V2h1V1h1V0h1v1h1v1h1v14h-3v-1h-1v-1H4v1H3v1H0V2h1V1h1V0z"/><rect x="2" y="5" width="12" height="7" fill="#111"/><rect x="10" y="13" width="4" height="1" fill="#111"/><rect x="5" y="6" width="1" height="2" fill="#F5F2F0"/><rect x="10" y="6" width="1" height="2" fill="#F5F2F0"/><rect x="6" y="10" width="4" height="1" fill="#F5F2F0"/></svg>`;

  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><style>
@font-face { font-family: 'Paperlogy'; src: url('file://${FONT_DIR}/Paperlogy-5Medium.ttf'); font-weight: 500; }
@font-face { font-family: 'Paperlogy'; src: url('file://${FONT_DIR}/Paperlogy-7Bold.ttf'); font-weight: 700; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { width: 1920px; height: 1080px; overflow: hidden; font-family: 'Paperlogy', -apple-system, sans-serif; }
body {
  background: linear-gradient(165deg, #111215 0%, #17191e 55%, #0e0f12 100%);
  position: relative;
  color: #f8fafc;
}
.top {
  position: absolute; top: 0; left: ${VID_X}px; width: ${VID_W}px; height: ${VID_Y}px;
  display: flex; align-items: center; justify-content: space-between;
}
.brand { display: flex; align-items: center; gap: 9px; font-size: 18px; font-weight: 700; letter-spacing: -0.02em; color: rgba(255,255,255,0.92); }
.scene-head { display: flex; align-items: center; gap: 12px; }
.scene-badge {
  font-size: 12px; font-weight: 700; letter-spacing: 0.08em; color: #e5e7eb;
  background: rgba(255, 255, 255, 0.09); border: 1px solid rgba(255, 255, 255, 0.16);
  padding: 4px 10px; border-radius: 999px;
}
.scene-title { font-size: 20px; font-weight: 700; letter-spacing: -0.02em; color: rgba(255,255,255,0.95); }
.frame-shadow {
  position: absolute; left: ${VID_X}px; top: ${VID_Y}px; width: ${VID_W}px; height: ${VID_H}px;
  border-radius: 18px;
  background: #05060a;
  box-shadow: 0 30px 90px rgba(0, 0, 0, 0.58), 0 0 0 1px rgba(255,255,255,0.12);
}
.bottom {
  position: absolute; top: ${VID_Y + VID_H}px; left: 0; width: 1920px; height: ${1080 - (VID_Y + VID_H)}px;
  display: flex; align-items: center; justify-content: center; gap: 14px;
}
.pill {
  display: flex; align-items: center; gap: 9px;
  background: rgba(255, 255, 255, 0.06);
  border: 1px solid rgba(255, 255, 255, 0.12);
  padding: 9px 16px; border-radius: 999px;
  font-size: 15px;
}
.dot { width: 7px; height: 7px; border-radius: 99px; }
.k { font-weight: 700; }
.v { font-family: ui-monospace, 'SF Mono', Menlo, monospace; font-size: 13.5px; color: rgba(255,255,255,0.78); }
</style></head>
<body>
  <div class="top">
    <div class="scene-head"><span class="scene-badge">${scene.badge}</span><span class="scene-title">${scene.title}</span></div>
    <div class="brand">${miniMascot}<span>Voice OS</span></div>
  </div>
  <div class="frame-shadow"></div>
  <div class="bottom">${pills}</div>
</body></html>`;
}

async function renderStageBg(scene: SceneSpec): Promise<string> {
  const html = join(OUT_DIR, `${scene.id}-bg.html`);
  const png = join(OUT_DIR, `${scene.id}-bg.png`);
  writeFileSync(html, stageHtml(scene));
  await run(
    [CHROME, "--headless=new", "--disable-gpu", "--hide-scrollbars", "--window-size=1920,1080", `--screenshot=${png}`, `file://${html}`],
    `chrome bg ${scene.id}`,
  );
  return png;
}

async function renderMask(): Promise<string> {
  const svg = join(OUT_DIR, "mask.svg");
  const png = join(OUT_DIR, "mask.png");
  writeFileSync(
    svg,
    `<svg xmlns="http://www.w3.org/2000/svg" width="${VID_W}" height="${VID_H}"><rect width="${VID_W}" height="${VID_H}" fill="black"/><rect x="0" y="0" width="${VID_W}" height="${VID_H}" rx="18" ry="18" fill="white"/></svg>`,
  );
  await run(["rsvg-convert", "-w", String(VID_W), "-h", String(VID_H), svg, "-o", png], "mask png");
  return png;
}

async function buildScene(scene: SceneSpec, maskPng: string): Promise<string> {
  const bgPng = await renderStageBg(scene);
  const outMp4 = join(OUT_DIR, `${scene.id}.mp4`);
  const dur = (scene.endSec - scene.startSec).toFixed(3);

  // 입력: 0=bgPng, 1=maskPng, 2=sourceMov, 3..=Oki MP3s
  const inputs: string[] = [
    "-loop", "1", "-t", dur, "-i", bgPng,
    "-loop", "1", "-t", dur, "-i", maskPng,
    "-ss", String(scene.startSec), "-to", String(scene.endSec), "-i", scene.source,
  ];
  for (const vo of scene.vos) {
    inputs.push("-i", vo.file);
  }

  // 비디오 필터: (선택적 Mail 보낸 사람 블러) -> 1406x912 리사이즈 -> 둥근 모서리 알파 병합 -> 배경에 합성
  let vidFilter = "[2:v]fps=30,format=rgba";
  if (scene.blurMail) {
    // Mail 작성 창 보낸 사람 이메일 영역(x=440..820, y=350..396 on 1920x1246)을 t>=30.0 구간에서만 부드럽게 가린다
    vidFilter =
      `[2:v]fps=30,format=rgba,split[main][toblur];` +
      `[toblur]crop=380:46:440:350,boxblur=10:2[blurred];` +
      `[main][blurred]overlay=440:350:enable='gte(t,29.5)'`;
  }
  const vGraph =
    `${vidFilter},scale=${VID_W}:${VID_H}:flags=lanczos[scaled];` +
    `[1:v]format=gray[mask];` +
    `[scaled][mask]alphamerge[rounded];` +
    `[0:v]fps=30,format=rgba[bg];` +
    `[bg][rounded]overlay=${VID_X}:${VID_Y}:shortest=1,format=yuv420p[vout]`;

  // 오디오 필터: 시스템 오디오(Qwen 목소리) + 각 Oki MP3를 정확한 오프셋에 배치해 믹싱
  const aParts: string[] = [
    `[2:a]aresample=48000,aformat=channel_layouts=stereo,volume=1.35[sys]`,
  ];
  const mixInputs = ["[sys]"];
  scene.vos.forEach((vo, idx) => {
    const delayMs = Math.max(0, Math.round(vo.rawOffsetMs - scene.startSec * 1000));
    const tag = `[vo${idx}]`;
    aParts.push(
      `[${3 + idx}:a]aresample=48000,aformat=channel_layouts=stereo,volume=1.15,adelay=${delayMs}|${delayMs}${tag}`,
    );
    mixInputs.push(tag);
  });
  aParts.push(
    `${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.95[aout]`,
  );

  const filterComplex = `${vGraph};${aParts.join(";")}`;
  console.log(`[build] rendering ${scene.id} (${dur}s)...`);
  await run(
    [
      "ffmpeg", "-loglevel", "error", "-y",
      ...inputs,
      "-filter_complex", filterComplex,
      "-map", "[vout]", "-map", "[aout]",
      "-c:v", "libx264", "-crf", "19", "-preset", "veryfast", "-r", "30",
      "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2",
      "-t", dur,
      outMp4,
    ],
    `ffmpeg ${scene.id}`,
  );
  return outMp4;
}

async function main() {
  const maskPng = await renderMask();
  const rendered: string[] = [];
  for (const s of SCENES) {
    rendered.push(await buildScene(s, maskPng));
  }

  // 마스코트 번개 오프닝(9.4s) + 3장면 + 구조 카드 + 마무리 카드 이어 붙이기
  const parts = [
    join(ROOT, "tmp", "video", "mascot-intro.mp4"),
    ...rendered,
    join(ROOT, "video", "out", "arch.mp4"),
    join(ROOT, "video", "out", "outro.mp4"),
  ];
  const concatInputs = parts.flatMap((p) => ["-i", p]);
  const vLabels = parts.map((_, i) => `[${i}:v]fps=30,scale=1920:1080,setsar=1,format=yuv420p[v${i}]`);
  const aLabels = parts.map((_, i) => `[${i}:a]aresample=48000,aformat=channel_layouts=stereo[a${i}]`);
  const pairs = parts.map((_, i) => `[v${i}][a${i}]`).join("");
  const finalOut = join(ROOT, "tmp", "video", "voice-os-final.mp4");

  console.log("[build] concatenating final video...");
  await run(
    [
      "ffmpeg", "-loglevel", "error", "-y",
      ...concatInputs,
      "-filter_complex",
      `${vLabels.join(";")};${aLabels.join(";")};${pairs}concat=n=${parts.length}:v=1:a=1[v][a];[a]loudnorm=I=-16:TP=-1.5:LRA=11[anorm]`,
      "-map", "[v]", "-map", "[anorm]",
      "-c:v", "libx264", "-crf", "19", "-preset", "veryfast",
      "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
      finalOut,
    ],
    "concat final",
  );

  const totalDur = await run(
    ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", finalOut],
    "probe final",
  );
  console.log(`[DONE] ${finalOut} (${Number(totalDur).toFixed(1)}s)`);
}

main();
