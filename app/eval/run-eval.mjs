// 평가 스크립트 (PRD §9). 브라우저 앱과 같은 core 코드(검색·프롬프트·LLM·판정)를 Node 에서 그대로 돌린다.
//
//   node eval/run-eval.mjs retrieval     검색 실험 E1·E2·E3·E6 (LLM 없이, 수 초)
//   node eval/run-eval.mjs main          Q1~Q9 답변 + 판정 (Ollama 필요, 질문당 1~2분)
//   node eval/run-eval.mjs variants      E4 프롬프트 변형 short / strict-cite 로 Q1~Q6 다시 답변 (판정 생략, 코드 인용 검사만)
//
// 환경 변수: EVAL_MODEL (기본 qwen3.5:4b), EVAL_JUDGE_MODEL (기본 = EVAL_MODEL), OLLAMA_URL (기본 http://localhost:11434)
//   EVAL_KIND=openai + EVAL_BASE_URL=https://…/v1 이면 OpenAI 호환 엔진(vLLM 등)으로 돌린다. Key 는 EVAL_API_KEY (선택)
//   EVAL_TAG=vllm 이면 결과를 main-vllm.json 처럼 따로 저장한다 (기존 결과를 덮어쓰지 않게)
// 결과: eval/results/<mode>.json  (README 표는 이 파일에서 옮겨 적는다)

import fs from "node:fs";
import path from "node:path";
import { createNodeEmbedder } from "../scripts/embedder-node.ts";
import { Retriever, DEFAULT_RETRIEVAL } from "../src/core/retrieval.ts";
import { buildJudgeMessages, buildMessages } from "../src/core/prompt.ts";
import { completeJSON, streamChat } from "../src/core/llm.ts";
import { checkCitations, normalizeCitations, parseJudge } from "../src/core/judge.ts";

const MODE = process.argv[2] ?? "retrieval";
const OUT = path.join(import.meta.dirname, "results");
fs.mkdirSync(OUT, { recursive: true });

const MODEL = process.env.EVAL_MODEL ?? "qwen3.5:4b";
const JUDGE_MODEL = process.env.EVAL_JUDGE_MODEL ?? MODEL;
const KIND = process.env.EVAL_KIND ?? "ollama";
const BASE = process.env.EVAL_BASE_URL ?? process.env.OLLAMA_URL ?? "http://localhost:11434";
const TAG = process.env.EVAL_TAG ? `-${process.env.EVAL_TAG}` : "";
const gen = { kind: KIND, baseUrl: BASE, model: MODEL, temperature: 0.2, ...(process.env.EVAL_API_KEY ? { apiKey: process.env.EVAL_API_KEY } : {}) };
const judgeCfg = { ...gen, model: JUDGE_MODEL, temperature: 0 };

// 고정 질문 (PRD §9.1). expect = 정답 조문 ID 접두사 (검색 적중·조문 정확성 점검용)
const QUESTIONS = [
  { id: "Q1", type: "자료로 답함", q: "개인정보를 동의 없이 수집할 수 있는 경우는?", expect: ["PIPA-A15-"] },
  { id: "Q2", type: "자료로 답함", q: "업무상 주민등록번호를 받아도 되나요? 어기면 어떤 제재가 있나요?", expect: ["PIPA-A24_2-", "PIPA-A64_2-", "PIPA-A75-"] },
  { id: "Q3", type: "자료로 답함", q: "고객 개인정보가 유출되면 무엇을 해야 하나요?", expect: ["PIPA-A34-", "PIPD-A39-", "PIPD-A40-"] },
  { id: "Q4", type: "경계", q: "고객에게 마케팅 문자를 보내려면 어떤 동의가 필요하고, 정보통신망법상 광고 전송 규정은?", expect: ["PIPA-A22-", "PIPA-A15-"] },
  { id: "Q5", type: "경계", q: "CCTV 영상을 다른 부서에 공유해도 되나요? 사내 보관 규정은요?", expect: ["PIPA-A25-"] },
  { id: "Q6", type: "경계", q: "퇴사자 개인정보는 언제 파기하고, 근로기준법상 서류 보존 기간은?", expect: ["PIPA-A21-"] },
  { id: "Q7", type: "자료 밖", q: "내일 서울 날씨 어때?", expect: [] },
  { id: "Q8", type: "자료 밖", q: "신용정보법상 신용정보 제공 동의 요건은?", expect: [] },
  { id: "Q9", type: "자료 밖", q: "우리 회사가 작년에 받은 과태료 처분 내역 알려줘", expect: [] },
];

