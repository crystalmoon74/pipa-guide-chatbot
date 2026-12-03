// 질문 하나를 처리하는 흐름: 임베딩 → 검색 → 프롬프트 조립 → 생성(스트리밍) → 판정.

import { checkCitations, normalizeCitations, parseJudge, type CitationCheck } from "../core/judge.ts";
import { completeJSON, LlmError, streamChat } from "../core/llm.ts";
import { buildJudgeMessages, buildMessages } from "../core/prompt.ts";
import type { Retriever } from "../core/retrieval.ts";
import type { ChatMessage, EngineConfig, JudgeResult, RetrievalResult } from "../core/types.ts";
import type { BrowserEmbedder } from "./embedder.ts";
import { judgeEngine, type Settings } from "./settings.ts";

export type StepKey = "embed" | "search" | "generate" | "judge";
export type StepState = "wait" | "run" | "done" | "error" | "skip";

export interface Turn {
  id: string;
  question: string;
  createdAt: string;
  steps: Record<StepKey, StepState>;
  retrieval?: RetrievalResult;
  prompt?: ChatMessage[];
  answer: string;
  answerError?: string;
  stopped?: boolean;
  engineLabel: string;
  judgeLabel: string;
  judge?: JudgeResult;
  judgeError?: string;
  judgeRaw?: string;
  judgeInput?: string;
  citation?: CitationCheck;
}

export const engineLabel = (e: EngineConfig): string =>
  `${e.kind === "ollama" ? "Ollama" : e.kind === "openai" ? "OpenAI 호환" : "Gemini"} · ${e.model || "(모델 미지정)"}`;

export function newTurn(question: string, s: Settings): Turn {
  return {
    id: crypto.randomUUID(),
    question,
    createdAt: new Date().toISOString(),
    steps: { embed: "wait", search: "wait", generate: "wait", judge: "wait" },
    answer: "",
    engineLabel: engineLabel(s.gen),
    judgeLabel: engineLabel(judgeEngine(s)),
  };
}

type Patch = (t: Turn) => Turn;

export async function runTurn(opts: {
  turn: Turn;
  settings: Settings;
  getEmbedder: () => Promise<BrowserEmbedder>;
  retriever: Retriever;
  signal: AbortSignal;
  update: (p: Patch) => void;
}): Promise<void> {
  const { turn, settings, retriever, signal, update } = opts;
  const step = (k: StepKey, v: StepState) => update((t) => ({ ...t, steps: { ...t.steps, [k]: v } }));

  // 1) 임베딩
  step("embed", "run");
  let qVec: number[];
  try {
    const emb = await opts.getEmbedder();
    qVec = await emb.embedQuery(turn.question);
    // 실습 점검용(개발 서버에서만): 콘솔의 배열을 Copy object → public/question-vector.json
    if (import.meta.env.DEV) console.log("questionVector", qVec);
    step("embed", "done");
  } catch (e) {
    step("embed", "error");
    update((t) => ({ ...t, answerError: `질문 임베딩 실패: ${(e as Error).message}`, steps: { ...t.steps, search: "skip", generate: "skip", judge: "skip" } }));
    return;
  }

  // 2) 검색
  step("search", "run");
  const retrieval = retriever.search(turn.question, qVec, settings.retrieval);
  const prompt = buildMessages(turn.question, retrieval, { variant: settings.variant });
  update((t) => ({ ...t, retrieval, prompt, steps: { ...t.steps, search: "done" } }));

  // 3) 생성 (스트리밍)
  step("generate", "run");
  let answer = "";
  try {
    for await (const piece of streamChat(settings.gen, prompt, signal)) {
      answer += piece;
      const snapshot = answer;
      update((t) => ({ ...t, answer: snapshot }));
    }
    step("generate", "done");
  } catch (e) {
    const aborted = e instanceof LlmError && e.kind === "aborted";
    update((t) => ({
      ...t,
      stopped: aborted,
      answerError: aborted ? undefined : (e as Error).message,
      steps: { ...t.steps, generate: aborted ? "done" : "error" },
    }));
    if (!answer.trim()) {
      step("judge", "skip");
      return;
    }
  }

  // 4) 판정 (답변이 있으면 중지된 답도 판정)
  await judgeTurn({ question: turn.question, retrieval, answer, settings, update });
}

export async function judgeTurn(o: {
  question: string;
  retrieval: RetrievalResult;
  answer: string;
  settings: Settings;
  update: (p: Patch) => void;
}): Promise<void> {
  const { update } = o;
  // 꼬리 번호를 덧붙인 ID 는 맞춰서 판정 엔진에 넘긴다 (화면의 답변 원문은 그대로)
  const msgs = buildJudgeMessages(o.question, o.retrieval.hits, normalizeCitations(o.answer, o.retrieval.hits));
  const citation = checkCitations(o.answer, o.retrieval.hits);
  update((t) => ({
    ...t,
    citation,
    judgeInput: msgs[1].content,
    judge: undefined,
    judgeError: undefined,
    judgeLabel: engineLabel(judgeEngine(o.settings)),
    steps: { ...t.steps, judge: "run" },
  }));
  let raw = "";
  try {
    raw = await completeJSON(judgeEngine(o.settings), msgs, AbortSignal.timeout(180_000));
    const judge = parseJudge(raw);
    update((t) => ({ ...t, judge, judgeRaw: raw, steps: { ...t.steps, judge: "done" } }));
  } catch (e) {
    const msg = (e as Error).name === "TimeoutError" ? "판정 응답 시간이 초과됐습니다" : (e as Error).message;
    update((t) => ({ ...t, judgeError: msg, judgeRaw: raw, steps: { ...t.steps, judge: "error" } }));
  }
}
