// 드라이버 계층: 커널(Qwen)이 고를 수 있는 도구 목록
import { recordCall } from "../calllog";
import { manageApp, runningApps } from "./apps";
import { codeAgent } from "./code";
import { useMac } from "./computer";
import { findFiles } from "./find";
import { moveFile } from "./move";
import { writeNote } from "./note";
import { fillForm } from "./form";
import { macControl } from "./mac";
import { draftMail } from "./mail";
import { openFile, revealInFinder } from "./open";
import { readFile } from "./read";
import type { ToolContext, ToolSpec } from "./types";

export const tools: ToolSpec[] = [findFiles, openFile, revealInFinder, readFile, draftMail, fillForm, manageApp, runningApps, macControl, useMac, codeAgent, writeNote, moveFile];

export function toolDefinitions() {
  return tools.map((tool) => ({
    type: "function",
    function: { name: tool.name, description: tool.description, parameters: tool.parameters },
  }));
}

export async function runTool(name: string, rawArgs: string, ctx: ToolContext): Promise<string> {
  const tool = tools.find((t) => t.name === name);
  if (!tool) return JSON.stringify({ error: `없는 도구: ${name}` });
  let args: Record<string, any> = {};
  try {
    args = rawArgs ? JSON.parse(rawArgs) : {};
  } catch {
    return JSON.stringify({ error: "인자를 해석하지 못했습니다" });
  }
  try {
    return JSON.stringify(await tool.run(args, ctx));
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    recordCall({ kind: "driver", label: name, detail: "실패", ok: false, result: message });
    return JSON.stringify({ error: message });
  }
}

export function newToolContext(emit: ToolContext["emit"]): ToolContext {
  return { lastHits: [], turn: 0, offered: new Map(), emit };
}
