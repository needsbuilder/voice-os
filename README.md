# Voice OS

**말로 대화하면 내 PC의 파일·카톡·메일을 AutoRAG로 찾아, 실제 맥에서 실행하는 음성 계층.**

Build with Qwen: AutoRAG Hackathon 2026 본선(2026-12-10) 자유 아이디어 트랙 출품작입니다. 모든 코드는 대회 당일 이 저장소에서 처음부터 썼습니다.

## 1. 해결할 문제

사람은 파일을 이름이 아니라 맥락으로 기억합니다. "지난달 박팀장이 카톡으로 보낸 그 견적서"는 말로 하면 3초인데, 검색창에 넣으면 아무것도 나오지 않습니다. 파일 이름에는 "박팀장"도 "카톡"도 없기 때문입니다.

- Finder 검색과 Spotlight는 이름과 낱말 일치만 봅니다.
- Siri는 내 파일의 내용을 모릅니다.
- 찾았다고 끝이 아닙니다. 열고, 읽고, 메일에 붙이는 일이 이어집니다. 그때마다 손은 창과 창 사이를 오갑니다.

Voice OS는 이 전체를 말 한마디로 줄입니다. 찾기는 AutoRAG가 내용과 맥락으로 하고, 판단은 Qwen 실시간 모델이 하고, 실행은 맥에서 실제로 일어납니다. 말하는 도중에 끼어들 수 있고, 최종본이 여럿이면 되묻습니다.

말이 이기는 곳은 **찾아야 하는 것을 설명할 때**입니다. 보이는 버튼 하나는 클릭이 더 빠릅니다. 그래서 입력은 말로 받고, 결과 확인은 화면으로 합니다.

## 2. 구조: OS에 빗대면

커널을 새로 만든 것이 아닙니다. 사람이 컴퓨터를 부리는 맨 위 계층을 바꿨습니다.

| OS의 부분 | Voice OS에서 | 구현 |
|---|---|---|
| 셸 (사람이 명령하는 곳) | 음성 대화 | 브라우저 마이크 → 16kHz PCM → 실시간 세션. 끼어들기, 글자 입력 예비 경로 |
| 커널 (판단하고 배분) | Qwen 실시간 모델 | `qwen3.8-omni-flash-realtime`이 듣고, 함수 호출로 도구를 고르고, 말로 답함 |
| 파일 시스템 (찾기) | AutoRAG | 모든 찾기는 `autorag lite retrieve`. 증분 인덱싱, 사본 판별, 파싱된 본문 읽기 |
| 드라이버 (실제 동작) | 맥 조작 도구 | `open`, AppleScript, `cua-driver`(여러 커서로 앱 조작) |

```mermaid
flowchart LR
  U[사람의 말] -->|16kHz PCM| S[셸: public/app.js]
  S <-->|WebSocket| K[커널: src/kernel.ts<br/>qwen3.8-omni-flash-realtime]
  K -->|함수 호출| T[도구: src/tools]
  T -->|find_files| A[(AutoRAG<br/>lite retrieve)]
  T -->|read_file| F[qwen3.8-flash<br/>AutoRAG가 파싱한 본문]
  T -->|open_file · draft_mail · use_mac| M[macOS]
  W[폴더 감시: src/watcher.ts] -->|lite refresh| A
  K -->|24kHz 음성| S
```

화면의 창 하나에 세 패널이 있습니다. 왼쪽은 대화와 도구 실행, 오른쪽 위는 AutoRAG에 보낸 명령과 결과, 오른쪽 아래는 Qwen 호출 기록(모델 이름, 토큰, 걸린 시간)입니다. 창 위의 탭 네 개는 OS의 네 계층이고, 지금 일하는 계층에 불이 들어옵니다.

## 3. 사용한 모델과 용도

모두 대회에서 제공받은 Alibaba Cloud Model Studio 키로 호출합니다.

| 모델 | 용도 | 코드 |
|---|---|---|
| `qwen3.8-omni-flash-realtime` | 커널. 음성을 듣고, 함수 호출로 도구를 고르고, 음성으로 답함. 끼어들기(semantic VAD), 화면 프레임 입력 | `src/kernel.ts` |
| `qwen3-asr-flash-realtime` | 사용자의 말을 글자로 받아써 화면에 표시 | `src/kernel.ts` (세션 설정) |
| `qwen3.8-flash` | 파일 읽기·요약(`read_file`), 실시간 모델이 막혔을 때의 예비 커널, 화면 조작의 다음 행동 결정(`use_mac`) | `src/qwen.ts`, `src/tools/read.ts`, `src/textkernel.ts`, `src/tools/computer.ts` |

