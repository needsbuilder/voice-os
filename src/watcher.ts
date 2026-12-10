// 증분 인덱싱: 폴더에 파일이 들어오거나 바뀌면 AutoRAG 색인을 다시 맞춘다.
import { readdirSync, statSync, watch } from "node:fs";
import { basename, join } from "node:path";
import { config } from "./config";
import { recordCall } from "./calllog";
import { refreshIndex, scanDuplicates } from "./autorag";

type Notify = (event: Record<string, unknown>) => void;

// 파일마다 크기와 수정 시각을 기억해 두고, 실제로 바뀐 것만 색인하게 한다.
// (파일을 열기만 해도 감시 이벤트가 오기 때문)
function snapshot(): Map<string, string> {
  const seen = new Map<string, string>();
  for (const entry of readdirSync(config.corpusDir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile() || entry.name.startsWith(".")) continue;
    const path = join(entry.parentPath, entry.name);
    try {
      const stat = statSync(path);
      seen.set(path, `${stat.size}:${stat.mtimeMs}`);
    } catch {}
  }
  return seen;
}

export function startWatcher(notify: Notify): void {
  let known = snapshot();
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
    const now = snapshot();
    const differs = [...now].filter(([path, sig]) => known.get(path) !== sig).map(([path]) => basename(path));
    const removed = [...known.keys()].filter((path) => !now.has(path)).map((path) => basename(path));
    known = now;
    if (!differs.length && !removed.length) return;
    for (const file of differs) {
      if (!changed.has(file)) recordCall({ kind: "autorag", label: "파일 변화 감지", detail: file, ok: true });
      changed.add(file);
    }
    for (const file of removed) {
      if (!changed.has(file)) recordCall({ kind: "autorag", label: "파일 변화 감지", detail: `${file} (삭제됨)`, ok: true });
      changed.add(file);
    }
    clearTimeout(timer);
    timer = setTimeout(flush, 700);
  });
}
