<div align="center">
  <img src="design/mascot/voiceos-icon.png" alt="Voice OS Mascot" width="96" />
  <h1>Voice OS</h1>
  <p><b>말로 대화하면 내 PC의 파일·카톡·메일을 AutoRAG로 찾아, 실제 맥에서 실행하는 음성 계층</b></p>
  <p>
    <a href="https://youtu.be/aBeQy48FWfk"><b>▶ 시연 영상 보기 (YouTube, 2분 16초)</b></a>
    &nbsp;·&nbsp;
    <span>Build with Qwen: AutoRAG Hackathon 2026 자유 아이디어 트랙</span>
  </p>
</div>

> "안녕! 난 **Voice OS**야. 내 머리는 **Qwen 실시간 모델**, 파일 찾기는 **AutoRAG**가 맡아 줘.  
> 평소엔 맥북 노치에 조용히 숨어 있다가, 말만 하면 찾고 실행까지 내가 다 해 줄게!"

<p align="center">
  <img src="docs/preview-intro.jpg" alt="Voice OS 마스코트 오프닝" width="49%" />
  <img src="docs/preview-demo.jpg" alt="Voice OS 시연 화면" width="49%" />
</p>

창이 없습니다. 독에도 뜨지 않고 뒤에서 돌며, 보이는 것은 화면 맨 위 노치와 도트 꼬마 맥 마스코트뿐입니다. 단축키(오른쪽 `⌥` 또는 `⌃⌥Space`)를 누른 채 말하면 노치 오른쪽에 상태별 색과 애니메이션(`듣는 중`, `생각 중`, `찾는 중`, `옮기는 중`, `작성 중`, `답하는 중`)이 살아나고, 노치 아래 다크 글라스 말풍선으로 들은 말과 답변, 사용 중인 엔진(`AutoRAG`, `CUA Drag`, `Qwen`)을 보여 준 뒤 다시 조용히 접힙니다.

모든 코드는 대회 당일(2026-12-10) 이 저장소에서 처음부터 작성했습니다.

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
| 셸 (사람이 명령하는 곳) | 음성 대화 | 맥 앱(Swift)이 마이크·스피커·전역 단축키·노치 표시를 맡음. 끼어들기, 글자 입력 예비 경로 |
| 커널 (판단하고 배분) | Qwen 실시간 모델 | `qwen3.8-omni-flash-realtime`이 듣고, 함수 호출로 도구를 고르고, 말로 답함 |
| 파일 시스템 (찾기) | AutoRAG | 모든 찾기는 `autorag lite retrieve`. 증분 인덱싱, 사본 판별, 파싱된 본문 읽기 |
| 드라이버 (실제 동작) | 맥 조작 도구 | `open`, AppleScript, `cua-driver`(여러 커서로 앱 조작) |

```mermaid
flowchart LR
  U[사람의 말] -->|16kHz PCM| S[셸: 맥 앱 app/Sources<br/>노치 · 마이크 · 단축키]
  S <-->|WebSocket| K[커널: src/kernel.ts<br/>qwen3.8-omni-flash-realtime]
  K -->|함수 호출| T[도구: src/tools]
  T -->|find_files| A[(AutoRAG<br/>lite retrieve)]
  T -->|read_file| F[qwen3.8-flash<br/>AutoRAG가 파싱한 본문]
  T -->|open_file · draft_mail · use_mac| M[macOS]
  W[폴더 감시: src/watcher.ts] -->|lite refresh| A
  K -->|24kHz 음성| S
```

프로그램은 둘로 나뉩니다.

- **Voice OS.app** (`app/`, Swift): 독에 뜨지 않는 배경 앱. 노치 표시(SwiftUI), 마이크와 스피커(AVAudioEngine), 전역 단축키(Carbon), 시연 녹화(ScreenCaptureKit).
- **코어** (`src/`, Bun): Qwen 실시간 세션, AutoRAG 호출, 맥 조작 도구. 앱이 `ws://127.0.0.1:4173`으로 붙고, 코어가 떠 있지 않으면 앱이 띄웁니다.

노치에는 이번 차례에 각 계층이 한 일이 한 줄씩 나옵니다: `Qwen` 줄에 모델 이름과 고른 도구, `AutoRAG` 줄에 실제로 보낸 명령과 찾은 파일 수, `macOS` 줄에 실행한 동작. 더 자세한 호출 기록(토큰, 걸린 시간, 검색 점수)은 메뉴 막대의 "검사 창 열기"에서 봅니다. 검사 창은 제품 화면이 아니라 안을 들여다보는 도구입니다.

## 3. 사용한 모델과 용도

모두 대회에서 제공받은 Alibaba Cloud Model Studio 키로 호출합니다.

