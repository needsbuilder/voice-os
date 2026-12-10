import { mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { recordCall } from "../calllog";
import { resolveApp } from "../apps";
import { chat } from "../qwen";
import type { ToolContext, ToolSpec } from "./types";

// 화면을 읽고 다음 행동을 정하는 일은 판단이 중요해 플래그십 모델에 맡긴다
const MODEL = process.env.QWEN_AGENT_MODEL ?? "qwen4-max";
const MAX_STEPS = 10;
const MAX_ACTIONS_PER_STEP = 14;
const TREE_LIMIT = 6000;
const MARKS = "①②③④⑤⑥⑦⑧⑨";
const APP_LABELS: Record<string, string> = {
  calculator: "계산기",
  textedit: "텍스트 편집기",
  notes: "메모",
  reminders: "미리 알림",
  calendar: "캘린더",
  finder: "Finder",
};

interface Task {
  app: string;
  goal: string;
}

interface Action {
  action: "click" | "type" | "press_key" | "menu" | "done";
  path?: string[];
  element_token?: string | number;
  label?: string;
  text?: string;
  key?: string;
  modifiers?: string[];
  result?: string;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function spawn(cmd: string[]): Promise<{ code: number; out: string; err: string }> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, out: out.trim(), err: err.trim() };
}

// cua-driver 도구 한 번 호출. 호출 기록에 남긴다.
async function cua(tool: string, args: Record<string, unknown>, badge: string, what: string): Promise<any> {
  const started = performance.now();
  const log = (ok: boolean, result?: string) =>
    recordCall({
      kind: "driver",
      label: `cua-driver ${tool}`,
      detail: `${badge} ${what}`.trim(),
      ms: Math.round(performance.now() - started),
      ok,
      result,
    });
  const { code, out, err } = await spawn(["cua-driver", "call", tool, JSON.stringify(args)]);
  let json: any;
  try {
    json = JSON.parse(out);
  } catch {
    json = undefined;
  }
  if (code !== 0) {
    const reason = String(json?.refusal?.message ?? json?.hint ?? json?.code ?? (err || out) ?? `exit ${code}`).slice(0, 200);
    log(false, reason);
    throw new Error(reason);
  }
  log(true, typeof json?.summary === "string" ? json.summary.slice(0, 80) : undefined);
  return json ?? {};
}

// 공유 데몬이 꺼져 있으면 켠다. 끄지는 않는다.
let daemonReady: Promise<void> | undefined;
function ensureDaemon(): Promise<void> {
  daemonReady ??= (async () => {
    const running = async () => /daemon is running/i.test((await spawn(["cua-driver", "status"])).out);
    if (await running()) return;
    await spawn(["open", "-g", "/Applications/CuaDriver.app", "--args", "serve"]);
    for (let i = 0; i < 20; i++) {
      await sleep(400);
      if (await running()) return;
    }
    throw new Error("cua-driver 데몬을 켜지 못했습니다.");
  })().catch((error) => {
    daemonReady = undefined;
    throw error;
  });
  return daemonReady;
}

function pickWindow(windows: any[]): any | undefined {
  const usable = (windows ?? []).filter((w) => w.layer === 0 && w.is_on_screen);
  usable.sort((a, b) => (a.z_index ?? 99) - (b.z_index ?? 99));
  return usable[0];
}

// 모델에 줄 트리: 메뉴 막대 항목은 빼고 길이를 자른다
function trimTree(markdown: string): string {
  const lines = markdown.split("\n").filter((line) => !line.includes("AXMenuBarItem"));
  const text = lines.join("\n");
  return text.length > TREE_LIMIT ? `${text.slice(0, TREE_LIMIT)}\n(이하 생략)` : text;
}

function parseActions(content: string): Action[] {
  const start = content.indexOf("{");
  const end = content.lastIndexOf("}");
  if (start < 0 || end <= start) throw new Error("모델이 JSON을 주지 않았습니다.");
  const json = JSON.parse(content.slice(start, end + 1));
  const list: Action[] = Array.isArray(json.actions) ? json.actions : [json];
  return list.filter((a) => a && typeof a.action === "string").slice(0, MAX_ACTIONS_PER_STEP);
}

