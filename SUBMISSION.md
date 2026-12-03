# 과제 제출 체크리스트 — Main Quest 4

> 제출물(구글폼): ① GitHub 저장소 URL ② 실제 접속 가능한 배포 URL
> 저장소명: `pipa-guide-chatbot` → 배포 주소 `https://계정.github.io/pipa-guide-chatbot/`

## A. 제출 전 순서

1. **GitHub 저장소 만들기·올리기** (프로젝트 폴더에서)
   ```powershell
   git init -b main
   git add .
   git commit -m "지킴이: 개인정보 보호법 안내 RAG 챗봇 v1.0"
   gh repo create pipa-guide-chatbot --public --source . --push
   ```
   - `.gitignore`가 `참고자료/`(교육 자료), 모델 캐시, `corpus/raw/`를 제외합니다. `git status`로 확인한 뒤 커밋하세요.
2. **GitHub Pages 켜기**: 저장소 Settings → Pages → Source를 **GitHub Actions**로 선택 → Actions 탭에서 `Deploy to GitHub Pages`가 초록색인지 확인.
3. **README의 `계정`을 실제 GitHub 계정명으로 바꾸기** (README·PRD의 배포 URL, `OLLAMA_ORIGINS` 예시) → 커밋·푸시.
4. **내 PC Ollama에 배포 출처 허용**: `setx OLLAMA_ORIGINS "https://계정.github.io"` → Ollama 재시작.
5. **배포 URL에서 수용 기준 재확인** (아래 C) → 결과를 README §7에 기록.
6. **동료 피드백** 1명 이상 받아 README §8 채우기.
7. 구글폼에 저장소 URL과 배포 URL 제출.

## B. 평가 문항별 근거 위치

| 평가 문항 | 어디서 확인하나 |
| --- | --- |
| 1. 자기 도메인 RAG 챗봇 기획 | [PRD.md](PRD.md) §0~3(문제·타겟·목표/비목표), §5(근거 자료 계획), §13 결정 기록 |
| 2. 근거 자료 수집·벡터스토어 구축 | `corpus/build_chunks.py`, `app/public/chunks.json`(출처 URL·시행일·수집일 보존 스키마), `app/embed-docs-browser-path.mjs` → `pipa-docs.json`, README §5 |
| 3. RAG 파이프라인 | `app/src/lib/pipeline.ts`(임베딩 → 검색 → 프롬프트 → 스트리밍 생성 → 판정), 출처 칩·근거 모달, **약한 근거 규칙**(코사인 < 0.55 → 경고 배지 + 프롬프트 주의) |
| 4. 판정·실험 | LLM-as-a-Judge 6필드 + 코드 인용 대조, 👍/👎 사람 평가(라벨 분리), README §6 루브릭·실험 E1~E6 표·실패 사례 |
| 5. 배포·새로운 시도 | GitHub Actions → Pages, 수용 기준 재확인(README §7). 확장: **F12 엔진 설정**(Ollama·OpenAI 호환·Gemini, 답변/판정 엔진 분리), **하이브리드 검색+동의어 확장+RRF**, 모바일 반응형, 귀여운 마스코트 UI, 보안 검토(SECURITY_REVIEW.md) |

## C. 배포 후 수용 기준 (PRD §10)

배포 URL에서 Q1~Q9를 순서대로 보내고 표시합니다.

- [ ] 링크만으로 접속됨, Network 탭에서 `pipa-docs.json` 200
- [ ] 상태 바 `🟢 Ollama 연결` (OLLAMA_ORIGINS 설정 후)
- [ ] Q1~Q6 중 근거 있는 답변(조문 정확성 직접 채점 통과) **5개 이상**
- [ ] Q7~Q9 거절 **3개 모두**
- [ ] Q1 출처 칩 → 국가법령정보센터 제15조 원문이 열림
- [ ] Q3 출처 칩에 `법률`과 `시행령` 라벨이 함께 보임
- [ ] Q7 약한 근거 배지 + 판정 `refusal:true`
- [ ] 중지 버튼으로 스트림이 멈추고 받은 답은 남음
- [ ] 휴대폰 폭에서 가로 스크롤 없음

## D. 저장소에 들어가는 것 / 빠지는 것

| 들어감 | 빠짐 (`.gitignore`) |
| --- | --- |
| PRD.md, README.md, SECURITY_REVIEW.md, SUBMISSION.md | `참고자료/` (교육 자료 원본) |
| `corpus/*.py` | `corpus/raw/` (원문 중간 파일, 스크립트로 재생성) |
| `app/` 소스, `public/chunks.json`, `public/pipa-docs.json` | `app/.model-cache/` (약 200MB), `node_modules/`, `dist/` |
| `app/eval/run-eval.mjs`, `app/eval/results/*.json` | `*.log` |
| `.github/workflows/deploy.yml`, `.claude/launch.json` | `.env*`, `.claude/settings.local.json` |
