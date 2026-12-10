// 파일 시스템 계층: 찾기는 전부 AutoRAG를 거친다.
import { existsSync, readFileSync, statSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { ROOT } from "./config";
import { config } from "./config";
import { recordCall, timed } from "./calllog";

interface RawHit {
  number: number;
  source: string;
  method: string;
  score: number;
  content: string;
  metadata?: { sourceMtimeMs?: number; lineNumber?: number };
}

export interface FileHit {
  path: string;
  name: string;
  // 출처: demo-data 아래 첫 폴더 이름(문서, 카톡, 메일, 영수증)
  origin: string;
  score: number;
  modified: string;
  snippet: string;
}

async function runAutorag(args: string[]): Promise<string> {
  const proc = Bun.spawn(["autorag", ...args, "--config", config.autoragConfig], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0 && !out.trim()) throw new Error(err.trim().slice(0, 300) || `autorag exit ${code}`);
  return out;
}

function originOf(path: string): string {
  const rel = relative(config.corpusDir, path);
  return rel.includes("/") ? rel.split("/")[0]! : "문서";
}

function formatDate(ms: number): string {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function cleanSnippet(content: string): string {
  // 첫 줄은 AutoRAG 내부 경로라 떼어 낸다
  const body = content.split("\n").slice(1).join(" ").replace(/\s+/g, " ").trim();
  return body.slice(0, 260);
}

export async function retrieve(query: string, topK = 8): Promise<FileHit[]> {
  const started = performance.now();
  const command = `autorag lite retrieve "${query}" --top-k ${topK} --json`;
  let out: string;
  try {
    out = await runAutorag(["lite", "retrieve", query, "--top-k", String(topK), "--json"]);
  } catch (error) {
    recordCall({
      kind: "autorag",
      label: "autorag lite retrieve",
      detail: `"${query}" --top-k ${topK}`,
      command,
      ms: Math.round(performance.now() - started),
      ok: false,
      result: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
  const parsed = JSON.parse(out) as { results?: RawHit[] };
  const byPath = new Map<string, FileHit>();
  for (const hit of parsed.results ?? []) {
    if (byPath.has(hit.source)) continue;
    let mtime = hit.metadata?.sourceMtimeMs;
    try {
      mtime = statSync(hit.source).mtimeMs;
    } catch {
      // 색인 뒤 지워진 파일은 색인 시각을 쓴다
    }
    byPath.set(hit.source, {
      path: hit.source,
      name: basename(hit.source),
      origin: originOf(hit.source),
      score: Math.round(hit.score * 100) / 100,
      modified: mtime ? formatDate(mtime) : "",
      snippet: cleanSnippet(hit.content),
    });
  }
  const hits = [...byPath.values()];
  recordCall({
    kind: "autorag",
    label: "autorag lite retrieve",
    detail: `"${query}" --top-k ${topK}`,
    command,
    ms: Math.round(performance.now() - started),
    ok: true,
    result: `${hits.length}개 파일`,
    rows: hits.slice(0, 6).map((hit) => [hit.score.toFixed(2), hit.origin, hit.name]),
  });
  return hits;
}

export async function refreshIndex(): Promise<string> {
  return timed(
    "autorag",
    "autorag lite refresh",
    "증분 인덱싱 (바뀐 파일만 다시 색인)",
    async () => {
      const out = await runAutorag(["lite", "refresh"]);
      const counts = out.match(/counts:.*$/m)?.[0] ?? out.trim().split("\n")[0] ?? "";
      return counts.trim();
    },
    (text) => text,
  );
}

// 내용이 완전히 같은 파일 묶음(dupey). 버전을 되물을 때 "사본"을 가려내는 데 쓴다.
let exactGroups: string[][] = [];

export async function scanDuplicates(): Promise<string[][]> {
  const out = await timed(
    "autorag",
    "autorag lite duplicates",
    "버전·사본 묶음 검사",
    () => runAutorag(["lite", "duplicates", "--json"]),
    (text) => {
      try {
        return `내용이 같은 묶음 ${(JSON.parse(text).exactGroups ?? []).length}개`;
      } catch {
        return "";
      }
    },
  );
  try {
    exactGroups = ((JSON.parse(out).exactGroups ?? []) as { files: string[] }[]).map((group) => group.files);
  } catch {
    exactGroups = [];
  }
  return exactGroups;
}

export function identicalCopies(path: string): string[] {
  return exactGroups.find((group) => group.includes(path))?.filter((file) => file !== path) ?? [];
}

// AutoRAG가 파싱해 둔 본문 파일의 위치(PDF, HWPX, XLSX, EML 모두 Markdown으로 바뀌어 있다)
export function parsedPath(path: string): string | undefined {
  const base = join(config.autoragWorkspace, ".autorag", "minsync", "files");
  for (const candidate of [path, ...identicalCopies(path)]) {
    const parsed = join(base, relative(ROOT, candidate) + ".md");
    if (existsSync(parsed)) return parsed;
  }
  return undefined;
}

export function parsedText(path: string): string | undefined {
  const parsed = parsedPath(path);
  return parsed ? readFileSync(parsed, "utf8") : undefined;
}