const SYSTEM = `너는 맥 앱 하나를 조작하는 에이전트다. 앱 창의 접근성 트리를 보고 목표를 이루기 위한 다음 행동을 JSON 하나로만 답한다. 설명, 코드 블록 없이 JSON만 쓴다.
형식: {"actions":[행동, ...]}
행동 종류:
- {"action":"click","label":"곱하기","element_token":"<스냅샷>:<행 번호>"} : 트리의 [N] 행을 누른다. label은 그 행의 괄호나 따옴표 안 이름을 그대로 쓴다(예: 숫자 6 버튼은 "6"). 토큰은 "스냅샷 ID:N"이다.
- {"action":"type","text":"...","element_token":"..."} : 글자를 넣는다. element_token은 글자 칸의 토큰(없으면 포커스된 칸).
- {"action":"press_key","key":"return","modifiers":["cmd"]} : 키 하나를 누른다. modifiers는 생략 가능.
- {"action":"menu","path":["파일","새로운 문서"]} : 메뉴 막대의 항목을 고른다. path는 맨 위 메뉴부터 항목까지의 이름이고, 앱의 표시 언어(대개 한국어) 그대로 쓴다.
- {"action":"done","result":"..."} : 목표를 이뤘을 때. result는 결과를 한국어 한 문장으로(계산이면 화면에 보이는 답을 그대로).
규칙:
- 지금 트리로 확실히 알 수 있는 행동은 actions에 순서대로 한꺼번에 넣는다(예: 계산기 버튼 여러 개).
- done은 트리에서 결과를 눈으로 확인한 뒤에만 단독으로 보낸다. 행동과 done을 같이 보내지 않는다.
- 이미 한 일은 되풀이하지 않는다. 트리에 없는 행 번호를 지어내지 않는다.
- 계산기는 새 계산 전에 "모두 지우기"가 있으면 먼저 누른다.`;

