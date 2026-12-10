import { copyFileSync, existsSync, readdirSync, renameSync, statSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { recordCall, timed } from "../calllog";
import { config, ROOT } from "../config";
import type { ToolContext, ToolSpec } from "./types";

// 방금 받은 파일이 떨어지는 폴더. 시연에서는 저장소의 demo-inbox, 실제로는 다운로드 폴더를 가리키게 한다.
const INBOX = process.env.VOICE_OS_INBOX ?? join(ROOT, "demo-inbox");

const squash = (text: string) => text.toLowerCase().replace(/[\s_\-.()]+/g, "");
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function spawn(cmd: string[]): Promise<{ code: number; out: string; err: string }> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, out: out.trim(), err: err.trim() };
}

async function cua(tool: string, args: Record<string, unknown>, detail: string): Promise<any> {
  const started = performance.now();
  const { code, out, err } = await spawn(["cua-driver", "call", tool, JSON.stringify(args)]);
  let json: any;
  try {
    json = JSON.parse(out);
  } catch {
    json = undefined;
  }
  const ok = code === 0 && !json?.code;
  recordCall({
    kind: "driver",
    label: `cua-driver ${tool}`,
    detail,
    ms: Math.round(performance.now() - started),
    ok,
    result: ok ? (typeof json?.summary === "string" ? json.summary.slice(0, 80) : undefined) : String(json?.refusal?.message ?? json?.code ?? (err || out)).slice(0, 120),
  });
  if (!ok) throw new Error(String(json?.refusal?.message ?? json?.code ?? (err || out) ?? `exit ${code}`));
  return json ?? {};
}

async function openFinderWindow(dirPath: string, bounds: [number, number, number, number]): Promise<void> {
  const escaped = dirPath.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
  const script = [
    'tell application "Finder"',
    `  set w to make new Finder window to (POSIX file "${escaped}" as alias)`,
    "  set current view of w to list view",
    `  set bounds of w to {${bounds.join(", ")}}`,
    "  activate",
    "end tell",
  ].join("\n");
  await spawn(["osascript", "-e", script]);
}

// Finder 창 두 개를 필요하면 알아서 나란히 열고, CUA 커서로 실제 드래그해서 옮긴다. 안 되면 false를 돌려 파일 시스템 폴백으로 넘긴다.
async function tryCuaDrag(source: string, folder: string, target: string, copy: boolean, ctx: ToolContext): Promise<boolean> {
  const fileName = basename(source);
  const srcDir = dirname(source);
  const srcFolder = basename(srcDir);
  const dstFolder = basename(folder);
  const session = "① Finder";
  let started = false;
  try {
    const status = await spawn(["cua-driver", "status"]);
    if (!/daemon is running/i.test(status.out)) return false;

    const apps = await cua("list_apps", {}, "Finder 찾기");
    const finder = (apps.apps ?? []).find((a: any) => a.bundle_id === "com.apple.finder" || a.name === "Finder");
    const pid: number | undefined = finder?.pid;
    if (!pid) return false;

    await cua("start_session", { session }, `${session} 세션 시작`);
    started = true;
    await cua("set_agent_cursor_badge", { session, show_session_label: true }, `${session} 커서 배지`);
    await cua("set_agent_cursor_enabled", { session, enabled: true }, `${session} 커서 표시`);

    const findWindows = async () => {
      const listed = await cua("list_windows", { pid, session }, "Finder 창 찾기");
      const windows: any[] = (listed.windows ?? []).filter((w: any) => w.layer === 0 && w.is_on_screen);
      return {
        srcWin: windows.find((w) => w.title === srcFolder),
        dstWin: windows.find((w) => w.title === dstFolder),
      };
    };

    let { srcWin, dstWin } = await findWindows();
    // 필요한 창이 닫혀 있으면 알아서 나란히 연다
    if (!dstWin || !srcWin) {
      ctx.emit({ type: "cursor", id: 1, label: session, app: "Finder", step: 1, action: "Finder 창 열기", done: false });
      if (!dstWin) await openFinderWindow(folder, [720, 110, 1420, 620]);
      if (!srcWin) await openFinderWindow(srcDir, [60, 110, 700, 470]);
      await sleep(450);
      ({ srcWin, dstWin } = await findWindows());
    }
    if (!srcWin || !dstWin) return false;

    // 원본 창에서 파일 행의 화면 좌표를 읽는다
    const state = await cua(
      "get_window_state",
      { pid, window_id: srcWin.window_id, include_screenshot: false, query: fileName, tree_format: "elements", session },
      `${srcFolder}에서 ${fileName} 위치 찾기`,
    );
    const elements: any[] = state.elements ?? [];
    const match = (role: string) =>
      elements.find(
        (el) =>
          el.role === role &&
          el.frame?.w > 0 &&
          el.frame?.h > 0 &&
          (el.label === fileName || el.title === fileName || el.value === fileName),
      );
    const targetEl = match("AXCell") ?? match("AXTextField") ?? match("AXRow");
    if (!targetEl) return false;

    const sb = srcWin.bounds;
    const db = dstWin.bounds;
    const f = targetEl.frame;
    // 파일 행이 현재 창 뷰포트 안에 있는지 확인
    if (f.y < sb.y + 30 || f.y + f.h > sb.y + sb.height) return false;

    const fromX = Math.min(Math.max(f.x + 55, sb.x + 24), sb.x + sb.width - 30);
    const fromY = f.y + f.h / 2;
    // 대상 창 사이드바를 피해 오른쪽 파일 목록 영역에 내려놓는다
    const toX = db.x + Math.max(db.width * 0.65, Math.min(db.width - 60, 320));
    const toY = db.y + Math.min(db.height - 60, Math.max(120, db.height * 0.65));

    // 대치 확인 창이 뜨지 않도록 대상에 같은 이름 파일이 이미 있으면 먼저 치운다
    if (existsSync(target)) unlinkSync(target);

    ctx.emit({ type: "cursor", id: 1, label: session, app: "Finder", step: 1, action: `${fileName} 끌어 옮기기`, done: false });

    // Finder 두 창을 앞으로 올린 뒤 화면 배율을 읽어 드래그한다
    await cua("bring_to_front", { pid, window_id: dstWin.window_id, session }, `${dstFolder} 창 앞으로`).catch(() => {});
    await cua("bring_to_front", { pid, window_id: srcWin.window_id, session }, `${srcFolder} 창 앞으로`).catch(() => {});
    await sleep(150);

    const desktop = await cua(
      "get_desktop_state",
      { session, max_image_dimension: 0, screenshot_out_file: join(tmpdir(), "voice-os-drag-desktop.png") },
      "화면 좌표 확인",
    );
    const scale = Number(desktop.scale_factor ?? 2);

    const dragArgs: Record<string, unknown> = {
      session,
      scope: "desktop",
      delivery_mode: "foreground",
      from_x: Math.round(fromX * scale),
      from_y: Math.round(fromY * scale),
      to_x: Math.round(toX * scale),
      to_y: Math.round(toY * scale),
      duration_ms: 850,
      steps: 40,
    };
    if (copy) dragArgs.modifier = ["option"];

    await cua("drag", dragArgs, `${fileName} → ${dstFolder}`);

    // Finder 파일 이동 반영 대기
    for (let i = 0; i < 10; i++) {
      if (existsSync(target)) {
        ctx.emit({ type: "cursor", id: 1, label: session, app: "Finder", step: 1, action: `${dstFolder}로 옮김`, done: true });
        return true;
      }
      await sleep(150);
    }
    ctx.emit({ type: "cursor", id: 1, label: session, app: "Finder", step: 1, action: "드래그 미반영 - 직접 옮김", done: true });
    return false;
  } catch {
    return false;
  } finally {
    if (started) await cua("end_session", { session }, `${session} 세션 끝`).catch(() => {});
  }
}

