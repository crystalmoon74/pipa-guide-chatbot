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
  /** 답변에 적힌 그대로의 ID (중복 제거) */
  cited: string[];
  /** 검색 결과에 있는 ID (보정 후, 중복 제거) */
  valid: string[];
  /** 보정해도 검색 결과에 없는 ID */
  invalid: string[];
  /** 모델이 꼬리 번호를 덧붙여 쓴 ID → 맞춘 검색 결과 ID */
  corrected: { from: string; to: string }[];
}

/**
 * 모델이 검색 결과 ID 뒤에 호·항 번호를 덧붙여 쓴 경우(예: PIPA-A24_2-P1-P1, PIPA-A22-P1-P7)
 * 끝의 "-조각"을 하나씩 떼어 검색 결과 ID와 정확히 같아지면 그 ID로 맞춘다.
 * 조문 단위(앞 세 조각, 예: PIPA-A15-P1)보다 짧게는 떼지 않고, 검색 결과에 있는 ID로만 맞춘다.
 */
export function resolveId(id: string, known: Set<string>): string | null {
  if (known.has(id)) return id;
  const parts = id.split("-");
  for (let n = parts.length - 1; n >= 3; n--) {
    const cand = parts.slice(0, n).join("-");
    if (known.has(cand)) return cand;
  }
  return null;
}

/** 답변의 [ID]가 실제 검색 결과에 있는지 코드로 대조한다 (모델 판정과 별개) */
export function checkCitations(answer: string, hits: Hit[]): CitationCheck {
  const ids = new Set(hits.map((h) => h.chunk.id));
  const cited = extractCitedIds(answer);
  const valid = new Set<string>();
  const invalid: string[] = [];
  const corrected: { from: string; to: string }[] = [];
  for (const c of cited) {
    const r = resolveId(c, ids);
    if (!r) invalid.push(c);
    else {
      valid.add(r);
      if (r !== c) corrected.push({ from: c, to: r });
    }
  }
  return { cited, valid: [...valid], invalid, corrected };
}

/** 판정 엔진에 넘기기 전에, 보정할 수 있는 ID 를 검색 결과 ID 로 바꿔 쓴다 */
export function normalizeCitations(answer: string, hits: Hit[]): string {
  const ids = new Set(hits.map((h) => h.chunk.id));
  return answer.replace(ID_RE, (t) => (/[0-9]/.test(t) ? (resolveId(t, ids) ?? t) : t));
}
