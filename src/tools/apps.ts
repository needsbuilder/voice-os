import { listApps, resolveApp } from "../apps";
import { timed } from "../calllog";
import type { ToolSpec } from "./types";

async function run(cmd: string[]): Promise<string> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  if (code !== 0) throw new Error(err.trim().slice(0, 200) || `${cmd[0]} exit ${code}`);
  return out.trim();
}

const osa = (script: string) => run(["osascript", "-e", script]);

export const manageApp: ToolSpec = {
  name: "manage_app",
  description:
    "이 맥에 깔린 어떤 앱이든 열고, 닫고, 숨기고, 앞으로 가져온다. 앱 이름은 사용자가 말한 그대로 넣으면 된다(한국어, 줄임말 가능). 앱 안에서 무언가를 조작해야 하면 use_mac을 쓴다.",
  parameters: {
    type: "object",
    properties: {
      name: { type: "string", description: "앱 이름. 사용자가 부른 그대로. 예: 계산기, 카톡, 크롬, Slack" },
      action: {
        type: "string",
        description: "open: 실행하거나 앞으로 가져오기, quit: 종료, hide: 숨기기",
        enum: ["open", "quit", "hide"],
      },
    },
    required: ["name", "action"],
  },
  async run(args) {
    const spoken = String(args.name ?? "").trim();
    const action = String(args.action ?? "open");
    const apps = await listApps();
    // 닫거나 숨길 때는 켜져 있는 앱 가운데서 먼저 찾는다
    const running = apps.filter((app) => app.running);
    const app =
      (action === "open" ? undefined : await resolveApp(spoken, running)) ?? (await resolveApp(spoken, apps));
    if (!app) return { error: `'${spoken}'에 맞는 앱을 찾지 못했습니다.` };
    const background = !!process.env.VOICE_OS_OPEN_BG;

    if (action === "open") {
      const cmd = ["open", ...(background ? ["-g"] : []), "-b", app.bundle_id];
      await timed("driver", "open -b", `${app.name} (${app.bundle_id})`, () => run(cmd), () => "실행됨");
      return { ok: true, launched: app.name };
    }
    if (!app.running) return { ok: true, note: `${app.name}은 이미 꺼져 있습니다.` };
    if (action === "quit") {
      await timed(
        "driver",
        "osascript quit",
        app.name,
        async () => {
          try {
            await osa(`tell application id "${app.bundle_id}" to quit`);
          } catch (error) {
            // 앱이 종료 요청을 거절하거나 응답이 없으면 프로세스에 직접 끝내라고 알린다
            if (!app.pid) throw error;
            await run(["kill", String(app.pid)]);
          }
        },
        () => "종료됨",
      );
      return { ok: true, quit: app.name };
    }
    if (action === "hide") {
      await timed(
        "driver",
        "osascript hide",
        app.name,
        () => osa(`tell application "System Events" to set visible of (first process whose bundle identifier is "${app.bundle_id}") to false`),
        () => "숨김",
      );
      return { ok: true, hidden: app.name };
    }
    return { error: `모르는 동작: ${action}` };
  },
};

export const runningApps: ToolSpec = {
  name: "running_apps",
  description: "지금 켜져 있는 앱 목록을 알려 준다. '지금 뭐 켜져 있어?', '안 쓰는 앱 꺼 줘' 같은 말에 먼저 호출한다.",
  parameters: { type: "object", properties: {} },
  async run() {
    const apps = (await listApps()).filter((app) => app.running && (app as any).kind !== "background");
    return { running: apps.map((app) => app.name) };
  },
};
