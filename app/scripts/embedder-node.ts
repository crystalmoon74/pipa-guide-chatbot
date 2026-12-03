// Node 용 임베더. 브라우저와 같은 토크나이저·ONNX 파일·풀링을 쓴다.
// 모델 파일은 app/.model-cache/ 에 한 번 내려받아 재사용한다 (저장소에는 올리지 않음).

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as ort from "onnxruntime-node";
import { Tokenizer } from "@huggingface/tokenizers";
import {
  DOC_PREFIX,
  EMBED_DIMS,
  EMBED_ONNX,
  MAX_TOKENS,
  MODEL_FILES,
  QUERY_PREFIX,
  fileUrl,
  meanPoolNormalize,
} from "../src/core/embedding.ts";

const APP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const CACHE = path.join(APP, ".model-cache");

async function ensureFiles(): Promise<void> {
  for (const f of MODEL_FILES) {
    const dest = path.join(CACHE, f);
    if (fs.existsSync(dest) && fs.statSync(dest).size > 0) continue;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    process.stdout.write(`내려받는 중: ${f} ... `);
    const res = await fetch(fileUrl(f));
    if (!res.ok) throw new Error(`다운로드 실패 ${f}: HTTP ${res.status}`);
    fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
    console.log("완료");
  }
}

export interface NodeEmbedder {
  embed(text: string, role: "query" | "doc"): Promise<number[]>;
}

export async function createNodeEmbedder(): Promise<NodeEmbedder> {
  await ensureFiles();
  const read = (f: string) => JSON.parse(fs.readFileSync(path.join(CACHE, f), "utf8"));
  const tokenizer = new Tokenizer(read("tokenizer.json"), read("tokenizer_config.json"));
  // Node 에서는 외부 가중치(EMBED_ONNX_DATA)를 같은 폴더에서 자동으로 읽는다
  const session = await ort.InferenceSession.create(path.join(CACHE, EMBED_ONNX), { executionProviders: ["cpu"] });
  return {
    async embed(text, role) {
      const enc = tokenizer.encode((role === "query" ? QUERY_PREFIX : DOC_PREFIX) + text);
      const ids = enc.ids.slice(0, MAX_TOKENS);
      const mask = enc.attention_mask.slice(0, MAX_TOKENS);
      const n = ids.length;
      const feeds = {
        input_ids: new ort.Tensor("int64", BigInt64Array.from(ids.map(BigInt)), [1, n]),
        attention_mask: new ort.Tensor("int64", BigInt64Array.from(mask.map(BigInt)), [1, n]),
      };
      const out = await session.run(feeds);
      const hidden = out.last_hidden_state;
      return meanPoolNormalize(hidden.data as Float32Array, n, EMBED_DIMS, mask);
    },
  };
}