async function runTask(task: Task, index: number, ctx: ToolContext, fresh: boolean) {
  // 말로 부른 이름(카톡, 계산기)을 이 맥에 깔린 실제 앱으로 푼다
  const spoken = String(task.app ?? "").trim();
  const resolved = spoken ? await resolveApp(spoken) : undefined;
  const app = resolved?.name ?? spoken;
  const goal = String(task.goal ?? "").trim();
  const badge = `${MARKS[index] ?? index + 1} ${APP_LABELS[app.toLowerCase()] ?? (/[가-힣]/.test(spoken) ? spoken : app)}`;
  // 세션 이름이 커서 아래 배지 글자로 뜬다
  const session = badge;
  const id = index + 1;
  let steps = 0;
  const report = (action: string, done = false) =>
    ctx.emit({ type: "cursor", id, label: badge, app, step: steps, action, done });
  const finish = (ok: boolean, result: string) => {
    report(result, true);
    return { app, goal, ok, result, steps };
  };
  if (!app || !goal) return finish(false, "app과 goal이 필요합니다.");

  let started = false;
  try {
    await ensureDaemon();
    await cua("start_session", { session }, badge, "세션 시작");
    started = true;
    await cua("set_agent_cursor_badge", { session, show_session_label: true }, badge, "커서 배지");
    await cua("set_agent_cursor_enabled", { session, enabled: true }, badge, "커서 표시");

    report(`${app} 실행`);
    const launchArgs: Record<string, unknown> = { name: app, session };
    if (fresh) launchArgs.creates_new_application_instance = true;
    let launched = await cua("launch_app", launchArgs, badge, `${app} 실행`);
    const pid: number = launched.pid;
    if (!pid) return finish(false, `${app} 앱을 실행하지 못했습니다.`);

    // 창이 뜰 때까지 기다린다
    const findWindow = async (tries: number) => {
      for (let i = 0; i < tries; i++) {
        const listed = await cua("list_windows", { pid, session }, badge, "창 찾기");
        const win = pickWindow(listed.windows);
        if (win) return win;
        await sleep(400);
      }
      return undefined;
    };
    let win = pickWindow(launched.windows) ?? (await findWindow(4));
    if (!win && app !== "TextEdit") {
      // 창 없이 떠 있는 앱은 앞으로 불러 창을 만든다
      await spawn(["open", "-a", app]);
      win = await findWindow(6);
    }
    if (!win) {
      // 백그라운드로 띄우면 창 없이 뜨는 문서 앱이 있다. 빈 임시 문서를 열어 창을 만든다.
      const dir = join(tmpdir(), "voice-os");
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `메모-${Date.now()}-${id}.txt`);
      writeFileSync(file, "");
      launched = await cua("launch_app", { name: app, urls: [file], session }, badge, "빈 문서 열기");
      win = pickWindow(launched.windows) ?? (await findWindow(6));
    }
    if (!win) return finish(false, `${app} 창을 찾지 못했습니다.`);

    const history: string[] = [];
    while (steps < MAX_STEPS) {
      steps++;
      const listed = await cua("list_windows", { pid, session }, badge, "창 찾기").catch(() => undefined);
      win = pickWindow(listed?.windows) ?? win;
      const target = { pid, window_id: win.window_id, session };
      // 목표 앱 창의 접근성 트리만 읽는다(스크린샷 없음)
      const state = await cua("get_window_state", { ...target, include_screenshot: false }, badge, "창 읽기");
      const snapshot: string = state.snapshot_id;
      const tree = trimTree(String(state.tree_markdown ?? ""));
      // 행 이름 -> 행 번호. 작은 모델이 번호를 잘못 고르는 것을 막는다.
      const rows = new Map<string, string[]>();
      const rowNames = new Map<string, string>();
      for (const m of tree.matchAll(/\[(\d+)\] (\w+)(?: "([^"]*)")?(?: = "[^"]*")?(?: \(([^)]*)\))?/g)) {
        const label = m[4] ?? m[3];
        rowNames.set(m[1]!, label ? `${m[2]} ${label}` : m[2]!);
        if (label) rows.set(label, [...(rows.get(label) ?? []), m[1]!]);
      }

      const { message } = await chat(
        [
          { role: "system", content: SYSTEM },
          {
            role: "user",
            content: `앱: ${app}\n목표: ${goal}\n\n지금까지 한 일:\n${history.length ? history.join("\n") : "(없음)"}\n\n창 "${state.window_title ?? ""}"의 접근성 트리(스냅샷 ID: ${snapshot}):\n${tree}\n\n남은 단계: ${MAX_STEPS - steps + 1}. 다음 행동을 JSON으로.`,
          },
        ],
        { purpose: `화면 조작: ${app} ${steps}단계`, model: MODEL, maxTokens: 700 },
      );

      let actions: Action[];
      try {
        actions = parseActions(message.content ?? "");
      } catch (error) {
        history.push(`${steps}단계: 답을 읽지 못함(JSON만 답할 것)`);
        report("모델 답을 읽지 못함");
        continue;
      }
      if (!actions.length) {
        history.push(`${steps}단계: 행동 없음`);
        continue;
      }

      for (const act of actions) {
        if (act.action === "done") return finish(true, String(act.result ?? "완료"));
        // 이름(label)이 한 행에만 맞으면 그 행을, 아니면 모델이 준 토큰의 행 번호를 쓴다
        const raw = act.element_token == null ? "" : String(act.element_token).trim();
        const byLabel = act.label == null ? [] : (rows.get(String(act.label).trim()) ?? []);
        const row = byLabel.length === 1 ? byLabel[0] : raw.match(/(\d+)\]?$/)?.[1];
        const token = row ? `${snapshot}:${row}` : undefined;
        const name = row ? (rowNames.get(row) ?? `[${row}]`) : "";
        try {
          if (act.action === "click") {
            if (!token) throw new Error("element_token이 없습니다.");
            report(`클릭 ${name}`);
            await cua("click", { ...target, element_token: token, post_action_wait: "none" }, badge, `클릭 ${name}`);
            history.push(`${steps}단계: 클릭 ${name}`);
          } else if (act.action === "type") {
            const text = String(act.text ?? "");
            report(`입력 "${text}"`);
            await cua("type_text", { ...target, text, ...(token ? { element_token: token } : {}) }, badge, `입력 "${text.slice(0, 40)}"`);
            history.push(`${steps}단계: 입력 "${text}"`);
          } else if (act.action === "press_key") {
            const key = String(act.key ?? "");
            const modifiers = Array.isArray(act.modifiers) ? act.modifiers.map(String) : [];
            const combo = [...modifiers, key].join("+");
            report(`키 ${combo}`);
            await cua("press_key", { ...target, key, ...(modifiers.length ? { modifiers } : {}) }, badge, `키 ${combo}`);
            history.push(`${steps}단계: 키 ${combo}`);
          } else if (act.action === "menu") {
            const path = Array.isArray(act.path) ? act.path.map(String) : [];
            report(`메뉴 ${path.join(" > ")}`);
            await cua("invoke_menu", { ...target, path }, badge, `메뉴 ${path.join(" > ")}`);
            history.push(`${steps}단계: 메뉴 ${path.join(" > ")}`);
          } else {
            history.push(`${steps}단계: 모르는 행동 ${String(act.action)}`);
          }
        } catch (error) {
          // 실패하면 남은 행동은 버리고 창을 다시 읽는다
          const reason = error instanceof Error ? error.message : String(error);
          history.push(`${steps}단계: ${act.action} 실패 - ${reason.slice(0, 120)}`);
          report(`실패: ${reason.slice(0, 60)}`);
          break;
        }
      }
    }
    return finish(false, `${MAX_STEPS}단계 안에 끝내지 못했습니다. 한 일: ${history.slice(-3).join(" / ")}`);
  } catch (error) {
    return finish(false, error instanceof Error ? error.message : String(error));
  } finally {
    // 세션만 끝낸다. 데몬은 공유라 끄지 않는다.
    if (started) await cua("end_session", { session }, badge, "세션 끝").catch(() => {});
  }
}

