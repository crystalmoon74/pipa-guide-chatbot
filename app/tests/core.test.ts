// 모델 없이 돌아가는 단위 테스트: BM25·검색 결합·프롬프트·판정 파싱·인용 대조·Key 마스킹.
//   npm test

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { bm25Scores, buildIndex, expandQuery, tokenize } from "../src/core/bm25.ts";
import { checkCitations, extractCitedIds, normalizeCitations, parseJudge, resolveId } from "../src/core/judge.ts";
import { buildMessages, nowKST } from "../src/core/prompt.ts";
import { DEFAULT_RETRIEVAL, Retriever } from "../src/core/retrieval.ts";
import { isLocalUrl } from "../src/core/llm.ts";
import type { DocChunk, Hit } from "../src/core/types.ts";

const store = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, "..", "public", "pipa-docs.json"), "utf8"));
const chunks: DocChunk[] = store.chunks;
const hit = (id: string): Hit => ({ chunk: chunks.find((c) => c.id === id)!, score: 0.8, method: "vector", rank: 1 });

test("벡터스토어: 80개 청크, 768차원, ID 중복 없음, 필수 필드", () => {
  assert.equal(chunks.length, 80);
  assert.equal(new Set(chunks.map((c) => c.id)).size, chunks.length);
  for (const c of chunks) {
    assert.equal(c.vector.length, 768);
    for (const k of ["id", "text", "url", "section", "sourceType", "effectiveDate"] as const) assert.ok(c[k], `${c.id}.${k}`);
    const norm = Math.sqrt(c.vector.reduce((s: number, x: number) => s + x * x, 0));
    assert.ok(Math.abs(norm - 1) < 1e-3, `${c.id} 정규화`);
  }
});

test("tokenize: 조사 제거, 불용어·한 글자 제외, 조문 번호는 한 토큰", () => {
  assert.deepEqual(tokenize("주민등록번호를 수집해도 되나요?"), ["주민등록번호", "수집해"]);
  assert.ok(tokenize("제24조의2 내용").includes("제24조의2"));
  assert.ok(!tokenize("우리 회사 업무").length);
});

test("expandQuery: CCTV·주민번호 동의어가 붙는다", () => {
  assert.ok(expandQuery(tokenize("CCTV 영상")).includes("영상정보처리기기"));
  assert.ok(expandQuery(tokenize("주민번호 수집")).includes("주민등록번호"));
});

test("bm25Scores: 부분 일치로 관련 문서가 가장 높다", () => {
  const idx = buildIndex(["주민등록번호 처리 제한", "영상정보처리기기 설치", "개인정보 파기"]);
  const s = bm25Scores(idx, ["주민등록"]);
  assert.ok(s[0] > 0 && s[1] === 0 && s[2] === 0);
});

test("Retriever: 하이브리드는 벡터 10 + 겹치지 않는 BM25 최대 5", () => {
  const r = new Retriever(chunks);
  const q = chunks.find((c) => c.id === "PIPA-A24_2-P1")!.vector; // 해당 청크 벡터를 질문 벡터로 사용
  const res = r.search("주민등록번호 처리 제한", q, DEFAULT_RETRIEVAL);
  assert.equal(res.hits[0].chunk.id, "PIPA-A24_2-P1");
  const vec = res.hits.filter((h) => h.method === "vector");
  const bm = res.hits.filter((h) => h.method === "bm25");
  assert.equal(vec.length, 10);
  assert.ok(bm.length <= 5);
  assert.equal(new Set(res.hits.map((h) => h.chunk.id)).size, res.hits.length);
  assert.equal(res.weak, false);
});

test("Retriever: 임계값보다 낮은 코사인이면 weak", () => {
  const r = new Retriever(chunks);
  const zero = new Array(768).fill(0);
  zero[0] = 1;
  const res = r.search("날씨", zero, DEFAULT_RETRIEVAL);
  assert.equal(res.weak, true);
});

