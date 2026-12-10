import { copyFileSync, existsSync, readdirSync, renameSync, statSync } from "node:fs";
import { basename, join } from "node:path";
import { timed } from "../calllog";
import { config, ROOT } from "../config";
import type { ToolSpec } from "./types";

// 방금 받은 파일이 떨어지는 폴더. 시연에서는 저장소의 demo-inbox, 실제로는 다운로드 폴더를 가리키게 한다.
const INBOX = process.env.VOICE_OS_INBOX ?? join(ROOT, "demo-inbox");

const squash = (text: string) => text.toLowerCase().replace(/[\s_\-.()]+/g, "");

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
    "파일을 다른 폴더로 옮기거나 복사한다. 방금 내려받은 파일(다운로드 폴더)을 문서 폴더로 옮겨 달라고 하면 호출한다. 옮긴 파일은 곧바로 색인되어 내용으로 찾을 수 있게 된다.",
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
    // 받은 파일 폴더에서 먼저 찾고, 없으면 방금 찾은 결과에서 찾는다
    const inbox = existsSync(INBOX)
      ? readdirSync(INBOX).filter((name) => !name.startsWith(".")).map((name) => join(INBOX, name))
      : [];
    const source = pick(spoken, inbox) ?? pick(spoken, ctx.lastHits.map((hit) => hit.path));
    if (!source || !existsSync(source) || !statSync(source).isFile()) {
      return { error: `'${spoken}'에 맞는 파일을 받은 파일 폴더에서 찾지 못했습니다.`, inbox: inbox.map((file) => basename(file)) };
    }
    const target = join(folder, basename(source));
    const copy = args.copy === true || !!process.env.VOICE_OS_KEEP_INBOX;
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
    ctx.currentFile = target;
    return { ok: true, moved: basename(source), to: String(args.to), path: target, note: "옮긴 파일은 몇 초 안에 색인된다. 이어서 이 파일을 다루려면 path를 그대로 쓴다." };
  },
};