export const useMac: ToolSpec = {
  name: "use_mac",
  description:
    "맥의 앱을 직접 조작해 일을 처리한다(클릭, 입력). 전용 도구가 없는 일에 쓴다. 여러 일을 한꺼번에 주면 일마다 커서를 하나씩 띄워 동시에 처리한다. 예: 계산기로 계산, 텍스트 편집기에 메모 적기.",
  parameters: {
    type: "object",
    properties: {
      tasks: {
        type: "array",
        description: "동시에 처리할 일 목록",
        items: {
          type: "object",
          properties: {
            app: { type: "string", description: "앱 이름. 예: Calculator, TextEdit" },
            goal: { type: "string", description: "그 앱에서 할 일(한국어)" },
          },
          required: ["app", "goal"],
        },
      },
    },
    required: ["tasks"],
  },
  async run(args, ctx) {
    let tasks: Task[] = args.tasks;
    if (typeof tasks === "string") {
      try {
        tasks = JSON.parse(tasks);
      } catch {
        tasks = [];
      }
    }
    if (!Array.isArray(tasks) || !tasks.length) return { results: [] };
    tasks = tasks.slice(0, MARKS.length);
    // 같은 앱이 두 번 나오면 둘째부터는 새 인스턴스로 띄워 창이 겹치지 않게 한다
    const seen = new Set<string>();
    const results = await Promise.all(
      tasks.map((task, index) => {
        const key = String(task?.app ?? "").toLowerCase();
        const fresh = seen.has(key);
        seen.add(key);
        return runTask(task ?? ({} as Task), index, ctx, fresh);
      }),
    );
    return { results };
  },
};
