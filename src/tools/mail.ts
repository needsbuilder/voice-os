import { existsSync, mkdirSync } from "node:fs";
import { basename, resolve } from "node:path";
import { parsedText, retrieve } from "../autorag";
import { timed } from "../calllog";
import { resolveFile } from "./open";
import type { ToolSpec } from "./types";

interface Draft {
  path: string;
  toName: string;
  toEmail: string;
  subject: string;
  body: string;
}

async function sh(cmd: string[], timeoutMs = 25_000): Promise<string> {
  const proc = Bun.spawn(cmd, { stdout: "pipe", stderr: "pipe" });
  // 자동화 권한 창 등에 걸려 멈추면 끊고 예비 경로로 넘긴다
  const timer = setTimeout(() => proc.kill(), timeoutMs);
  const [out, err, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  clearTimeout(timer);
  if (code !== 0) throw new Error(err.trim().slice(0, 200) || `${cmd[0]} exit ${code}`);
  return out.trim();
}

// 문자열은 전부 argv로 받는다. send는 어디에도 없다.
const COMPOSE_SCRIPT = `
use framework "AppKit"
use scripting additions

on hideViewers()
  tell application "Mail"
    repeat with v in (get message viewers)
      try
        close (window of v)
      on error
        try
          set miniaturized of (window of v) to true
        end try
      end try
    end repeat
  end tell
end hideViewers

on run argv
  set {thePath, toName, toEmail, theSubject, theBody} to argv
  set theFile to POSIX file thePath
  set wasRunning to application "Mail" is running
  if not wasRunning then
    -- 숨긴 채로 켜서 받은 편지함 창이 화면에 비치지 않게 한다
    do shell script "open -gj -a Mail"
    repeat 80 times
      if application "Mail" is running then exit repeat
      delay 0.1
    end repeat
  end if
  tell application "Mail"
    if (count of accounts) is 0 then error "NO_ACCOUNT"
    if not wasRunning then
      repeat 30 times
        if (count of message viewers) > 0 then exit repeat
        delay 0.1
      end repeat
      my hideViewers()
    end if
    set msg to make new outgoing message with properties {visible:true, subject:theSubject, content:theBody & return & return}
    tell msg
      if toEmail is not "" then
        make new to recipient at end of to recipients with properties {name:toName, address:toEmail}
      else if toName is not "" then
        make new to recipient at end of to recipients with properties {address:toName}
      end if
      tell content to make new attachment with properties {file name:theFile} at after last paragraph
    end tell
    delay 0.8
    if not wasRunning then my hideViewers()
  end tell
  -- 작성 창만 앞으로. activate는 기존 창까지 전부 끌어올리므로 쓰지 않는다.
  set apps to current application's NSRunningApplication's runningApplicationsWithBundleIdentifier:"com.apple.mail"
  if (count of apps) > 0 then (item 1 of apps)'s activateWithOptions:2
  if wasRunning then return "running"
  return "launched"
end run
`;

async function composeInMail(d: Draft): Promise<string> {
  const state = await sh(["osascript", "-e", COMPOSE_SCRIPT, d.path, d.toName, d.toEmail, d.subject, d.body]);
  return state === "launched" ? "작성 창 열림(Mail 새로 켬)" : "작성 창 열림";
}

const encodeWord = (text: string) => `=?UTF-8?B?${Buffer.from(text).toString("base64")}?=`;
const wrap76 = (b64: string) => b64.replace(/.{76}/g, "$&\r\n");

// 예비 경로: 보내지 않은 초안(.eml)을 만들어 기본 메일 앱으로 연다
async function draftAsEml(d: Draft): Promise<string> {
  const name = basename(d.path).normalize("NFC");
  const file = Bun.file(d.path);
  const data = Buffer.from(await file.arrayBuffer());
  const boundary = `voiceos-${Date.now().toString(36)}`;
  const to = d.toEmail ? `${d.toName ? `${encodeWord(d.toName)} ` : ""}<${d.toEmail}>` : d.toName ? encodeWord(d.toName) : "";
  const eml = [
    "X-Unsent: 1",
    ...(to ? [`To: ${to}`] : []),
    `Subject: ${encodeWord(d.subject)}`,
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    "",
    `--${boundary}`,
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    wrap76(Buffer.from(`${d.body}\n`).toString("base64")),
    `--${boundary}`,
    `Content-Type: ${file.type.split(";")[0] || "application/octet-stream"}; name="${encodeWord(name)}"`,
    "Content-Transfer-Encoding: base64",
    `Content-Disposition: attachment; filename*=UTF-8''${encodeURIComponent(name)}`,
    "",
    wrap76(data.toString("base64")),
    `--${boundary}--`,
    "",
  ].join("\r\n");
  const dir = resolve(import.meta.dir, "../../tmp");
  mkdirSync(dir, { recursive: true });
  const emlPath = resolve(dir, `mail-draft-${Date.now()}.eml`);
  await Bun.write(emlPath, eml);
  await sh(["open", emlPath]);
  return `.eml 초안 열림(${basename(emlPath)})`;
}

// 받는 사람 주소를 모르면 AutoRAG로 그 사람이 보낸 메일을 찾아 보낸 사람 주소를 쓴다
async function lookupAddress(name: string, subject: string): Promise<string> {
  if (!name.trim()) return "";
  try {
    const hits = await retrieve(`${name} 메일 ${subject}`.trim(), 6);
    for (const hit of hits.filter((h) => h.name.endsWith(".eml"))) {
      const from = (parsedText(hit.path) ?? "").match(/^From:.*?<([^>\s]+@[^>\s]+)>/m)?.[1];
      if (from) return from;
    }
  } catch {}
  return "";
}

export const draftMail: ToolSpec = {
  name: "draft_mail",
  description:
    '파일을 첨부한 메일 초안을 맥의 Mail 앱에 만든다. 보내지는 않는다. 사용자가 "이거 박팀장한테 메일 초안으로 붙여 줘"처럼 말하면 호출한다.',
  parameters: {
    type: "object",
    properties: {
      path: { type: "string", description: "첨부할 파일 경로(find_files 결과의 path). 비우면 방금 다룬 파일." },
      to_name: { type: "string", description: "받는 사람 이름. 예: 박팀장" },
      to_email: { type: "string", description: "받는 사람 메일 주소. 선택. 알면 넣는다." },
      subject: { type: "string", description: "메일 제목" },
      body: { type: "string", description: "메일 본문. 한국어 두세 문장." },
    },
    required: ["to_name", "subject", "body"],
  },
  async run(args, ctx) {
    const found = resolveFile(args.path, ctx);
    if (!found || !existsSync(found)) return { error: "첨부할 파일을 찾지 못했습니다. find_files를 먼저 호출하세요." };
    const path = resolve(found);
    const attachment = basename(path);
    const draft: Draft = {
      path,
      toName: String(args.to_name ?? "").trim(),
      toEmail: String(args.to_email ?? "").trim() || (await lookupAddress(String(args.to_name ?? ""), String(args.subject ?? ""))),
      subject: String(args.subject ?? "").trim() || attachment,
      body: String(args.body ?? "").trim(),
    };
    const to = draft.toName && draft.toEmail ? `${draft.toName} <${draft.toEmail}>` : draft.toName || draft.toEmail;
    try {
      await timed("driver", "Mail 초안", attachment, () => composeInMail(draft), (v) => v);
    } catch {
      try {
        await timed("driver", "Mail 초안(.eml)", attachment, () => draftAsEml(draft), (v) => v);
      } catch (error) {
        return { error: `메일 초안을 만들지 못했습니다: ${error instanceof Error ? error.message : String(error)}` };
      }
    }
    ctx.currentFile = path;
    ctx.emit({ type: "mail", subject: draft.subject, to, attachment });
    return { ok: true, drafted: { to, subject: draft.subject, attachment } };
  },
};