| 모델 | 용도 | 코드 |
|---|---|---|
| `qwen3.8-omni-flash-realtime` | 커널. 음성을 듣고, 함수 호출로 도구를 고르고, 음성으로 답함. 끼어들기(semantic VAD), 화면 프레임 입력 | `src/kernel.ts` |
| `qwen3-asr-flash-realtime` | 사용자의 말을 글자로 받아써 화면에 표시 | `src/kernel.ts` (세션 설정) |
| `qwen3.8-flash` | 파일 읽기·요약(`read_file`), 실시간 모델이 막혔을 때의 예비 커널. 대화 중간에 끼는 일이라 빠른 모델을 씀 | `src/qwen.ts`, `src/tools/read.ts`, `src/textkernel.ts` |
| `qwen4-max` | 화면 조작(`use_mac`): 앱의 접근성 트리를 읽고 커서마다 다음 행동을 정함. 양식 채우기(`fill_form`): 찾은 기록을 맞춰 보고 항목을 작성 | `src/tools/computer.ts`, `src/tools/form.ts` |
| `qwen3-tts-flash` | 예비 커널이 답을 소리로 바꿀 때. 시연 영상의 카드 내레이션 | `src/tts.ts` |

## 4. AutoRAG Agent를 어디에 썼는가

AutoRAG는 이 제품의 파일 시스템입니다. 코딩 보조가 아니라 서비스가 실행 중에 매번 부릅니다.

| 쓰는 곳 | AutoRAG 명령 | 코드 |
|---|---|---|
| 모든 찾기 | `autorag lite retrieve "<말한 맥락>" --top-k 8 --json` | `src/autorag.ts` `retrieve()` |
| 새 파일이 들어오면 바로 찾아지게 | 폴더 변화를 감지해 `autorag lite refresh` (증분 인덱싱) | `src/watcher.ts` |
| "최종본이 여럿"일 때 내용이 같은 사본 가려내기 | `autorag lite duplicates --json` | `src/autorag.ts` `scanDuplicates()` |
| PDF·한글(HWPX)·엑셀·메일 본문 읽기 | AutoRAG가 파싱해 둔 Markdown을 그대로 읽어 `qwen3.8-flash`에 전달 | `src/autorag.ts` `parsedText()` |
| 한글 양식 채우기 | 양식의 항목 이름으로 `autorag lite retrieve`를 세 번 돌려 과거 기록을 모으고, 저장한 작성본은 곧바로 다시 색인됨 | `src/tools/form.ts` |

문서, 카톡, 메일, 영수증을 출처별 폴더로 나눠 한 색인에 넣고 한 번에 뒤집니다. 결과에는 출처가 함께 표시됩니다.

## 5. 도구

| 도구 | 하는 일 |
|---|---|
| `find_files` | AutoRAG로 찾기. 같은 문서의 버전이 여럿이면 목록과 수정 시각을 함께 돌려줘 되묻게 함 |
| `open_file` / `reveal_in_finder` | 기본 앱으로 열기, Finder에서 보여 주기 |
| `read_file` | 파일 내용을 읽고 질문에 답하거나 요약 |
| `draft_mail` | 파일을 첨부한 메일 초안을 Mail 앱에 만들기(보내지는 않음) |
| `fill_form` | 한글(HWPX) 양식을 예전 기록으로 채우기. AutoRAG로 과거 제출본과 회사 기록을 찾고, `qwen4-max`가 항목별로 써서 새 한글 파일로 저장해 엶. 기록에 없는 내용은 "(확인 필요)"로 남김 |
| `move_file` | 내려받은 파일을 문서·카톡·메일·영수증 폴더로 이동. 닫혀 있는 Finder 창 두 개를 나란히 자동 오픈한 뒤 `cua-driver`로 직접 끌어 옮기고, 실패 시 파일 이동으로 안전 폴백 |
| `manage_app` / `running_apps` | 이 맥에 깔린 어떤 앱이든 열기, 닫기, 숨기기. 말로 부른 이름("카톡", "계산기")을 설치된 앱 목록에서 찾음 |
| `use_mac` | 어떤 앱이든 안에서 조작: 누르기, 적기, 키 입력, 메뉴 고르기. 앱의 접근성 트리를 읽고 `qwen4-max`가 다음 행동을 정함. 일마다 커서를 하나씩 띄워 동시에 진행 |
| `write_note` | 메모 앱이나 옵시디언에 새 메모 적기 |
| `code_agent` | 터미널에서 코딩 에이전트(Codex / Claude Code)를 켜고 말로 시킨 코딩 일을 넘기기. 한글·PDF 참고 문서를 AutoRAG가 파싱한 Markdown 본문으로 찾아 함께 전달 |
| `mac_control` | 소리 크기, 다크 모드 |

## 6. 실행 방법