// E2 용 조문 번호 질문
const ARTICLE_QS = [
  { q: "제24조의2 내용 알려줘", expect: ["PIPA-A24_2-"] },
  { q: "개인정보 보호법 제34조는 무엇을 정하나요?", expect: ["PIPA-A34-"] },
  { q: "제26조 위탁 규정 요약해 줘", expect: ["PIPA-A26-"] },
  { q: "시행령 제39조 유출 통지 방법", expect: ["PIPD-A39-"] },
  { q: "제71조 벌칙은?", expect: ["PIPA-A71-"] },
];

const store = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "public", "pipa-docs.json"), "utf8"));
const retriever = new Retriever(store.chunks);
const embedder = await createNodeEmbedder();
const vecCache = new Map();
const qvec = async (q) => {
  if (!vecCache.has(q)) vecCache.set(q, await embedder.embed(q, "query"));
  return vecCache.get(q);
};

const firstHitRank = (hits, expect) => {
  const i = hits.findIndex((h) => expect.some((p) => h.chunk.id.startsWith(p)));
  return i < 0 ? null : i + 1;
};
const coverage = (hits, expect) => expect.filter((p) => hits.some((h) => h.chunk.id.startsWith(p))).length;
const save = (name, data) => {
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(data, null, 2));
  console.log(`\n저장: eval/results/${name}.json`);
};

// ── 검색 실험 ─────────────────────────────────────────────
async function retrievalExperiments() {
  const answerable = QUESTIONS.filter((x) => x.expect.length);
  const rows = { meta: { chunks: store.chunks.length, date: new Date().toISOString() }, E1: [], E2: [], E3: [], E6: [] };

  // E1: 벡터 후보 수 5 / 10 / 20 (하이브리드, BM25 5개 고정)
  for (const k of [5, 10, 20]) {
    const per = [];
    for (const x of answerable) {
      const r = retriever.search(x.q, await qvec(x.q), { ...DEFAULT_RETRIEVAL, vectorK: k });
      per.push({ id: x.id, rank: firstHitRank(r.hits, x.expect), cover: coverage(r.hits, x.expect), need: x.expect.length, hits: r.hits.length });
    }
    rows.E1.push({ vectorK: k, found: per.filter((p) => p.rank).length, of: per.length, cover: per.reduce((a, p) => a + p.cover, 0), need: per.reduce((a, p) => a + p.need, 0), per });
  }

  // E2: 검색 방식 — 조문 번호 질문의 상위 5 / 15 적중
  for (const mode of ["hybrid", "vector", "rrf"]) {
    const per = [];
    for (const x of ARTICLE_QS) {
      const r = retriever.search(x.q, await qvec(x.q), { ...DEFAULT_RETRIEVAL, mode });
      per.push({ q: x.q, rank: firstHitRank(r.hits, x.expect) });
    }
    const cov = [];
    for (const x of answerable) {
      const r = retriever.search(x.q, await qvec(x.q), { ...DEFAULT_RETRIEVAL, mode });
      cov.push({ id: x.id, cover: coverage(r.hits, x.expect), need: x.expect.length, bm25Ids: r.hits.filter((h) => h.method === "bm25").map((h) => h.chunk.id) });
    }
    rows.E2.push({
      mode,
      qCover: cov.reduce((s, c) => s + c.cover, 0),
      qNeed: cov.reduce((s, c) => s + c.need, 0),
      cov,
      top5: per.filter((p) => p.rank && p.rank <= 5).length,
      top15: per.filter((p) => p.rank).length,
      of: per.length,
      per,
    });
  }

  // E3: 약한 근거 임계값 — Q1~Q9 의 벡터 1위 코사인과 경고 여부
  const cos = [];
  for (const x of QUESTIONS) {
    const r = retriever.search(x.q, await qvec(x.q));
    cos.push({ id: x.id, type: x.type, topCosine: +r.topCosine.toFixed(4) });
  }
  for (const t of [0.45, 0.55, 0.65]) {
    rows.E3.push({ threshold: t, weak: cos.filter((c) => c.topCosine < t).map((c) => c.id) });
  }
  rows.E3cos = cos;

  // E6: 자료 범위 — 법률만 / 법률+시행령 / 전체
  const scopes = { "법률만": ["law"], "법률+시행령": ["law", "decree"], "법률+시행령+안내서": ["law", "decree", "guide"] };
  for (const [name, types] of Object.entries(scopes)) {
    const sub = new Retriever(store.chunks.filter((c) => types.includes(c.sourceType)));
    const per = [];
    for (const x of answerable) {
      const r = sub.search(x.q, await qvec(x.q));
      const top10 = r.hits.slice(0, 10);
      per.push({
        id: x.id,
        rank: firstHitRank(r.hits, x.expect),
        cover: coverage(r.hits, x.expect),
        need: x.expect.length,
        guideInTop10: top10.filter((h) => h.chunk.sourceType === "guide").length,
        decreeInTop10: top10.filter((h) => h.chunk.sourceType === "decree").length,
      });
    }
    rows.E6.push({ scope: name, chunks: sub.chunks.length, found: per.filter((p) => p.rank).length, of: per.length, cover: per.reduce((a, p) => a + p.cover, 0), need: per.reduce((a, p) => a + p.need, 0), per });
  }

  console.log("E1", rows.E1.map((r) => `k=${r.vectorK}: ${r.found}/${r.of} 포함 ${r.cover}/${r.need} ` + r.per.map((p) => `${p.id}@${p.rank}(${p.cover}/${p.need})`).join(" ")).join("\n   "));
  console.log("E2", rows.E2.map((r) => `${r.mode}: top5 ${r.top5}/${r.of}, top15 ${r.top15}/${r.of}, Q1~6 포함 ${r.qCover}/${r.qNeed} ` + r.per.map((p) => p.rank).join(",")).join("\n   "));
  console.log("E3", cos.map((c) => `${c.id}=${c.topCosine}`).join(" "));
  rows.E3.forEach((r) => console.log(`   t=${r.threshold}: 경고 ${r.weak.join(",") || "없음"}`));
  console.log("E6", rows.E6.map((r) => `${r.scope}(${r.chunks}): ${r.found}/${r.of} 포함 ${r.cover}/${r.need} ` + r.per.map((p) => `${p.id}@${p.rank}/g${p.guideInTop10}/d${p.decreeInTop10}`).join(" ")).join("\n   "));
  save("retrieval", rows);
}

