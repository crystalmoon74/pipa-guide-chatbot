// 하이브리드 검색: 벡터 코사인 상위 vectorK개 + 겹치지 않는 양수 BM25 후보 최대 bm25K개.
// mode "vector" 는 벡터만, "rrf" 는 Reciprocal Rank Fusion 으로 두 순위를 합친다 (실험 E2).

import { bm25Scores, buildIndex, expandQuery, tokenize, type Bm25Index } from "./bm25.ts";
import { dot } from "./embedding.ts";
import type { DocChunk, Hit, RetrievalOptions, RetrievalResult } from "./types.ts";

export const DEFAULT_RETRIEVAL: RetrievalOptions = {
  vectorK: 10,
  bm25K: 5,
  threshold: 0.55,
  mode: "hybrid",
  expand: true,
};

export class Retriever {
  readonly chunks: DocChunk[];
  readonly index: Bm25Index;

  constructor(chunks: DocChunk[]) {
    this.chunks = chunks;
    this.index = buildIndex(chunks.map((c) => c.text));
  }

  search(question: string, qVec: ArrayLike<number>, opt: RetrievalOptions = DEFAULT_RETRIEVAL): RetrievalResult {
    const vecRanked = this.chunks
      .map((c, i) => ({ i, s: dot(qVec, c.vector) }))
      .sort((a, b) => b.s - a.s);
    const topCosine = vecRanked[0]?.s ?? 0;

    const baseTerms = tokenize(question);
    const terms = opt.expand ? expandQuery(baseTerms) : baseTerms;
    const bm = bm25Scores(this.index, terms);
    const bmRanked = bm
      .map((s, i) => ({ i, s }))
      .filter((x) => x.s > 0)
      .sort((a, b) => b.s - a.s);

    let hits: Hit[] = [];
    if (opt.mode === "rrf") {
      const K = 60;
      const fused = new Map<number, { r: number; vRank: number; bRank: number }>();
      vecRanked.forEach((x, rank) => fused.set(x.i, { r: 1 / (K + rank + 1), vRank: rank, bRank: Infinity }));
      bmRanked.forEach((x, rank) => {
        const f = fused.get(x.i)!;
        f.r += 1 / (K + rank + 1);
        f.bRank = rank;
      });
      hits = [...fused.entries()]
        .sort((a, b) => b[1].r - a[1].r)
        .slice(0, opt.vectorK + opt.bm25K)
        .map(([i, f], rank) => ({
          chunk: this.chunks[i],
          score: f.r,
          method: f.bRank < f.vRank ? "bm25" : "vector",
          rank: rank + 1,
        }));
    } else {
      const vecTop = vecRanked.slice(0, opt.vectorK);
      hits = vecTop.map((x, r) => ({ chunk: this.chunks[x.i], score: x.s, method: "vector", rank: r + 1 }));
      if (opt.mode === "hybrid") {
        const taken = new Set(vecTop.map((x) => x.i));
        const extra = bmRanked.filter((x) => !taken.has(x.i)).slice(0, opt.bm25K);
        const max = extra[0]?.s || 1;
        extra.forEach((x, r) =>
          hits.push({ chunk: this.chunks[x.i], score: x.s / max, method: "bm25", rank: vecTop.length + r + 1 }),
        );
      }
    }
    return { hits, topCosine, weak: topCosine < opt.threshold, bm25Terms: terms };
  }
}
