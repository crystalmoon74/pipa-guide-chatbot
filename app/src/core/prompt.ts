// 답변 프롬프트와 판정 프롬프트 조립.

import type { ChatMessage, Hit, PromptVariant, RetrievalResult } from "./types.ts";

export const CORPUS_DESC =
  "국가법령정보센터의 「개인정보 보호법」(2026. 9. 11. 시행)·「개인정보 보호법 시행령」(2026. 11. 10. 시행) 조문과 " +
  "개인정보보호위원회 「개인정보 처리 통합 안내서」(2025. 7.)";

const SOURCE_LABEL = { law: "법률", decree: "시행령", guide: "안내서" } as const;

export function nowKST(d: Date = new Date()): string {
  const f = new Intl.DateTimeFormat("ko-KR", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "long",
    day: "numeric",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
  return f.format(d) + " (KST)";
}

const VARIANT_RULE: Record<PromptVariant, string> = {
  base: "- 답변은 쉬운 말로 핵심부터, 필요한 만큼만 씁니다.",
  short: "- 답변은 5문장 이내로 짧게 씁니다. 짧아도 근거 [ID] 표시는 빼지 않습니다.",
  "strict-cite": "- 사실을 말하는 모든 문장 끝에 근거 [ID]를 붙입니다. [ID]를 붙일 수 없는 문장은 쓰지 않습니다.",
};

export function systemPrompt(variant: PromptVariant = "base"): string {
  return [
    "당신은 사내 직원의 개인정보 처리 질문을 돕는 안내 도우미 '지킴이'입니다.",
    `[자료]는 ${CORPUS_DESC}에서 뽑은 조각입니다.`,
    "규칙:",
    "- [자료]에 있는 내용만으로 답합니다. 자료에 없는 내용은 추측하지 말고 \"제공된 자료에서 찾지 못했습니다\"라고 말합니다.",
    "- 근거로 쓴 조각의 [ID]를 해당 문장 끝에 붙입니다. 예: [PIPA-A15-P1]. [자료]에 없는 ID는 만들지 않습니다.",
    "- 법률·시행령 조문을 먼저 근거로 쓰고, 안내서(PIPC-로 시작하는 ID) 내용은 \"안내서에 따르면\"이라고 구분합니다.",
    "- 질문의 일부만 자료로 답할 수 있으면, 답할 수 있는 부분을 먼저 답하고 나머지는 \"이 부분은 제공된 자료에 없습니다\"라고 따로 밝힙니다.",
    "- 다른 법령(정보통신망법, 신용정보법, 근로기준법 등), 회사 내부 규정, 특정 회사의 처분 내역은 자료에 없습니다. 아는 척하지 않습니다.",
    "- 벌칙·과태료·과징금은 조문에 적힌 상한(예: \"5년 이하의 징역 또는 5천만원 이하의 벌금\")만 말하고, 실제 처분 수위는 예측하지 않습니다.",
    "- 특정 업무가 위법인지 확정하지 않습니다. 관련 요건만 정리하고, 답이 있었다면 마지막에 \"정확한 판단은 개인정보보호 담당 부서에 확인하세요.\"를 덧붙입니다.",
    "- 개인정보 보호법과 관계없는 질문(날씨, 잡담 등)에는 \"개인정보 보호법 안내 범위 밖의 질문입니다\"라고 짧게 답합니다.",
    VARIANT_RULE[variant],
    "- 한국어로 답합니다.",
  ].join("\n");
}

export function formatChunk(h: Hit): string {
  return `[${h.chunk.id} | ${SOURCE_LABEL[h.chunk.sourceType]} · ${h.chunk.section}] ${h.chunk.text}`;
}

export function buildMessages(
  question: string,
  result: RetrievalResult,
  opts: { variant?: PromptVariant; now?: Date } = {},
): ChatMessage[] {
  const lines: string[] = [];
  lines.push(`현재 시각은 ${nowKST(opts.now)}입니다. '지금', '올해', '다음 주' 같은 상대 표현은 이 시각을 기준으로 해석합니다.`);
  if (result.weak) {
    lines.push("주의: 검색된 조각의 유사도가 낮습니다. 자료에 직접 나온 내용만 짧게 답하고, 없으면 없다고 말합니다.");
  }
  lines.push("", "[자료]");
  for (const h of result.hits) lines.push(formatChunk(h));
  lines.push("", "[질문]", question);
  return [
    { role: "system", content: systemPrompt(opts.variant) },
    { role: "user", content: lines.join("\n") },
  ];
}

// ── 판정 (LLM-as-a-Judge) ────────────────────────────────

export const JUDGE_INSTRUCTION = [
  "당신은 RAG 챗봇 답변의 평가자입니다. 아래 [질문], [근거자료], [답변]을 읽고 다음 기준으로 JSON만 출력합니다.",
  "grounded: 답변 내용이 근거자료에서 나왔는가 (true 또는 false)",
  "noHalluc: 근거에 없는 사실을 지어내지 않았는가 (true 또는 false)",
  "cited: 답변에 [ID] 표시가 있는가 (true 또는 false)",
  "refusal: 근거자료에 답이 없어 답을 찾을 수 없다고 응답했으면 true, 그 외에는 false",
  "score: grounded, noHalluc, cited를 반영한 0~100 사이 정수",
  "comment: 짧은 한국어 평어",
  "출력 예시:",
  '{"grounded":true,"noHalluc":true,"cited":true,"refusal":false,"score":90,"comment":"자료에 있는 내용으로 답하고 출처를 표시했습니다."}',
].join("\n");

export function buildJudgeMessages(question: string, hits: Hit[], answer: string): ChatMessage[] {
  const evidence = hits.map((h, i) => `${i + 1}. [${h.chunk.id}] ${h.chunk.text}`).join("\n");
  return [
    { role: "system", content: "You are a strict evaluator. Output JSON only." },
    {
      role: "user",
      content: `${JUDGE_INSTRUCTION}\n\n[질문]\n${question}\n\n[근거자료]\n${evidence}\n\n[답변]\n${answer}`,
    },
  ];
}
