// 판정 JSON 파싱·검증과, 모델과 무관한 인용 대조(코드로 계산).

import type { Hit, JudgeResult } from "./types.ts";

export class JudgeError extends Error {
  readonly raw: string;
  constructor(message: string, raw: string) {
    super(message);
    this.name = "JudgeError";
    this.raw = raw;
  }
}

/** 모델 출력 문자열에서 JSON 객체를 꺼내 6개 필드를 검증한다 */
export function parseJudge(content: string): JudgeResult {
  const s = content.indexOf("{");
  const e = content.lastIndexOf("}");
  if (s < 0 || e <= s) throw new JudgeError("판정 응답에 JSON이 없습니다", content);
  let obj: Record<string, unknown>;
  try {
    obj = JSON.parse(content.slice(s, e + 1));
  } catch {
    throw new JudgeError("판정 JSON을 읽을 수 없습니다", content);
  }
  for (const k of ["grounded", "noHalluc", "cited", "refusal"]) {
    if (typeof obj[k] !== "boolean") throw new JudgeError(`판정 필드 ${k}가 true/false가 아닙니다`, content);
  }
  const score = Number(obj.score);
  if (!Number.isFinite(score) || score < 0 || score > 100) throw new JudgeError("판정 score가 0~100이 아닙니다", content);
  if (typeof obj.comment !== "string") throw new JudgeError("판정 comment가 문자열이 아닙니다", content);
  return {
    grounded: obj.grounded as boolean,
    noHalluc: obj.noHalluc as boolean,
    cited: obj.cited as boolean,
    refusal: obj.refusal as boolean,
    score: Math.round(score),
    comment: obj.comment,
  };
}

// PIPA/PIPD/PIPC 뿐 아니라 모델이 잘못 쓴 비슷한 ID(예: PIA-A75-…)도 잡아서 "검색 결과에 없음"으로 표시한다
export const ID_RE = /\bP[A-Z]{1,3}(?:-[A-Z0-9_]+)+/g;

/** 숫자가 하나도 없는 토큰(예: "PDF-A")은 ID 로 보지 않는다 */
export const findIds = (s: string): string[] => (s.match(ID_RE) ?? []).filter((t) => /[0-9]/.test(t));

export function extractCitedIds(answer: string): string[] {
  return [...new Set(findIds(answer))];
}

export interface CitationCheck {
  cited: string[];
  valid: string[];
  invalid: string[];
}

/** 답변의 [ID]가 실제 검색 결과에 있는지 코드로 대조한다 (모델 판정과 별개) */
export function checkCitations(answer: string, hits: Hit[]): CitationCheck {
  const ids = new Set(hits.map((h) => h.chunk.id));
  const cited = extractCitedIds(answer);
  return { cited, valid: cited.filter((c) => ids.has(c)), invalid: cited.filter((c) => !ids.has(c)) };
}
