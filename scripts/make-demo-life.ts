// 시연용 생활 기록을 만든다(전부 가상): 버전이 여럿인 자기소개서, 채용 안내 메일, 집주인 카톡.
// 사용: bun scripts/make-demo-life.ts
import { copyFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { writeHwpx, type HwpxBlock } from "../src/hwpx";

const ROOT = join(import.meta.dir, "..");
const DOCS = join(ROOT, "demo-data", "문서");
const BASE = join(DOCS, "용역계약서_한빛커머스_표준안_v1.hwpx");
const h = (text: string): HwpxBlock => ({ kind: "heading", text });
const p = (text: string): HwpxBlock => ({ kind: "text", text });

async function resume(file: string, label: string, when: string, growth: string, motive: string) {
  const path = join(DOCS, file);
  await writeHwpx(BASE, path, [
    { kind: "title", text: `오성전자 서비스기획 지원 자기소개서 (${label})` },
    p("지원자: 김하늘 · 지원 직무: 서비스기획 (경력 3년 이상)"),
    h("1. 지원 동기"),
    p(motive),
    h("2. 직무 경험"),
    p(growth),
    h("3. 입사 후 포부"),
    p("첫 6개월은 스마트홈 앱의 기기 등록 흐름에서 이탈 구간을 숫자로 정리하고, 1년 안에 등록 완료율을 올리는 개선 과제 두 개를 끝까지 책임지겠습니다."),
  ]);
  const time = new Date(when);
  utimesSync(path, time, time);
  return path;
}

await resume(
  "자기소개서_오성전자_초안.hwpx", "초안", "2026-11-20T21:10:00",
  "물류 스타트업에서 3년 동안 주문·배송 화면을 기획했습니다.",
  "오성전자 스마트홈 앱을 매일 쓰는 고객으로서, 기기 연결 경험을 더 낫게 만들고 싶어 지원합니다.",
);
await resume(
  "자기소개서_오성전자_최종.hwpx", "최종", "2026-11-28T23:40:00",
  "물류 스타트업에서 3년 동안 주문·배송 화면을 기획했습니다. 배송 조회 개편으로 고객센터 문의를 줄였습니다.",
  "오성전자 스마트홈 앱을 매일 쓰는 고객으로서, 새 기기를 등록할 때 불편했던 경험을 직접 고치고 싶어 지원합니다.",
);
const final = await resume(
  "자기소개서_오성전자_최종_v3(수정).hwpx", "최종 v3 수정", "2026-12-08T22:05:00",
  "물류 스타트업에서 3년 동안 주문·배송 화면을 기획했습니다. 배송 조회 개편으로 고객센터 문의를 18% 줄였고, 품절 대체 추천 실험으로 장바구니 이탈을 6%p 낮췄습니다.",
  "오성전자 스마트홈 앱을 매일 쓰는 고객으로서, 새 기기를 등록할 때 불편했던 경험을 직접 고치고 싶어 지원합니다. 비슷한 이탈 문제를 이전 회사에서 실험으로 풀어 본 경험이 있습니다.",
);
// 내려받다 생긴 똑같은 사본
const copy = join(DOCS, "자기소개서_오성전자_최종_v3(수정) (1).hwpx");
copyFileSync(final, copy);
utimesSync(copy, new Date("2026-12-08T22:07:00"), new Date("2026-12-08T22:07:00"));

writeFileSync(
  join(ROOT, "demo-data", "메일", "이메일_20261201_오성전자_채용_서류접수_안내.eml"),
  `From: 오성전자 채용담당 <recruit@osungelec.example>
To: 김하늘 <haneul.kim@mail.example>
Date: Tue, 01 Dec 2026 10:12:00 +0900
Subject: [오성전자] 서비스기획 경력 채용 서류 접수 안내
MIME-Version: 1.0
Content-Type: text/plain; charset=UTF-8
Content-Transfer-Encoding: 8bit

김하늘 님, 안녕하세요. 오성전자 채용담당 이서진입니다.

서비스기획 경력 채용에 관심 가져 주셔서 감사합니다.
서류는 아래와 같이 접수합니다.

1. 제출 서류: 자기소개서(한글 또는 PDF), 경력기술서
2. 제출 방법: 이 메일 주소(recruit@osungelec.example)로 회신
3. 마감: 2026년 12월 12일(토) 23시 59분
4. 결과 안내: 12월 18일(금) 개별 메일

궁금한 점은 편하게 회신해 주세요.
이서진 드림
`,
);

writeFileSync(
  join(ROOT, "demo-data", "카톡", "카톡대화_집주인_20261205.txt"),
  `집주인 (망원동 302호) 님과 카카오톡 대화
저장한 날짜 : 2026-12-05 20:30:00

--------------- 2026년 12월 3일 목요일 ---------------
[집주인] [오후 2:11] 하늘 씨, 내년 2월이 계약 만기죠? 연장하실 거면 미리 얘기 나눠요.
[나] [오후 2:40] 네 사장님, 연장하고 싶습니다. 조건이 어떻게 될까요?
[집주인] [오후 3:05] 주변 시세가 올라서 보증금을 1,000만 원 올려 2억 1,000만 원으로 했으면 해요. 월세는 그대로 두고요.
[집주인] [오후 3:06] 대신 화장실 환풍기랑 현관 도어락은 제가 교체해 드릴게요.

--------------- 2026년 12월 5일 토요일 ---------------
[나] [오후 7:52] 사장님, 보증금 인상분은 언제까지 드리면 될까요?
[집주인] [오후 8:14] 재계약서는 1월 15일에 쓰고, 인상분은 만기일인 2월 28일까지만 주시면 됩니다.
[집주인] [오후 8:15] 연장 여부는 12월 20일까지만 확답 주세요.
`,
);
console.log("만들었습니다: 자기소개서 4개, 채용 안내 메일, 집주인 카톡");