// 말로 부른 이름과 가장 잘 맞는 파일을 고른다
function pick(spoken: string, files: string[]): string | undefined {
  const words = spoken.split(/\s+/).map(squash).filter((word) => word.length > 1);
  let best: { file: string; score: number } | undefined;
  for (const file of files) {
    const name = squash(basename(file));
    const score = words.filter((word) => name.includes(word)).length;
    if (score > 0 && (!best || score > best.score)) best = { file, score };
  }
  return best?.file;
}

export const moveFile: ToolSpec = {
  name: "move_file",
  description:
    "파일을 다른 폴더로 옮기거나 복사한다. 방금 내려받은 파일(다운로드 폴더)을 문서 폴더로 옮겨 달라고 하면 호출한다. Finder 창이 열려 있으면 커서로 직접 끌어 옮기고, 곧바로 색인되어 내용으로 찾을 수 있게 된다.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "옮길 파일의 이름이나 그 일부. 사용자가 부른 그대로. 예: '사업계획서 양식'" },
      to: { type: "string", description: "옮길 폴더", enum: ["문서", "카톡", "메일", "영수증"] },
      copy: { type: "boolean", description: "true면 원본을 남기고 복사한다. 기본은 옮기기." },
    },
    required: ["name", "to"],
  },
  async run(args, ctx) {
    const spoken = String(args.name ?? "").trim();
    const folder = join(config.corpusDir, String(args.to ?? "문서"));
    if (!existsSync(folder)) return { error: `'${args.to}' 폴더가 없습니다.` };
    // 받은 파일 폴더에서 먼저 찾고, 모델이 이미 대상 폴더에 있는 직전 파일 이름을 잘못 넘겼으면 받은 파일 폴더의 양식/최신 파일로 보정한다
    const inbox = existsSync(INBOX)
      ? readdirSync(INBOX).filter((name) => !name.startsWith(".")).map((name) => join(INBOX, name))
      : [];
    let source = pick(spoken, inbox) ?? pick(spoken, ctx.lastHits.map((hit) => hit.path));
    if ((!source || dirname(source) === folder) && inbox.length) {
      source = inbox.find((f) => /양식|계획서|신청서|\.hwpx$/i.test(basename(f))) ?? inbox[0];
    }
    if (!source || !existsSync(source) || !statSync(source).isFile()) {
      return { error: `'${spoken}'에 맞는 파일을 받은 파일 폴더에서 찾지 못했습니다.`, inbox: inbox.map((file) => basename(file)) };
    }
    const target = join(folder, basename(source));
    const copy = args.copy === true || !!process.env.VOICE_OS_KEEP_INBOX;

    const dragged = await tryCuaDrag(source, folder, target, copy, ctx);
    if (!dragged) {
      await timed(
        "driver",
        copy ? "cp" : "mv",
        `${basename(source)} → demo-data/${args.to}`,
        async () => {
          if (copy) copyFileSync(source, target);
          else renameSync(source, target);
        },
        () => (copy ? "복사됨" : "옮김"),
      );
    }
    ctx.currentFile = target;
    return {
      ok: true,
      moved: basename(source),
      to: String(args.to),
      method: dragged ? "cua-drag" : copy ? "copy" : "move",
      path: target,
      note: "옮긴 파일은 몇 초 안에 색인된다. 이어서 이 파일을 다루려면 path를 그대로 쓴다.",
    };
  },
};
