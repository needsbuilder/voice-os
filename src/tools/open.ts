import { existsSync } from "node:fs";
import { basename, resolve } from "node:path";
import { timed } from "../calllog";
import { askSentence, familyKey, versionsOf, type Version } from "./find";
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

// 사용자의 말이 버전 하나를 딱 집었는지 본다. "초안", "v3", "수정"처럼 한 버전에만 있는 낱말이면 그 버전,
// "최신", "가장 최근"이면 마지막 수정본. "최종"처럼 여러 버전에 걸친 말은 집지 못한 것으로 본다.
function pickVersion(versions: Version[], words: string): Version | undefined {
  const said = words.toLowerCase().replace(/\s+/g, "");
  if (!said) return undefined;
  if (/최신|최근|마지막|가장나중/.test(said)) return versions[0];
  const key = familyKey(versions[0]!.name);
  const tokensOf = (version: Version) =>
    basename(version.name)
      .replace(/\.[^.]+$/, "")
      .replace(key, "")
      .toLowerCase()
      .split(/[_\s()\-]+/)
      .filter((token) => token.length > 1);
  const all = versions.map(tokensOf);
  const matches = versions.filter((_, index) =>
    all[index]!.some((token) => said.includes(token) && all.every((other, j) => j === index || !other.includes(token))),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export const openFile: ToolSpec = {
  name: "open_file",
  description: "파일을 맥의 기본 앱으로 연다. 사용자가 열어 달라, 보여 달라, 띄워 달라고 하면 호출한다.",
  parameters: {
    type: "object",
    properties: {
      path: fileParam,
      user_words: {
        type: "string",
        description: "사용자가 이 파일을 가리킨 말 그대로. 예: '견적서 최종본', '초안', '응 그걸로'",
      },
    },
    required: ["path", "user_words"],
  },
  async run(args, ctx) {
    let path = resolveFile(args.path, ctx);
    if (!path || !existsSync(path)) return { error: "파일을 찾지 못했습니다. find_files를 먼저 호출하세요." };

    // 같은 문서의 버전이 여럿이면, 사용자가 버전을 집었거나 되물음에 답한 뒤에만 연다
    const versions = versionsOf(path);
    if (versions.length > 1) {
      const key = familyKey(basename(path));
      const picked = pickVersion(versions, String(args.user_words ?? ""));
      const answered = (ctx.offered.get(key) ?? Infinity) < ctx.turn;
      if (picked) path = picked.path;
      else if (!answered) {
        ctx.offered.set(key, ctx.turn);
        ctx.emit({ type: "versions", versions });
        return {
          needs_confirmation: true,
          note: `'${key}' 문서의 버전이 ${versions.length}개 있어 아직 열지 않았다. 다른 말 없이 ask의 문장을 그대로 말해 되물어라. 열었다거나 열겠다고 말하지 않는다.`,
          ask: askSentence(versions),
          versions,
        };
      }
      // 사본을 가리켰으면 원본으로 맞춘다
      const canonical = versions.find((v) => v.identical_copies?.includes(basename(path!)));
      if (canonical) path = canonical.path;
    }

    // 평가를 돌릴 때는 창이 앞으로 튀어나오지 않게 뒤에서 연다
    const target = path;
    const cmd = process.env.VOICE_OS_OPEN_BG ? ["open", "-g", target] : ["open", target];
    await timed("driver", "open", basename(target), () => sh(cmd), () => "열림");
    ctx.currentFile = target;
    ctx.emit({ type: "opened", path: target, name: basename(target) });
    return { ok: true, opened: basename(target) };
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