test("buildMessages: KST 시각, [ID | 유형 · 위치] 형식, 약한 근거 안내", () => {
  const msgs = buildMessages("질문", { hits: [hit("PIPA-A15-P1")], topCosine: 0.4, weak: true, bm25Terms: [] }, { now: new Date("2026-12-03T00:00:00Z") });
  assert.equal(msgs[0].role, "system");
  assert.match(msgs[1].content, /2026년 12월 3일/);
  assert.match(msgs[1].content, /\[PIPA-A15-P1 \| 법률 · /);
  assert.match(msgs[1].content, /유사도가 낮습니다/);
  assert.match(nowKST(new Date("2026-12-03T15:30:00Z")), /12월 4일/); // UTC 15:30 = KST 다음날 00:30
});

test("parseJudge: 앞뒤 잡음 속 JSON 을 꺼내고 6개 필드를 검증", () => {
  const ok = parseJudge('결과입니다 {"grounded":true,"noHalluc":true,"cited":false,"refusal":false,"score":72.4,"comment":"좋음"} 끝');
  assert.equal(ok.score, 72);
  assert.equal(ok.cited, false);
  assert.throws(() => parseJudge("JSON 없음"));
  assert.throws(() => parseJudge('{"grounded":"yes","noHalluc":true,"cited":true,"refusal":false,"score":1,"comment":""}'));
  assert.throws(() => parseJudge('{"grounded":true,"noHalluc":true,"cited":true,"refusal":false,"score":150,"comment":""}'));
});

test("checkCitations: 검색 결과에 없는 ID 는 invalid", () => {
  const ans = "동의 없이 수집 가능 [PIPA-A15-P1]. 안내서 [PIPC-GUIDE-01]. 가짜 [PIPA-A99-P1]";
  assert.deepEqual(extractCitedIds(ans), ["PIPA-A15-P1", "PIPC-GUIDE-01", "PIPA-A99-P1"]);
  const c = checkCitations(ans, [hit("PIPA-A15-P1"), hit("PIPC-GUIDE-01")]);
  assert.deepEqual(c.valid, ["PIPA-A15-P1", "PIPC-GUIDE-01"]);
  assert.deepEqual(c.invalid, ["PIPA-A99-P1"]);
  // 모델이 접두어를 잘못 쓴 ID 도 무효로 잡는다 (Q2 실패 사례)
  assert.deepEqual(checkCitations("[PIPA-A75-P2-H8_14, PIA-A75-P2-H1_7]", [hit("PIPA-A75-P2-H8_14")]).invalid, ["PIA-A75-P2-H1_7"]);
  assert.deepEqual(extractCitedIds("PDF 파일과 A-B, CCTV-1 표기는 ID가 아님"), []);
});

test("resolveId: 꼬리 번호를 덧붙인 ID 를 검색 결과 ID 로 맞춘다 (vLLM Q2·Q4 사례)", () => {
  const known = new Set(["PIPA-A24_2-P1", "PIPA-A75-P2-H8_14", "PIPC-GUIDE-07", "PIPA-A22-P1"]);
  assert.equal(resolveId("PIPA-A24_2-P1-P1", known), "PIPA-A24_2-P1");
  assert.equal(resolveId("PIPA-A75-P2-H8_14-P9", known), "PIPA-A75-P2-H8_14");
  assert.equal(resolveId("PIPC-GUIDE-07-P1", known), "PIPC-GUIDE-07");
  assert.equal(resolveId("PIPA-A22-P1", known), "PIPA-A22-P1");
  // 조문 단위보다 짧게 떼지 않는다: PIPA-A22 로 맞추지 않음
  assert.equal(resolveId("PIPA-A22-P3", known), null);
  assert.equal(resolveId("PIPA-A71-P0-H7_10-P9", known), null);
  const hits = [hit("PIPA-A24_2-P1"), hit("PIPC-GUIDE-07")];
  const c = checkCitations("[PIPA-A24_2-P1-P1] [PIPA-A24_2-P1-P2] [PIPC-GUIDE-07-P1] [PIPA-A99-P1]", hits);
  assert.deepEqual(c.valid, ["PIPA-A24_2-P1", "PIPC-GUIDE-07"]);
  assert.deepEqual(c.invalid, ["PIPA-A99-P1"]);
  assert.equal(c.corrected.length, 3);
  assert.equal(normalizeCitations("근거 [PIPA-A24_2-P1-P2], 없음 [PIPA-A99-P1]", hits), "근거 [PIPA-A24_2-P1], 없음 [PIPA-A99-P1]");
});

test("isLocalUrl: 로컬 주소만 true", () => {
  assert.ok(isLocalUrl("http://localhost:11434"));
  assert.ok(isLocalUrl("http://127.0.0.1:11434"));
  assert.ok(!isLocalUrl("https://api.openai.com/v1"));
  assert.ok(!isLocalUrl("not a url"));
});
