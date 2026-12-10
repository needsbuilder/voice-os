// 한글(HWPX) 문서 쓰기. HWPX는 XML을 묶은 zip이라, 본문(Contents/section0.xml)의 문단을 새로 써서 저장한다.
// 글자 모양과 쪽 설정은 바탕이 되는 문서의 것을 그대로 물려받는다.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

export interface HwpxBlock {
  // title: 문서 제목, heading: 항목 제목, text: 본문, item: 목록 한 줄
  kind: "title" | "heading" | "text" | "item";
  text: string;
}

// 바탕 문서(kordoc 양식)의 문단·글자 모양 번호
const STYLE: Record<HwpxBlock["kind"], { para: number; char: number }> = {
  title: { para: 1, char: 5 },
  heading: { para: 2, char: 6 },
  text: { para: 0, char: 0 },
  item: { para: 7, char: 0 },
};

const escape = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const unescape = (text: string) =>
  text.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");

async function run(cmd: string[], cwd?: string): Promise<void> {
  const proc = Bun.spawn(cmd, { cwd, stdout: "ignore", stderr: "pipe" });
  const [err, code] = await Promise.all([new Response(proc.stderr).text(), proc.exited]);
  if (code !== 0) throw new Error(`${cmd[0]} 실패: ${err.trim().slice(0, 200)}`);
}

// 문서의 문단을 순서대로 읽는다
export async function readHwpx(path: string): Promise<HwpxBlock[]> {
  const dir = mkdtempSync(join(tmpdir(), "voiceos-hwpx-"));
  try {
    await run(["unzip", "-q", "-o", resolve(path), "-d", dir]);
    const xml = readFileSync(join(dir, "Contents", "section0.xml"), "utf8");
    const blocks: HwpxBlock[] = [];
    for (const paragraph of xml.match(/<hp:p [\s\S]*?<\/hp:p>/g) ?? []) {
      const para = Number(paragraph.match(/paraPrIDRef="(\d+)"/)?.[1] ?? 0);
      const text = unescape([...paragraph.matchAll(/<hp:t>([\s\S]*?)<\/hp:t>/g)].map((m) => m[1]).join(""));
      const kind = para === 1 ? "title" : para === 2 ? "heading" : para === 7 ? "item" : "text";
      blocks.push({ kind, text });
    }
    return blocks;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

// 바탕 문서의 모양을 물려받아 새 내용으로 저장한다
export async function writeHwpx(basePath: string, outPath: string, blocks: HwpxBlock[]): Promise<void> {
  const dir = mkdtempSync(join(tmpdir(), "voiceos-hwpx-"));
  try {
    await run(["unzip", "-q", "-o", resolve(basePath), "-d", dir]);
    const sectionPath = join(dir, "Contents", "section0.xml");
    const xml = readFileSync(sectionPath, "utf8");
    // 첫 문단에는 쪽 설정이 들어 있다. 제목 글자만 바꾸고 나머지는 그대로 둔다.
    const first = xml.match(/<hp:p [\s\S]*?<\/hp:p>/)?.[0];
    const head = xml.slice(0, xml.indexOf("<hp:p "));
    if (!first) throw new Error("바탕 문서의 본문을 읽지 못했습니다");
    const title = blocks.find((block) => block.kind === "title")?.text ?? "";
    const firstParagraph = first.replace(/<hp:t>[\s\S]*?<\/hp:t>/, `<hp:t>${escape(title)}</hp:t>`);
    const body = blocks
      .filter((block) => block.kind !== "title")
      .map((block) => {
        const style = STYLE[block.kind];
        return `  <hp:p paraPrIDRef="${style.para}" styleIDRef="0"><hp:run charPrIDRef="${style.char}"><hp:t>${escape(block.text)}</hp:t></hp:run></hp:p>`;
      })
      .join("\n");
    writeFileSync(sectionPath, `${head}${firstParagraph}\n${body}\n</hs:sec>\n`);
    writeFileSync(join(dir, "Preview", "PrvText.txt"), blocks.map((block) => block.text).join("\n").slice(0, 1000));

    // mimetype이 맨 앞에, 압축 없이 들어가야 한다
    const out = resolve(outPath);
    rmSync(out, { force: true });
    await run(["zip", "-X", "-0", "-q", out, "mimetype"], dir);
    await run(["zip", "-X", "-0", "-q", "-r", out, "version.xml", "META-INF", "Contents", "Preview"], dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
