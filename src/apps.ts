// 이 맥에 깔린 앱 목록과, 말로 부른 이름을 실제 앱으로 푸는 일
import { chat } from "./qwen";

export interface MacApp {
  name: string;
  bundle_id: string;
  launch_path?: string;
  running: boolean;
  pid?: number;
}

async function run(cmd: string[]): Promise<string> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  const [out] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
  return out;
}

// cua-driver가 아는 설치된 앱과 실행 중인 앱 전부
export async function listApps(): Promise<MacApp[]> {
  try {
    const json = JSON.parse(await run(["cua-driver", "call", "list_apps", "{}"]));
    return (json.apps ?? []).filter((app: any) => app.name && app.bundle_id) as MacApp[];
  } catch {
    return [];
  }
}

// 한국어로 흔히 부르는 이름
const SPOKEN: Record<string, string> = {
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
  시스템설정: "System Settings",
  음악: "Music",
  지도: "Maps",
  미리알림: "Reminders",
  텍스트편집기: "TextEdit",
  텍스트에디트: "TextEdit",
  사진: "Photos",
  메시지: "Messages",
  카톡: "KakaoTalk",
  카카오톡: "KakaoTalk",
  슬랙: "Slack",
  디스코드: "Discord",
  노션: "Notion",
  줌: "zoom.us",
  엑셀: "Microsoft Excel",
  워드: "Microsoft Word",
  파워포인트: "Microsoft PowerPoint",
  한글: "Hancom Office HWP",
  키노트: "Keynote",
  넘버스: "Numbers",
  페이지스: "Pages",
  날씨: "Weather",
  시계: "Clock",
  주식: "Stocks",
  앱스토어: "App Store",
  활성상태보기: "Activity Monitor",
  엑스코드: "Xcode",
};

const norm = (text: string) => text.toLowerCase().replace(/[\s.\-_]+/g, "").replace(/(앱|어플|프로그램)$/, "");

// 말로 부른 이름 -> 앱. 표와 이름 맞추기로 안 풀리면 Qwen에게 목록에서 고르게 한다.
export async function resolveApp(spoken: string, pool?: MacApp[]): Promise<MacApp | undefined> {
  const apps = pool ?? (await listApps());
  if (!apps.length) return undefined;
  const key = norm(spoken);
  const wanted = norm(SPOKEN[key] ?? spoken);
  const exact = apps.find((app) => norm(app.name) === wanted);
  if (exact) return exact;
  const partial = apps.filter((app) => norm(app.name).includes(wanted) || wanted.includes(norm(app.name)));
  if (partial.length === 1) return partial[0];

  const names = [...new Set(apps.map((app) => app.name))];
  try {
    const { message } = await chat(
      [
        {
          role: "system",
          content:
            "사용자가 말로 부른 앱 이름을 보고, 아래 목록에서 같은 앱의 이름을 정확히 하나만 골라 그대로 출력한다. 한국어 이름, 줄임말, 발음 표기를 영어 앱 이름과 맞춘다. 맞는 것이 없으면 none 이라고만 출력한다. 다른 말은 하지 않는다.",
        },
        { role: "user", content: `부른 이름: ${spoken}\n\n목록:\n${names.join("\n")}` },
      ],
      { purpose: `앱 이름 풀기: ${spoken}`.slice(0, 60), maxTokens: 30 },
    );
    const picked = norm((message.content ?? "").trim());
    return apps.find((app) => norm(app.name) === picked);
  } catch {
    return undefined;
  }
}
