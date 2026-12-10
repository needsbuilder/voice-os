import { readdirSync, statSync } from "node:fs";
import { basename, dirname, extname, join } from "node:path";
import { identicalCopies, retrieve, type FileHit } from "../autorag";
import type { ToolSpec } from "./types";

// 견적서_한빛커머스_최종_v3(수정) (1).pdf -> 견적서_한빛커머스
export function familyKey(name: string): string {
  return basename(name, extname(name))
    .replace(/\s*\(\d+\)\s*$/g, "")
    .replace(/\(수정\)|\(최종\)/g, "")
    .replace(/[_\-\s]*(초안|최종본|최종|수정본|사본|표준안|final|draft|copy)/gi, "")
    .replace(/[_\-\s]*v\d+(\.\d+)?/gi, "")
    .replace(/[_\-\s]+$/g, "")
    .trim();
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function formatDate(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export interface Version {
  name: string;
  path: string;
  modified: string;
  identical_copies?: string[];
}

// 찾은 파일과 같은 폴더에 있는 같은 문서의 다른 버전을 모은다.
// dupey가 내용이 완전히 같다고 본 파일은 한 버전으로 접고 사본으로만 알려 준다.
export function versionsOf(filePath: string): Version[] {
  const dir = dirname(filePath);
  const key = familyKey(basename(filePath));
  const ext = extname(filePath);
  try {
    const files = readdirSync(dir)
      .filter((name) => extname(name) === ext && familyKey(name) === key)
      .map((name) => {
        const path = join(dir, name);
        return { name, path, mtime: statSync(path).mtimeMs };
      })
      .sort((a, b) => a.name.length - b.name.length);
    const folded = new Set<string>();
    const versions: (Version & { mtime: number })[] = [];
    for (const file of files) {
      if (folded.has(file.path)) continue;
      const copies = identicalCopies(file.path).filter((copy) => files.some((f) => f.path === copy));
      for (const copy of copies) folded.add(copy);
      versions.push({
        name: file.name,
        path: file.path,
        mtime: file.mtime,
        modified: formatDate(file.mtime),
        identical_copies: copies.length ? copies.map((copy) => basename(copy)) : undefined,
      });
    }
    return versions.sort((a, b) => b.mtime - a.mtime).map(({ mtime, ...version }) => version);
  } catch {
    return [];
  }
}

const COUNT = ["", "한", "두", "세", "네", "다섯", "여섯", "일곱", "여덟", "아홉"];

// 버전이 여럿일 때 되물을 문장. 모델이 말을 지어내지 않고 이 문장을 그대로 말하게 한다.
export function askSentence(versions: Version[]): string {
  const newest = versions[0]!;
  const [, month, day] = newest.modified.match(/^\d+-(\d+)-(\d+)/) ?? [];
  const count = COUNT[versions.length] ?? String(versions.length);
  const kind = /수정/.test(newest.name) ? "수정본" : "버전";
  return `버전이 ${count} 개 있는데, 가장 최근인 ${Number(month)}월 ${Number(day)}일 ${kind}으로 열까요?`;
}

export const findFiles: ToolSpec = {
  name: "find_files",
  description:
    "사용자 PC의 파일, 카카오톡 대화, 메일을 AutoRAG로 찾는다. 파일 이름이 아니라 내용과 맥락으로 찾는다. 파일, 문서, 대화, 메일, 금액, 조건을 묻는 모든 질문에서 먼저 호출한다.",
  parameters: {
    type: "object",
    properties: {
      query: {
        type: "string",
        description: "찾을 내용을 한국어 자연어로. 사용자가 말한 맥락(누가, 언제, 무엇을)을 그대로 담는다.",
      },
    },
    required: ["query"],
  },
  async run(args, ctx) {
    const query = String(args.query ?? "").trim();
    if (!query) return { error: "query가 비어 있습니다" };
    const hits = await retrieve(query, 8);
    ctx.lastHits = hits;

    const top = hits.slice(0, 5).map((hit, index) => ({
      number: index + 1,
      name: hit.name,
      origin: hit.origin,
      modified: hit.modified,
      path: hit.path,
      snippet: hit.snippet,
    }));

    // 가장 위에 뜬 문서 파일에 버전이 여럿이면 되물어야 한다
    const firstDoc = hits.slice(0, 2).find((hit) => /\.(pdf|hwpx?|docx?|xlsx?|pptx?)$/i.test(hit.name));
    const versions = firstDoc ? versionsOf(firstDoc.path) : [];
    const hasVersions = versions.length > 1;
    if (hasVersions) ctx.offered.set(familyKey(firstDoc!.name), ctx.turn);

    ctx.emit({ type: "results", query, hits: top, versions: hasVersions ? versions : [] });

    return {
      results: top,
      versions: hasVersions
        ? {
            note: `'${familyKey(firstDoc!.name)}' 문서의 버전이 ${versions.length}개 있다. 사용자가 이 문서를 열어 달라고 했고 버전을 특정하지 않았다면, 다른 말 없이 ask의 문장을 그대로 말해 되물어라. identical_copies는 내용이 완전히 같은 사본이라 버전으로 세지 않는다.`,
            ask: askSentence(versions),
            files: versions,
          }
        : undefined,
    };
  },
};