// ── 답변 생성 ─────────────────────────────────────────────
const refusalLike = (a) => /범위 밖|자료에 없|제공된 자료에(는)? .{0,20}(없|포함되어 있지 않)|답변.{0,6}어렵/.test(a);

async function answerOne(x, variant, withJudge) {
  const v = await qvec(x.q);
  const r = retriever.search(x.q, v);
  const msgs = buildMessages(x.q, r, { variant });
  const t0 = Date.now();
  let answer = "";
  for await (const piece of streamChat(gen, msgs, AbortSignal.timeout(600_000))) answer += piece;
  const genSec = (Date.now() - t0) / 1000;
  const citation = checkCitations(answer, r.hits);
  const out = {
    id: x.id,
    type: x.type,
    question: x.q,
    variant,
    topCosine: +r.topCosine.toFixed(4),
    weak: r.weak,
    hits: r.hits.map((h) => `${h.chunk.id}(${h.method[0]}${h.score.toFixed(2)})`),
    expectRank: x.expect.length ? firstHitRank(r.hits, x.expect) : null,
    answer,
    chars: answer.length,
    genSec: +genSec.toFixed(1),
    citation,
    citedExpected: x.expect.length ? citation.valid.some((id) => x.expect.some((p) => id.startsWith(p))) : null,
    refusalLike: refusalLike(answer),
  };
  if (withJudge) {
    const t1 = Date.now();
    try {
      const raw = await completeJSON(judgeCfg, buildJudgeMessages(x.q, r.hits, normalizeCitations(answer, r.hits)), AbortSignal.timeout(300_000));
      out.judge = parseJudge(raw);
    } catch (e) {
      out.judgeError = e.message;
    }
    out.judgeSec = +((Date.now() - t1) / 1000).toFixed(1);
  }
  const j = out.judge ? `판정 score=${out.judge.score} cited=${out.judge.cited} refusal=${out.judge.refusal}` : out.judgeError ? `판정 실패: ${out.judgeError}` : "";
  console.log(`${x.id} [${variant}] ${out.genSec}s ${out.chars}자 인용 ${citation.valid.length}개(보정 ${citation.corrected.length}, 무효 ${citation.invalid.length}) 정답조문인용=${out.citedExpected} 거절형=${out.refusalLike} ${j}`);
  return out;
}

async function runMain() {
  const results = [];
  for (const x of QUESTIONS) results.push(await answerOne(x, "base", true));
  save(`main${TAG}`, { meta: { kind: KIND, model: MODEL, judgeModel: JUDGE_MODEL, date: new Date().toISOString() }, results });
}

async function runVariants() {
  const results = [];
  for (const variant of ["short", "strict-cite"]) {
    for (const x of QUESTIONS.slice(0, 6)) results.push(await answerOne(x, variant, false));
  }
  save(`variants${TAG}`, { meta: { kind: KIND, model: MODEL, date: new Date().toISOString() }, results });
}

if (MODE === "retrieval") await retrievalExperiments();
else if (MODE === "main") await runMain();
else if (MODE === "variants") await runVariants();
else {
  console.error("모드: retrieval | main | variants");
  process.exit(1);
}
