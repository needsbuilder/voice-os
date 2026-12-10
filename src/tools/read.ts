import { existsSync, readFileSync } from "node:fs";
import { basename } from "node:path";
import { parsedText } from "../autorag";
import { chat } from "../qwen";
import { resolveFile } from "./open";
import type { ToolSpec } from "./types";

export const readFile: ToolSpec = {
  name: "read_file",
  description:
    "파일 내용을 읽고 질문에 답하거나 요약한다. PDF, 한글(HWPX), 엑셀, 메일, 카톡 모두 가능. 사용자가 읽어 달라, 요약해 달라, 총액이나 조건 같은 특정 내용을 알려 달라고 하면 호출한다.",
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "파일 경로(find_files 결과의 path). 비우면 방금 다룬 파일." },
      question: {
        type: "string",
        description: "파일에서 알고 싶은 것. 예: '총액', '대금 지급 조건', '세 문장 요약'",
      },
    },
    required: ["question"],
  },
  async run(args, ctx) {
    const path = resolveFile(args.path, ctx);
    if (!path || !existsSync(path)) return { error: "파일을 찾지 못했습니다. find_files를 먼저 호출하세요." };
    // 본문은 AutoRAG가 파싱해 둔 Markdown을 쓴다
    let text = parsedText(path);
    if (!text && /\.(txt|md|eml|csv|json)$/i.test(path)) text = readFileSync(path, "utf8");
    if (!text) return { error: "아직 색인되지 않은 파일입니다." };

    const question = String(args.question ?? "세 문장으로 요약").trim();
    const { message } = await chat(
      [
        {
          role: "system",
          content:
            "너는 문서를 읽어 주는 비서다. 주어진 문서만 근거로, 소리 내어 읽기 좋은 한국어 존댓말 한두 문장으로 답한다. 숫자는 한글로 풀지 말고 아라비아 숫자로 쓰고, 금액은 '1,650만 원'처럼 만 원 단위로 줄인다. 총액이나 금액을 물으면 부가세 별도 금액과 부가세 포함 금액을 구분해 둘 다 말한다. 문서에 없으면 없다고 답한다. 표나 기호는 쓰지 않는다.",
        },
        { role: "user", content: `문서 이름: ${basename(path)}\n\n${text.slice(0, 9000)}\n\n질문: ${question}` },
      ],
      { purpose: `파일 읽기: ${question}`.slice(0, 60), maxTokens: 300 },
    );
    ctx.currentFile = path;
    ctx.emit({ type: "read", name: basename(path), question, answer: message.content ?? "" });
    return { file: basename(path), answer: message.content ?? "" };
  },
};
