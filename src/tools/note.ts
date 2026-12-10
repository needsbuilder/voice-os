import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { timed } from "../calllog";
import type { ToolSpec } from "./types";

async function run(cmd: string[]): Promise<string> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(err.trim().slice(0, 200) || `${cmd[0]} exit ${code}`);
  return out.trim();
}

// 옵시디언이 열어 둔 보관함의 폴더
function obsidianVault(): string | undefined {
  if (process.env.VOICE_OS_OBSIDIAN_VAULT) return process.env.VOICE_OS_OBSIDIAN_VAULT;
  try {
    const file = join(homedir(), "Library", "Application Support", "obsidian", "obsidian.json");
    const vaults = Object.values(JSON.parse(readFileSync(file, "utf8")).vaults ?? {}) as { path: string; open?: boolean }[];
    return (vaults.find((vault) => vault.open) ?? vaults[0])?.path;
  } catch {
    return undefined;
  }
}

export const writeNote: ToolSpec = {
  name: "write_note",
  description:
    "메모를 적는다. 사용자가 메모해 달라, 적어 둬, 기록해 달라고 하면 호출한다. 맥의 메모 앱(notes)이나 옵시디언(obsidian)에 새 메모를 만들고 보여 준다. 사용자가 앱을 말하지 않으면 notes.",
  parameters: {
    type: "object",
    properties: {
      app: { type: "string", description: "어디에 적을지", enum: ["notes", "obsidian"] },
      title: { type: "string", description: "메모 제목. 짧게." },
      body: { type: "string", description: "메모 내용. 사용자가 말한 것과 방금 찾거나 계산한 결과를 그대로." },
    },
    required: ["title", "body"],
  },
  async run(args) {
    const title = String(args.title ?? "메모").trim().replace(/[\\/:]/g, " ");
    const body = String(args.body ?? "").trim();
    const background = !!process.env.VOICE_OS_OPEN_BG;

    if (String(args.app) === "obsidian") {
      const vault = obsidianVault();
      if (!vault || !existsSync(vault)) return { error: "옵시디언 보관함을 찾지 못했습니다." };
      const folder = join(vault, "Voice OS");
      mkdirSync(folder, { recursive: true });
      const file = join(folder, `${title}.md`);
      await timed(
        "driver",
        "Obsidian 메모",
        `${title}.md`,
        async () => {
          writeFileSync(file, `${body}\n`);
          if (!background) await run(["open", `obsidian://open?path=${encodeURIComponent(file)}`]);
        },
        () => "보관함에 저장",
      );
      return { ok: true, noted: title, where: "옵시디언" };
    }

    // 맥의 메모 앱: 글자는 인자로 넘겨 따옴표 문제를 피한다
    const script = `on run argv
  set noteTitle to item 1 of argv
  set noteBody to item 2 of argv
  tell application "Notes"
    set created to make new note with properties {name:noteTitle, body:"<div><b>" & noteTitle & "</b></div><div>" & noteBody & "</div>"}
    ${background ? "" : "activate\n    show created"}
  end tell
end run`;
    await timed(
      "driver",
      "메모 앱",
      title,
      () => run(["osascript", "-e", script, title, body.replace(/\n/g, "<br>")]),
      () => "새 메모",
    );
    return { ok: true, noted: title, where: "메모 앱" };
  },
};
