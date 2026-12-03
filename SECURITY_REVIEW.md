# 보안 검토 (SECURITY_REVIEW)

> 대상: `pipa-guide-chatbot` v1.0 (정적 웹앱, GitHub Pages 배포) · 검토일 2026-12-03 · 검토자: 프로젝트 개발자
> 범위: `app/` 소스와 빌드 결과물(`app/dist`), 데이터 파일(`app/public/*.json`), 수집 스크립트(`corpus/`), 배포 설정(`.github/workflows/deploy.yml`)

## 요약

| # | 점검 항목 | 결과 | 근거 |
| --- | --- | --- | --- |
| 1 | API Key 노출 (저장소·빌드 결과물·URL·로그·복사 내용) | ✅ 통과 | 아래 §1 |
| 2 | API Key 저장 위치 | ✅ 통과 | 기본 sessionStorage, 선택 시에만 localStorage |
| 3 | 사용자 입력의 외부 전송 | ⚠ 주의 (경고 + 확인) | v1.1부터 기본 엔진이 **Colab vLLM(외부 서버)**. 탭마다 첫 질문 전·외부 주소 저장 때 확인창, 랜딩·입력창 경고. PC 밖으로 보내지 않으려면 Ollama 선택 |
| 4 | localStorage 저장 범위 | ⚠️ 주의 (잔여 위험) | 피드백에 질문·답변이 남음 (§4) |
| 5 | XSS (답변·청크 렌더링) | ✅ 통과 | `innerHTML`·`dangerouslySetInnerHTML`·`eval` 사용 없음 |
| 6 | 외부 링크 | ✅ 통과 | 모든 `target="_blank"`에 `rel="noopener noreferrer"`, 문서에 `referrer: no-referrer` |
| 7 | 콘텐츠 보안 정책(CSP) | ✅ 적용 | 배포 빌드에 CSP meta 삽입 |
| 8 | 의존성 | ✅ 통과 | `npm audit` 0건, 버전 고정 |
| 9 | 공급망 (모델·WASM 다운로드) | ✅ 통과 | 모델 파일은 커밋 해시로 고정, WASM은 번들에 포함(CDN 없음) |
| 10 | 개인정보 입력 | ⚠️ 사용자 주의에 의존 | 입력창 아래 상시 경고 (§10) |
| 11 | 저장소에 올리면 안 되는 파일 | ✅ 통과 | `.gitignore`로 원본 교육 자료·모델 캐시·원문 중간 파일 제외 |

## 1. API Key 노출

- **저장소**: Key를 소스·설정 파일·환경 변수에 두지 않습니다. 서버가 없으므로 서버 쪽 Key도 없습니다. Key는 사용자가 브라우저 설정 패널(F12)에 직접 입력합니다.
- **빌드 결과물 검사**: `app/dist`, `app/src`, `app/public`, `corpus`, `PRD.md`에서 Key 형태 문자열(`sk-…`, `AIza…`, `ghp_…`)을 정규식으로 검색했습니다. → 0건.
- **URL**: Gemini Key는 쿼리 문자열(`?key=`)이 아니라 `x-goog-api-key` **헤더**로 보냅니다. OpenAI 호환은 `Authorization: Bearer` 헤더입니다. 앱 주소에도 Key를 넣지 않습니다.
- **오류 메시지**: `src/core/llm.ts`의 `doFetch`는 엔진 오류 본문에 Key가 들어 있으면 `••••`로 바꾼 뒤 화면에 보여 줍니다.
- **로그**: `console.log`는 개발 서버(`import.meta.env.DEV`)에서 질문 벡터(숫자 배열)만 찍습니다. 배포 빌드에서는 찍지 않고, Key·질문 원문은 어디에도 찍지 않습니다.
- **복사 내용**: 판정 상세의 [복사]는 판정 JSON과 판정 입력(질문·근거·답변)만 복사합니다. 엔진 설정·Key는 들어가지 않습니다.
- **화면 표시**: Key 입력란은 기본 `type="password"`이고, 저장된 Key는 `••••abcd` 형태로만 보입니다.

## 2. API Key 저장 위치 (`src/lib/settings.ts`)

| 저장 대상 | 위치 | 수명 |
| --- | --- | --- |
| 엔진 주소·모델명·검색 설정 | `localStorage["pipa.settings.v1"]` | 사용자가 지울 때까지 (**Key는 빈 문자열로 지운 뒤 저장**) |
| API Key (기본) | `sessionStorage["pipa.apikey.gen|judge"]` | 탭을 닫으면 삭제 |
| API Key ([이 브라우저에 기억] 체크) | `localStorage["pipa.apikey.gen|judge"]` | [Key 지우기] 또는 체크 해제 시 삭제 |