필요한 것: macOS 14 이상(노치 있는 맥북 권장), Xcode 명령줄 도구(`swiftc`), [Bun](https://bun.sh) 1.3 이상, `autorag` CLI 2.17 이상. `use_mac`을 쓰려면 `cua-driver`.

```bash
git clone https://github.com/needsbuilder/voice-os && cd voice-os
cp .env.example .env        # DASHSCOPE_API_KEY 등 채우기
bun run index               # demo-data 폴더를 AutoRAG로 색인 (처음 한 번)
./app/build.sh              # 맥 앱 빌드 -> app/build/VoiceOS.app
open app/build/VoiceOS.app  # 코어도 함께 뜬다
```

처음 켜면 마이크 권한을 묻습니다. 그다음에는 어느 앱 위에서든 **⌃⌥Space를 누른 채 말하고 뗍니다.** 답하는 도중에 다시 누르면 끼어듭니다. 메뉴 막대의 물결 아이콘에서 "항상 듣기"(누르지 않고 말하기, 이어폰 권장), "새 대화", "검사 창 열기", "시연 녹화"를 고를 수 있습니다.

- "박팀장이 카톡으로 보낸 견적서 열어 줘"
- "그 견적서 총액만 읽어 줘"
- "이거 박팀장한테 메일 초안으로 붙여 줘"
- "계산기로 1650 곱하기 1.1 계산하고, 텍스트 편집기에 킥오프 일정 적어 줘"

코어만 따로 돌리려면 `bun run start` 뒤 `http://127.0.0.1:4173`(검사 창)에서 글자로 시킬 수 있습니다.

`.env` 항목:

| 이름 | 뜻 |
|---|---|
| `DASHSCOPE_API_KEY` | Model Studio API 키 |
| `QWEN_REALTIME_WS_URL` | 실시간 모델 WebSocket 주소 (`wss://<WorkspaceId>.<region>.maas.aliyuncs.com/api-ws/v1/realtime`) |
| `QWEN_BASE_URL` | OpenAI 호환 주소 (`https://<WorkspaceId>.<region>.maas.aliyuncs.com/compatible-mode/v1`) |
| `QWEN_REALTIME_MODEL`, `QWEN_TEXT_MODEL` | 기본값 `qwen3.8-omni-flash-realtime`, `qwen3.8-flash` |

## 7. 실측

음성 명령 20개를 실제 소리로 넣어 쟀습니다(`scripts/eval.ts`, 결과 원본은 `docs/eval-result*.json`). 명령은 macOS 합성 음성으로 만들어 16kHz PCM으로 실시간 모델에 흘려보냈고, 이어지는 대화 4개로 나눠 진행했습니다. 사람 목소리와 행사장 소음으로 잰 값이 아닙니다.

| | 항상 듣기 (semantic VAD) | 눌러서 말하기 |
|---|---|---|
| 성공 | 19 / 20 | 19 / 20 |
| 말이 끝나고 파일이 열리기까지 (중앙값, 7건) | 4.4초 | 3.8초 |
| 말이 끝나고 첫 소리까지 (중앙값) | 3.2초 | 3.9초 |
| Qwen 토큰 (20개 합계) | 205,087 | 224,728 |

- 성공 기준: 시킨 동작이 실제로 일어났거나(도구 호출과 대상 파일 확인), 물은 내용이 답에 들어 있음.
- 실패 1(항상 듣기): 서버의 말 감지가 한 문장을 듣지 못해 아무 반응이 없었습니다. 같은 문장이 눌러서 말하기에서는 들렸습니다.
- 실패 2(눌러서 말하기): "소리 좀 줄여 줘"에 "줄여 드릴게요"라고만 하고 도구를 부르지 않았습니다. 이후 말만 하고 실행하지 않은 응답을 코어가 잡아 다시 시키도록 고쳤습니다(`src/kernel.ts`).
- AutoRAG 검색 한 번은 약 1.7초, 새 파일의 증분 인덱싱은 약 2.7초였습니다(24개 파일 기준).
- 실시간 음성 모델의 단가를 확인하지 못해 비용은 토큰 수로만 적습니다.

## 8. 알려진 한계

- 실시간 세션은 5분 동안 응답이 없으면 서버가 끊습니다. 쉬는 동안 소리 없는 짧은 응답으로 이어 두고, 끊기면 다시 붙어 대화를 글자로 되살립니다.
- "항상 듣기"는 스피커로 틀면 모델이 자기 목소리를 듣습니다. 이어폰을 쓰거나 눌러서 말하기를 씁니다.
- `use_mac`은 앱을 가리지 않게 만들었지만, 실제로 확인한 앱은 계산기, 텍스트 편집기, 지도입니다. 접근성 트리가 부실한 앱에서는 실패할 수 있습니다.
- 색인 범위와 권한 관리는 한 사람의 PC 기준입니다. 회사 단위로 가면 누가 무엇을 찾아도 되는지가 핵심 과제가 됩니다.

## 9. 사전 준비 범위

- `demo-data/`와 `demo-inbox/`의 파일은 **100% 가상으로 만든 합성 데이터**입니다. `demo-data/`는 대회 전에 준비했고(허용 범위), 실제 사람·회사·거래와 무관합니다.
- 색인 범위는 `demo-data/` 폴더뿐입니다. 실제 파일·메일·카톡은 색인하지 않습니다.
- 환경 설치(Bun, AutoRAG, cua-driver)는 대회 전에 했습니다. 코드는 전부 당일 작성입니다.
- `video/`는 시연 영상의 도입·구조·마무리 카드를 만든 HyperFrames 프로젝트입니다.
