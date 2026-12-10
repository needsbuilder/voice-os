import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { timed } from "../calllog";
import type { ToolContext, ToolSpec } from "./types";

async function sh(cmd: string[]): Promise<string> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(err.trim().slice(0, 200) || `${cmd[0]} exit ${code}`);
  return out.trim();
}

// 모델이 번호, 파일 이름, 경로 중 무엇을 줘도 실제 경로로 푼다
export function resolveFile(ref: unknown, ctx: ToolContext): string | undefined {
  const text = String(ref ?? "").trim();
  if (!text) return ctx.currentFile;
  if (/^\d+$/.test(text)) return ctx.lastHits[Number(text) - 1]?.path;
  if (text.startsWith("/") && existsSync(text)) return resolve(text);
  const byName = ctx.lastHits.find((hit) => hit.name === text || hit.name.includes(text) || text.includes(hit.name));
  if (byName) return byName.path;
  return ctx.currentFile;
}

const fileParam = {
  type: "string",
  description: "파일 경로(find_files 결과의 path). 비우면 방금 다룬 파일.",
};

export const openFile: ToolSpec = {
  name: "open_file",
  description: "파일을 맥의 기본 앱으로 연다. 사용자가 열어 달라, 보여 달라, 띄워 달라고 하면 호출한다.",
  parameters: { type: "object", properties: { path: fileParam }, required: ["path"] },
  async run(args, ctx) {
    const path = resolveFile(args.path, ctx);
    if (!path || !existsSync(path)) return { error: "파일을 찾지 못했습니다. find_files를 먼저 호출하세요." };
    // 평가를 돌릴 때는 창이 앞으로 튀어나오지 않게 뒤에서 연다
    const cmd = process.env.VOICE_OS_OPEN_BG ? ["open", "-g", path] : ["open", path];
    await timed("driver", "open", basename(path), () => sh(cmd), () => "열림");
    ctx.currentFile = path;
    ctx.emit({ type: "opened", path, name: basename(path) });
    return { ok: true, opened: basename(path) };
  },
};

export const revealInFinder: ToolSpec = {
  name: "reveal_in_finder",
  description: "Finder에서 파일이 있는 위치를 보여 준다. 어디 있는지, 폴더를 보여 달라고 하면 호출한다.",
  parameters: { type: "object", properties: { path: fileParam }, required: ["path"] },
  async run(args, ctx) {
    const path = resolveFile(args.path, ctx);
    if (!path || !existsSync(path)) return { error: "파일을 찾지 못했습니다. find_files를 먼저 호출하세요." };
    await timed("driver", "open -R", basename(path), () => sh(process.env.VOICE_OS_OPEN_BG ? ["open", "-g", "-R", path] : ["open", "-R", path]), () => "Finder에 표시");
    ctx.currentFile = path;
    return { ok: true, revealed: basename(path) };
  },
};
