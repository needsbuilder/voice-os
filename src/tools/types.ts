import type { FileHit } from "../autorag";

// 한 대화 세션이 도구 사이에 공유하는 기억
export interface ToolContext {
  lastHits: FileHit[];
  // 마지막으로 열었거나 가리킨 파일. "이거", "그 파일"을 풀 때 쓴다.
  currentFile?: string;
  // 사용자가 말할 때마다 1씩 오른다. "되물은 뒤 사용자가 답했는가"를 가리는 데 쓴다.
  turn: number;
  // 버전이 여럿인 문서를 되물은 차례 (문서 묶음 이름 -> turn)
  offered: Map<string, number>;
  // 화면(UI)으로 보내는 이벤트
  emit: (event: Record<string, unknown>) => void;
}

export interface ToolSpec {
  name: string;
  description: string;
  parameters: {
    type: "object";
    properties: Record<string, any>;
    required?: string[];
  };
  run: (args: Record<string, any>, ctx: ToolContext) => Promise<unknown>;
}