- 저장할 때마다 두 저장소의 Key를 먼저 지우고, 선택한 한 곳에만 다시 씁니다. 그래서 체크를 풀면 localStorage의 Key가 남지 않습니다.
- 잔여 위험: 같은 출처(github.io 하위 경로)에서 XSS가 생기면 Key를 읽을 수 있습니다. → §5·§7로 완화합니다. 공용 PC에서는 [기억]을 쓰지 말라고 설정 패널에 안내합니다.

## 3. 사용자 입력의 외부 전송

- **기본값 (v1.1)**: 질문 임베딩은 브라우저 안(ONNX Runtime WASM)에서 합니다. 답변·판정은 **Colab에서 띄운 vLLM(ngrok 터널 `*.ngrok-free.dev`)**으로 보냅니다. 즉 **질문과 검색된 근거가 인터넷을 거쳐 Colab 서버로 나갑니다.** 탭마다 첫 질문을 보내기 전에 확인창(`App.tsx`, `externalAck`)을 띄웁니다. 엔진에 API Key는 없습니다(터널 주소를 아는 사람은 누구나 호출 가능 → 남은 위험).
- **로컬 Ollama 선택 시**: 답변·판정이 `localhost:11434`로만 가서 질문이 PC 밖으로 나가지 않습니다.
- **ngrok 헤더**: ngrok 주소에만 `ngrok-skip-browser-warning: 1` 헤더를 붙입니다. 값에 개인정보·Key는 없습니다.
- **외부 엔진**: 주소가 localhost가 아니면 설정 저장 때 "질문과 검색된 근거가 해당 서비스로 전송됩니다" 확인창을 띄웁니다. 탭마다 한 번 확인을 받습니다(`externalAck`). 상태 바에도 "외부 엔진" 표시가 나옵니다.
- **기타 외부 요청**: 임베딩 모델 파일(`huggingface.co`, 첫 방문 때 1회 다운로드 후 Cache Storage), Google Fonts(Schibsted Grotesk), jsDelivr의 Pretendard 글꼴(`cdn.jsdelivr.net`, 버전 v1.3.9 고정)뿐입니다. 이 요청에는 질문이 들어가지 않습니다.
- **수집 데이터**: 서버·분석 도구·쿠키가 없습니다.

## 4. localStorage 저장 범위

| 키 | 내용 | 비고 |
| --- | --- | --- |
| `pipa.settings.v1` | 엔진 유형·주소·모델명·temperature, 검색·프롬프트 설정 | Key 없음 |
| `pipa.feedback.v1` | 👍/👎, 메모, **질문·답변 원문**, 인용 ID, 판정 결과 | 최근 300건만 유지. 서버로 보내지 않고 [피드백 내보내기]로만 꺼냄 |
| `pipa.apikey.*` | [기억]을 켠 경우에만 Key | §2 |

- ⚠️ **잔여 위험**: 사용자가 경고를 무시하고 질문에 실제 개인정보를 적으면, 그 질문이 피드백 기록과 함께 이 브라우저에 남습니다. 공용 PC라면 브라우저의 사이트 데이터 삭제로 지울 수 있다고 README에 안내합니다. (개선 후보: 피드백 기록 지우기 버튼, 질문 원문 대신 해시 저장)
- sessionStorage에는 화면 상태(`pipa.view`)와 외부 전송 확인 여부만 둡니다.

## 5. XSS

- 답변(LLM 출력)과 청크 본문은 `AnswerText.tsx`가 줄·목록·굵게·[ID] 칩만 직접 파싱해서 **React 텍스트 노드**로 렌더링합니다. HTML로 해석하지 않습니다.
- `grep` 결과: `innerHTML`, `dangerouslySetInnerHTML`, `eval(`, `new Function` 모두 0건.
- [ID] 칩은 검색 결과에 있는 ID만 근거 모달을 엽니다. 없는 ID는 "검색 결과에 없음" 표시만 하고 링크를 만들지 않습니다.
- 원문 링크(`href`)는 모델 출력이 아니라 **청크 파일의 `url`**에서만 옵니다. 모두 `https://www.law.go.kr/…` 또는 `https://www.kisa.or.kr/…`입니다.

## 6. 외부 링크

- `TurnCard.tsx`(원문 열기), `SettingsPanel.tsx`(Ollama 다운로드, Ollama 선택 시만 표시)의 `target="_blank"` 링크 2곳 모두 `rel="noopener noreferrer"`입니다.
- `index.html`에 `<meta name="referrer" content="no-referrer">`를 둬서, 외부로 나갈 때 앱 주소를 넘기지 않습니다.

## 7. CSP (배포 빌드에만 적용, `app/vite.config.ts`)

