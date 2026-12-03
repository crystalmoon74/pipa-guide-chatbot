// public/chunks.json 의 각 청크에 768차원 vector 를 붙여 public/pipa-docs.json 을 만든다.
// 브라우저와 같은 토크나이저·model_no_gather_q4.onnx·mean pooling·L2 정규화를 쓴다.
//   node embed-docs-browser-path.mjs

import fs from "node:fs";
import { createNodeEmbedder } from "./scripts/embedder-node.ts";
import {
  DOC_PREFIX,
  EMBED_DIMS,
  EMBED_MODEL,
  EMBED_ONNX,
  EMBED_REVISION,
  QUERY_PREFIX,
} from "./src/core/embedding.ts";

const chunks = JSON.parse(fs.readFileSync("public/chunks.json", "utf8"));
for (const c of chunks) {
  for (const k of ["id", "text", "url", "section"]) {
    if (!c[k]) throw new Error(`청크 ${c.id ?? "?"}에 ${k}가 없습니다`);
  }
}

const embedder = await createNodeEmbedder();
const t0 = Date.now();
const out = [];
for (const [i, c] of chunks.entries()) {
  const vector = await embedder.embed(c.text, "doc");
  const len = Math.hypot(...vector);
  if (vector.length !== EMBED_DIMS || !vector.every(Number.isFinite) || Math.abs(len - 1) > 1e-3) {
    throw new Error(`벡터 검증 실패: ${c.id} (차원 ${vector.length}, 길이 ${len})`);
  }
  out.push({ ...c, vector: vector.map((v) => Math.round(v * 1e6) / 1e6) });
  process.stdout.write(`\r임베딩 ${i + 1}/${chunks.length}`);
}

const store = {
  model: EMBED_MODEL,
  revision: EMBED_REVISION,
  onnxFile: EMBED_ONNX,
  dims: EMBED_DIMS,
  docPrefix: DOC_PREFIX,
  queryPrefix: QUERY_PREFIX,
  pooling: "mean(last_hidden_state, attention_mask) + L2",
  createdAt: new Date().toISOString(),
  chunks: out,
};
fs.writeFileSync("public/pipa-docs.json", JSON.stringify(store));
console.log(`\n완료: ${out.length}개 청크 → public/pipa-docs.json (${((Date.now() - t0) / 1000).toFixed(1)}초)`);
