// 증분 인덱싱: 폴더에 파일이 들어오거나 바뀌면 AutoRAG 색인을 다시 맞춘다.
import { watch } from "node:fs";
import { basename } from "node:path";
import { config } from "./config";
import { recordCall } from "./calllog";
import { refreshIndex, scanDuplicates } from "./autorag";

type Notify = (event: Record<string, unknown>) => void;

export function startWatcher(notify: Notify): void {
  const changed = new Set<string>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let running = false;
  let again = false;

  const flush = async () => {
    if (running) {
      again = true;
      return;
    }
    running = true;
    const files = [...changed];
    changed.clear();
    notify({ type: "indexing", files });
    try {
      const summary = await refreshIndex();
      await scanDuplicates().catch(() => []);
      notify({ type: "indexed", files, summary });
    } catch (error) {
      notify({ type: "indexed", files, summary: "색인 실패" });
    }
    running = false;
    if (again || changed.size) {
      again = false;
      timer = setTimeout(flush, 300);
    }
  };

  watch(config.corpusDir, { recursive: true }, (_event, filename) => {
    if (!filename) return;
    const name = basename(String(filename));
    if (name.startsWith(".") || name.endsWith("~")) return;
    if (!changed.has(name)) {
      recordCall({ kind: "autorag", label: "파일 변화 감지", detail: name, ok: true });
    }
    changed.add(name);
    clearTimeout(timer);
    timer = setTimeout(flush, 700);
  });
}