## 4. AutoRAG Agent를 어디에 썼는가

AutoRAG는 이 제품의 파일 시스템입니다. 코딩 보조가 아니라 서비스가 실행 중에 매번 부릅니다.

| 쓰는 곳 | AutoRAG 명령 | 코드 |
|---|---|---|
| 모든 찾기 | `autorag lite retrieve "<말한 맥락>" --top-k 8 --json` | `src/autorag.ts` `retrieve()` |
| 새 파일이 들어오면 바로 찾아지게 | 폴더 변화를 감지해 `autorag lite refresh` (증분 인덱싱) | `src/watcher.ts` |
| "최종본이 여럿"일 때 내용이 같은 사본 가려내기 | `autorag lite duplicates --json` | `src/autorag.ts` `scanDuplicates()` |
| PDF·한글(HWPX)·엑셀·메일 본문 읽기 | AutoRAG가 파싱해 둔 Markdown을 그대로 읽어 `qwen3.8-flash`에 전달 | `src/autorag.ts` `parsedText()` |

문서, 카톡, 메일, 영수증을 출처별 폴더로 나눠 한 색인에 넣고 한 번에 뒤집니다. 결과에는 출처가 함께 표시됩니다.

## 5. 도구

| 도구 | 하는 일 |
|---|---|
| `find_files` | AutoRAG로 찾기. 같은 문서의 버전이 여럿이면 목록과 수정 시각을 함께 돌려줘 되묻게 함 |
| `open_file` / `reveal_in_finder` | 기본 앱으로 열기, Finder에서 보여 주기 |
| `read_file` | 파일 내용을 읽고 질문에 답하거나 요약 |
| `draft_mail` | 파일을 첨부한 메일 초안을 Mail 앱에 만들기(보내지는 않음) |
| `open_app` / `mac_control` | 앱 실행, 소리·다크 모드 |
| `use_mac` | 전용 도구가 없는 일을 앱을 직접 조작해 처리. 일마다 커서를 하나씩 띄워 동시에 진행 |

## 6. 실행 방법

필요한 것: macOS, [Bun](https://bun.sh) 1.3 이상, `autorag` CLI 2.17 이상, 크롬. `use_mac`을 쓰려면 `cua-driver`.

```bash
git clone https://github.com/needsbuilder/voice-os && cd voice-os
cp .env.example .env        # DASHSCOPE_API_KEY 등 채우기
bun run index               # demo-data 폴더를 AutoRAG로 색인 (처음 한 번)
bun run start               # http://127.0.0.1:4173
```

크롬에서 열고 "말로 시작"을 누른 뒤 말합니다. 이어폰 마이크를 권합니다.

- "박팀장이 카톡으로 보낸 견적서 열어 줘"
- "그 견적서 총액만 읽어 줘"
- "이거 박팀장한테 메일 초안으로 붙여 줘"

`.env` 항목:

| 이름 | 뜻 |
|---|---|
| `DASHSCOPE_API_KEY` | Model Studio API 키 |
| `QWEN_REALTIME_WS_URL` | 실시간 모델 WebSocket 주소 (`wss://<WorkspaceId>.<region>.maas.aliyuncs.com/api-ws/v1/realtime`) |
| `QWEN_BASE_URL` | OpenAI 호환 주소 (`https://<WorkspaceId>.<region>.maas.aliyuncs.com/compatible-mode/v1`) |
| `QWEN_REALTIME_MODEL`, `QWEN_TEXT_MODEL` | 기본값 `qwen3.8-omni-flash-realtime`, `qwen3.8-flash` |

## 7. 사전 준비 범위

- `demo-data/`와 `demo-inbox/`의 파일은 **100% 가상으로 만든 합성 데이터**입니다. `demo-data/`는 대회 전에 준비했고(허용 범위), 실제 사람·회사·거래와 무관합니다.
- 색인 범위는 `demo-data/` 폴더뿐입니다. 실제 파일·메일·카톡은 색인하지 않습니다.
- 환경 설치(Bun, AutoRAG, cua-driver)는 대회 전에 했습니다. 코드는 전부 당일 작성입니다.
