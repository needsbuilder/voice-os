// 호출 기록: AutoRAG, Qwen, 맥 조작이 일어날 때마다 화면으로 흘려보낸다.
import { journal } from "./journal";

export type CallKind = "qwen" | "autorag" | "driver";

export interface CallEntry {
  id: number;
  at: number;
  kind: CallKind;
  // qwen이면 모델 이름, autorag면 명령, driver면 도구 이름
  label: string;
  detail: string;
  ms?: number;
  ok: boolean;
  result?: string;
  // 터미널 줄처럼 보여 줄 세부 결과(예: 검색 결과의 점수, 출처, 파일 이름)
  rows?: string[][];
  // 화면에 명령줄 그대로 보여 줄 때
  command?: string;
  tokens?: number;
}

type Listener = (entry: CallEntry) => void;

const listeners = new Set<Listener>();
const history: CallEntry[] = [];
let seq = 0;

export function onCall(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function recentCalls(): CallEntry[] {
  return history.slice(-200);
}

export function recordCall(entry: Omit<CallEntry, "id" | "at">): CallEntry {
  const full: CallEntry = { ...entry, id: ++seq, at: Date.now() };
  history.push(full);
  journal({ t: "call", kind: full.kind, label: full.label, detail: full.detail, command: full.command, ms: full.ms, ok: full.ok, result: full.result });
  if (history.length > 500) history.shift();
  for (const listener of listeners) listener(full);
  return full;
}

export async function timed<T>(
  kind: CallKind,
  label: string,
  detail: string,
  run: () => Promise<T>,
  describe?: (value: T) => string,
): Promise<T> {
  const started = performance.now();
  try {
    const value = await run();
    recordCall({
      kind,
      label,
      detail,
      ms: Math.round(performance.now() - started),
      ok: true,
      result: describe?.(value),
    });
    return value;
  } catch (error) {
    recordCall({
      kind,
      label,
      detail,
      ms: Math.round(performance.now() - started),
      ok: false,
      result: error instanceof Error ? error.message : String(error),
    });
    throw error;
  }
}
