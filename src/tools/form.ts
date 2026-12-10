import { existsSync, readdirSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { parsedText, retrieve } from "../autorag";
import { timed } from "../calllog";
import { config } from "../config";
import { readHwpx, writeHwpx, type HwpxBlock } from "../hwpx";
import { chat } from "../qwen";
import { resolveFile } from "./open";
import type { ToolSpec } from "./types";

// 양식을 채우는 일은 여러 기록을 맞춰 봐야 해서 플래그십 모델에 맡긴다
const MODEL = process.env.QWEN_WRITER_MODEL ?? "qwen4-max";

// 채울 자리: "기업명: "처럼 값이 빈 줄, "※ ..."로 시작하는 작성 요령
const fillable = (block: HwpxBlock) => /[:：]\s*$/.test(block.text) || /^\s*※/.test(block.text);

export const fillForm: ToolSpec = {
  name: "fill_form",
  description:
    "한글(HWPX) 양식 문서를 사용자의 예전 기록으로 채워 새 한글 파일로 저장하고 연다. 사업계획서, 신청서처럼 항목이 정해진 양식을 채워 달라고 하면 호출한다. 양식 파일은 find_files로 먼저 찾는다.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "채울 양식 파일 경로(find_files 결과의 path). 비우면 방금 다룬 파일." },
      about: {
        type: "string",
        description: "무엇을 찾아서 채울지. 사용자가 말한 그대로. 예: '예전에 낸 사업계획서와 회사 소개, 최근 실적'",
      },
    },
    required: ["about"],
  },
  async run(args, ctx) {
    let path = resolveFile(args.path, ctx);
    // 모델이 없는 경로를 넘겼거나 직전 일반 문서를 넘겼으면 문서 폴더의 양식(.hwpx)을 찾는다
    const findFormFallback = () => {
      const docDir = join(config.corpusDir, "문서");
      if (!existsSync(docDir)) return undefined;
      const found = readdirSync(docDir).find((f) => f.endsWith(".hwpx") && /양식|신청서/.test(f) && !f.includes("작성본"));
      return found ? join(docDir, found) : undefined;
    };
    if (!path || !existsSync(path) || extname(path).toLowerCase() !== ".hwpx") {
      path = findFormFallback();
    }
    if (!path || !existsSync(path)) return { error: "양식 파일을 찾지 못했습니다. find_files를 먼저 호출하세요." };
    if (extname(path).toLowerCase() !== ".hwpx") return { error: "한글(HWPX) 양식만 채울 수 있습니다." };

    let blocks = await readHwpx(path);
    let slots = blocks.map((block, index) => ({ block, index })).filter(({ block }) => fillable(block));
    if (!slots.length) {
      const fb = findFormFallback();
      if (fb && fb !== path) {
        path = fb;
        blocks = await readHwpx(path);
        slots = blocks.map((block, index) => ({ block, index })).filter(({ block }) => fillable(block));
      }
    }
    if (!slots.length) return { error: "이 문서에서 채울 자리를 찾지 못했습니다." };

    // 예전 기록 찾기: 사용자가 말한 것과 양식의 항목 이름으로 AutoRAG를 뒤진다
    const about = String(args.about ?? "").trim() || "예전에 낸 신청서와 회사 소개";
    const headings = blocks.filter((block) => block.kind === "heading").map((block) => block.text);
    const queries = [about, `${headings.slice(1, 3).join(" ")} 예전 제출본`, "회사 소개 주요 실적 최근 현황"];
    const found = (await Promise.all(queries.map((query) => retrieve(query, 6)))).flat();
    const sources: { name: string; modified: string; text: string }[] = [];
    for (const hit of found) {
      if (hit.path === path || basename(hit.path).includes("양식") || sources.some((s) => s.name === hit.name)) continue;
      const text = parsedText(hit.path);
      if (text) sources.push({ name: hit.name, modified: hit.modified, text: text.slice(0, 3200) });
      if (sources.length >= 4) break;
    }
    if (!sources.length) return { error: "양식을 채울 예전 기록을 찾지 못했습니다." };

    const { message } = await chat(
      [
        {
          role: "system",
          content: `너는 사용자의 예전 기록을 바탕으로 양식을 채우는 비서다.
규칙:
- 기록에 있는 사실만 쓴다. 숫자, 이름, 날짜를 지어내지 않는다. 기록에 없는 내용은 "(확인 필요)"라고 쓴다.
- 같은 항목의 숫자가 기록마다 다르면 가장 최근 기록의 것을 쓴다.
- "이름: " 꼴의 빈 줄은 "이름: 값" 한 줄로 채운다.
- "※"로 시작하는 작성 요령 줄은 그 항목의 본문으로 바꾼다. 한 항목은 문단 2개 이내, 문단마다 두세 문장, 사업계획서의 담백한 문체("~한다").
- 아래 JSON만 출력한다: {"fills":[{"index":번호,"lines":["줄 또는 문단", ...]}],"needs_check":["확인이 필요한 것"]}`,
        },
        {
          role: "user",
          content: `양식 "${basename(path)}"의 줄(번호: 내용):\n${blocks
            .map((block, index) => `${index}: ${fillable(block) ? "[채울 자리] " : ""}${block.text}`)
            .join("\n")}\n\n예전 기록:\n${sources
            .map((source) => `### ${source.name} (수정 ${source.modified})\n${source.text}`)
            .join("\n\n")}\n\n[채울 자리]로 표시된 번호를 모두 채워라.`,
        },
      ],
      { purpose: `양식 채우기: ${basename(path)}`.slice(0, 60), model: MODEL, maxTokens: 1600 },
    );

    let fills: { index: number; lines: string[] }[] = [];
    let needsCheck: string[] = [];
    try {
      const json = JSON.parse((message.content ?? "").replace(/^```(?:json)?|```$/gm, "").trim());
      fills = json.fills ?? [];
      needsCheck = json.needs_check ?? [];
    } catch {
      return { error: "모델이 양식 내용을 제대로 돌려주지 않았습니다. 다시 시도해 주세요." };
    }

    const byIndex = new Map(fills.map((fill) => [Number(fill.index), fill.lines.map(String).filter(Boolean)]));
    const written: HwpxBlock[] = [];
    let filled = 0;
    blocks.forEach((block, index) => {
      const lines = byIndex.get(index);
      if (block.kind === "title") written.push({ kind: "title", text: block.text.replace(/\s*\(양식\)\s*$/, "") });
      else if (lines?.length && fillable(block)) {
        filled++;
        for (const line of lines) written.push({ kind: block.kind === "item" ? "item" : "text", text: line });
      } else written.push(block);
    });

    // 색인 폴더 안에 새 한글 파일로 저장한다. 저장하면 곧바로 다시 색인된다.
    const name = `${basename(path, ".hwpx").replace(/_?양식$/, "")}_작성본.hwpx`;
    const folder = dirname(path).startsWith(config.corpusDir) ? dirname(path) : join(config.corpusDir, "문서");
    const out = join(folder, name);
    await timed("driver", "한글 파일 쓰기", name, () => writeHwpx(path, out, written), () => `${filled}개 항목 작성`);
    const cmd = process.env.VOICE_OS_OPEN_BG ? ["open", "-g", out] : ["open", out];
    await timed("driver", "open", name, async () => void (await Bun.spawn(cmd).exited), () => "열림");
    ctx.currentFile = out;
    ctx.emit({ type: "opened", path: out, name });
    return {
      ok: true,
      saved: name,
      filled,
      sources: sources.map((source) => source.name),
      needs_check: needsCheck.slice(0, 4),
    };
  },
};
