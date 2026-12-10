import { mkdirSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join } from "node:path";
import { parsedPath, retrieve } from "../autorag";
import { timed } from "../calllog";
import { versionsOf } from "./find";
import { resolveFile } from "./open";
import type { ToolSpec } from "./types";

// Claude Code가 일할 폴더. 이 저장소를 건드리지 않게 홈 아래 따로 둔다.
const PROJECT = process.env.VOICE_OS_CODE_DIR ?? join(homedir(), "voice-os-demo");

export const codeAgent: ToolSpec = {
  name: "code_agent",
  description:
    "터미널을 열어 Claude Code를 켜고 코딩 일을 시킨다. 사용자가 클로드 코드에게 시켜 달라, 웹사이트나 기능을 만들어 달라, 코드를 고쳐 달라고 하면 되묻지 말고 바로 호출한다. '내 자기소개서 내용으로'처럼 사용자의 문서가 언급되면 이 도구가 알아서 AutoRAG로 그 문서를 찾아 붙이므로 먼저 찾을 필요가 없다.",
  parameters: {
    type: "object",
    properties: {
      task: { type: "string", description: "Claude Code에게 시킬 일. 사용자가 말한 내용을 빠짐없이 한국어로." },
      file: { type: "string", description: "참고하라고 넘길 파일 경로. 이미 알고 있을 때만 넣는다. 모르면 비워 둔다." },
    },
    required: ["task"],
  },
  async run(args, ctx) {
    const task = String(args.task ?? "").trim();
    if (!task) return { error: "시킬 일이 비어 있습니다." };
    mkdirSync(PROJECT, { recursive: true });
    let file = args.file ? resolveFile(args.file, ctx) : undefined;
    if (!file) {
      // 시킨 말에 내 문서가 언급돼 있으면(예: "내 자기소개서 내용으로") AutoRAG로 찾아 붙인다. 버전이 여럿이면 최신본.
      const words = task.split(/\s+/).map((word) => word.replace(/[^가-힣a-zA-Z0-9]/g, "")).filter((word) => word.length >= 3);
      const hits = await retrieve(task, 5).catch(() => []);
      const hit = hits.find((h) => /\.(hwpx?|pdf|docx?|txt|md)$/i.test(h.name) && words.some((word) => h.name.includes(word.slice(0, 4))));
      if (hit) file = versionsOf(hit.path)[0]?.path ?? hit.path;
    }
    // 한글이나 PDF는 Claude Code가 바로 읽기 어렵다. AutoRAG가 Markdown으로 바꿔 둔 본문을 같이 넘긴다.
    const readable = file ? parsedPath(file) : undefined;
    const prompt = file
      ? `${task}\n\n참고 문서: ${basename(file)}\n이 문서의 본문(Markdown): ${readable ?? file}\n위 본문을 먼저 읽고 그 내용을 바탕으로 작업해 주세요.`
      : task;

    // 따옴표가 섞여도 안전하게, 시킬 말은 파일로 넘긴다
    const dir = join(tmpdir(), "voice-os");
    mkdirSync(dir, { recursive: true });
    const promptFile = join(dir, `claude-task-${Date.now()}.txt`);
    writeFileSync(promptFile, prompt);
    const command = `cd '${PROJECT}' && clear && claude --permission-mode acceptEdits "$(cat '${promptFile}')"`;
    const script = `tell application "Terminal"\nactivate\ndo script "${command.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"\nend tell`;
    await timed(
      "driver",
      "Terminal: claude",
      `${basename(PROJECT)} · ${task.slice(0, 40)}`,
      async () => {
        const proc = Bun.spawn(["osascript", "-e", script], { stdout: "pipe", stderr: "pipe" });
        const [err, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
        if (code !== 0) throw new Error(err.trim().slice(0, 200) || "터미널을 열지 못했습니다");
      },
      () => "Claude Code 시작",
    );
    return { ok: true, started: "Claude Code", project: basename(PROJECT), task, reference: file ? basename(file) : undefined, note: "Claude Code가 터미널에서 일을 시작했다. 끝났다고 말하지 말고, 시켜 놨다고만 말한다." };
  },
};
