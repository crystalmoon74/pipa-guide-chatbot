// 사람 피드백(👍/👎 + 메모)을 이 브라우저 localStorage 에만 저장한다. 서버로 보내지 않는다.

import type { JudgeResult } from "../core/types.ts";

export interface FeedbackRecord {
  id: string;
  at: string;
  question: string;
  answer: string;
  citedIds: string[];
  engine: string;
  judgeEngine: string;
  judge: JudgeResult | null;
  judgeError: string | null;
  vote: "up" | "down" | null;
  memo: string;
}

const KEY = "pipa.feedback.v1";

export function loadFeedback(): FeedbackRecord[] {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "[]");
  } catch {
    return [];
  }
}

export function upsertFeedback(rec: FeedbackRecord): void {
  try {
    const all = loadFeedback().filter((r) => r.id !== rec.id);
    all.push(rec);
    localStorage.setItem(KEY, JSON.stringify(all.slice(-300)));
  } catch {
    /* 저장 실패해도 화면은 유지 */
  }
}

export function exportFeedback(): void {
  const blob = new Blob([JSON.stringify(loadFeedback(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `pipa-feedback-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
