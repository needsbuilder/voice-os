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

// 말로 부르는 이름 -> 맥의 앱 이름
const APP_ALIASES: Record<string, string> = {
  파인더: "Finder",
  메모: "Notes",
  노트: "Notes",
  캘린더: "Calendar",
  달력: "Calendar",
  계산기: "Calculator",
  미리보기: "Preview",
  사파리: "Safari",
  크롬: "Google Chrome",
  메일: "Mail",
  터미널: "Terminal",
  설정: "System Settings",
  "시스템 설정": "System Settings",
  음악: "Music",
  지도: "Maps",
  미리알림: "Reminders",
  텍스트편집기: "TextEdit",
};

export const openApp: ToolSpec = {
  name: "open_app",
  description: "맥의 앱을 실행한다. 예: 계산기, 캘린더, 메모, 사파리.",
  parameters: {
    type: "object",
    properties: { name: { type: "string", description: "앱 이름. 한국어나 영어." } },
    required: ["name"],
  },
  async run(args) {
    const spoken = String(args.name ?? "").trim();
    const app = APP_ALIASES[spoken.replace(/\s*앱$/, "")] ?? spoken;
    await timed("driver", "open -a", app, () => run(process.env.VOICE_OS_OPEN_BG ? ["open", "-g", "-a", app] : ["open", "-a", app]), () => "실행됨");
    return { ok: true, launched: app };
  },
};

export const macControl: ToolSpec = {
  name: "mac_control",
  description: "맥의 시스템 설정을 바꾼다. 소리 크기, 음소거, 다크 모드, 화면 잠그지 않는 간단한 조작만.",
  parameters: {
    type: "object",
    properties: {
      action: {
        type: "string",
        description: "할 일",
        enum: ["volume_up", "volume_down", "mute", "unmute", "dark_mode_on", "dark_mode_off"],
      },
    },
    required: ["action"],
  },
  async run(args) {
    const action = String(args.action);
    const scripts: Record<string, string> = {
      volume_up: "set volume output volume ((output volume of (get volume settings)) + 15)",
      volume_down: "set volume output volume ((output volume of (get volume settings)) - 15)",
      mute: "set volume with output muted",
      unmute: "set volume without output muted",
      dark_mode_on: 'tell application "System Events" to tell appearance preferences to set dark mode to true',
      dark_mode_off: 'tell application "System Events" to tell appearance preferences to set dark mode to false',
    };
    const script = scripts[action];
    if (!script) return { error: `모르는 조작: ${action}` };
    await timed("driver", "osascript", action, () => osa(script), () => "완료");
    return { ok: true, done: action };
  },
};
