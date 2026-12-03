// 검색 점검 스크립트.
//   node check-retrieval.mjs "질문1" "질문2"            벡터 상위 10개와 코사인 유사도 (11위가 있으면 함께)
//   node check-retrieval.mjs --hybrid "질문"            하이브리드(벡터 10 + BM25 5) 결과와 검색 방식
//   node check-retrieval.mjs --rrf "질문"               RRF 결합 결과
//   node check-retrieval.mjs --compare "앱에 보낸 질문"  public/question-vector.json(브라우저 질문 벡터)과 Node 벡터의 코사인 비교

import fs from "node:fs";
import { createNodeEmbedder } from "./scripts/embedder-node.ts";
import { Retriever, DEFAULT_RETRIEVAL } from "./src/core/retrieval.ts";
import { cosine } from "./src/core/embedding.ts";

const args = process.argv.slice(2);
const flag = args.find((a) => a.startsWith("--"));
const questions = args.filter((a) => !a.startsWith("--"));
if (!questions.length) {
  console.error('사용법: node check-retrieval.mjs [--hybrid|--rrf|--compare] "질문" ...');
  process.exit(1);
}

const store = JSON.parse(fs.readFileSync("public/pipa-docs.json", "utf8"));
const retriever = new Retriever(store.chunks);
const embedder = await createNodeEmbedder();

if (flag === "--compare") {
  const browserVec = JSON.parse(fs.readFileSync("public/question-vector.json", "utf8"));
  const nodeVec = await embedder.embed(questions[0], "query");
  const sim = cosine(browserVec, nodeVec);
  console.log(`질문: ${questions[0]}`);
  console.log(`브라우저 ↔ Node 질문 벡터 코사인 유사도: ${sim.toFixed(6)} ${sim >= 0.99 ? "✅ 통과(≥0.99)" : "❌ 실패(<0.99)"}`);
  process.exit(sim >= 0.99 ? 0 : 2);
}

for (const q of questions) {
  const v = await embedder.embed(q, "query");
  console.log(`\n■ ${q}`);
  if (!flag) {
    const ranked = store.chunks.map((c) => ({ id: c.id, s: cosine(v, c.vector) })).sort((a, b) => b.s - a.s);
    ranked.slice(0, 11).forEach((r, i) => console.log(`${String(i + 1).padStart(2)}${i === 10 ? "*" : " "} ${r.s.toFixed(4)}  ${r.id}`));
    continue;
  }
  const opt = { ...DEFAULT_RETRIEVAL, mode: flag === "--rrf" ? "rrf" : "hybrid" };
  const r = retriever.search(q, v, opt);
  console.log(`벡터 1위 코사인 ${r.topCosine.toFixed(4)} ${r.weak ? "⚠ 약한 근거(<" + opt.threshold + ")" : ""} | BM25 질의: ${r.bm25Terms.join(", ")}`);
  for (const h of r.hits) console.log(`${String(h.rank).padStart(2)} ${h.method.padEnd(6)} ${h.score.toFixed(4)}  ${h.chunk.id}`);
  const ids = r.hits.map((h) => h.chunk.id);
  if (new Set(ids).size !== ids.length) console.log("❌ 중복 청크가 있습니다");
}