```
default-src 'self'; script-src 'self' 'wasm-unsafe-eval';
style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://cdn.jsdelivr.net;
font-src https://fonts.gstatic.com https://cdn.jsdelivr.net;
img-src 'self' data:; connect-src 'self' https: http://localhost:* http://127.0.0.1:*;
worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'none'
```

- 인라인 스크립트·외부 스크립트를 막습니다. WASM 실행에 필요한 `'wasm-unsafe-eval'`만 허용합니다.
- `connect-src`가 `https:` 전체를 허용하는 이유: F12에서 사용자가 임의의 OpenAI 호환·Gemini 주소를 넣을 수 있기 때문입니다. (잔여 위험으로 기록)
- 확인: `vite preview`(배포와 같은 `/pipa-guide-chatbot/` 경로)에서 임베딩 모델 다운로드·WASM 세션 생성·검색·Ollama 호출이 CSP 위반 없이 동작했습니다.
- GitHub Pages는 응답 헤더를 바꿀 수 없어 `frame-ancestors`(클릭재킹 방지)는 meta로 적용되지 않습니다. 앱에 계정·결제 같은 민감 동작이 없어 위험은 낮습니다.

## 8. 의존성

- `npm audit` (전체·운영 의존성 모두): **0 vulnerabilities** (2026-12-03).
- 운영 의존성은 4개뿐입니다: `react`, `react-dom`, `onnxruntime-web`, `@huggingface/tokenizers`. 모두 정확한 버전으로 고정했고 `package-lock.json`을 커밋합니다.
- CI는 `npm ci --ignore-scripts`로 설치해 패키지 설치 스크립트를 실행하지 않습니다.
- GitHub Actions 권한은 `contents: read`, `pages: write`, `id-token: write`만 둡니다.

## 9. 공급망 (모델·런타임)

- 임베딩 모델은 `onnx-community/embeddinggemma-300m-ONNX`의 **커밋 해시 `5090578d…`**로 주소를 고정해 받습니다. 저장소 쪽 파일이 바뀌어도 다른 파일을 받지 않습니다.
- ONNX Runtime WASM 파일은 Vite가 `node_modules`에서 번들해 같은 출처(`/assets/`)에서 제공합니다. 스크립트에는 외부 CDN을 쓰지 않습니다.
- 글꼴 CSS(Pretendard)만 jsDelivr에서 받습니다. CSP가 `style-src`·`font-src`에만 이 주소를 허용하고 `script-src`는 `'self'`라, CDN이 바뀌어도 스크립트는 실행되지 않습니다.

## 10. 개인정보 입력

- 입력창 아래에 "실명·연락처·주민등록번호 등 **실제 개인정보는 입력하지 마세요.**"를 항상 표시합니다. 랜딩 면책 카드에도 같은 안내가 있습니다.
- 앱이 입력 내용을 검사해 막지는 않습니다(정규식 탐지는 오탐이 많아 이번 범위에서 제외). → 잔여 위험.

## 11. 저장소에 올리지 않는 파일 (`.gitignore`)

- `참고자료/` — 과제 원본 교육 자료(PDF·가이드라인·PRD 초안 docx). 저작물이라 공개 저장소에 올리지 않습니다.
- `app/.model-cache/` (약 200MB 모델 파일), `corpus/raw/` (원문 수집 중간 파일), `node_modules/`, `dist/`
- `.env*`, `.claude/settings.local.json`

## 남은 위험과 대응

| 위험 | 수준 | 대응 |
| --- | --- | --- |
| 사용자가 실제 개인정보를 입력 | **높음** (v1.1) | 기본 엔진이 외부(Colab vLLM)라 입력이 외부 서버로 전송됨. 상시 경고 + 탭마다 첫 질문 전 확인창. 민감한 환경에서는 Ollama 사용 권장. 피드백 기록에도 남을 수 있음 |
| vLLM 터널에 인증 없음 | 중 | ngrok 주소를 아는 누구나 GPU를 쓸 수 있음. 과제 시연용으로만 쓰고, 계속 운영하려면 vLLM `--api-key` + 설정의 API Key 입력, 또는 ngrok 인증 사용 |
| [기억]을 켠 Key가 localStorage에 남음 | 중 | 기본값은 sessionStorage. 공용 PC 사용 금지 안내, [Key 지우기] 제공 |
| `connect-src https:` 범위가 넓음 | 낮음 | F12 기능상 필요. 스크립트 실행은 `'self'`로 막혀 있어 XSS로 이어지기 어려움 |
| 답변 내용의 법적 정확성 | 중 | 보안 사항은 아니지만, 면책 문구·출처 칩·위법 확정 금지 규칙으로 대응 |
