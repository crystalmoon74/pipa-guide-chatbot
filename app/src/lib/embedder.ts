// 브라우저 임베더: onnxruntime-web(WASM) + tokenizers.js.
// 첫 사용 때 모델 파일(약 200MB)을 내려받아 Cache Storage 에 저장하고, 다음부터는 캐시에서 읽는다.

import * as ort from "onnxruntime-web/wasm";
import { Tokenizer } from "@huggingface/tokenizers";
import {
  EMBED_DIMS,
  EMBED_ONNX,
  EMBED_ONNX_DATA,
  MAX_TOKENS,
  MODEL_FILES,
  QUERY_PREFIX,
  fileUrl,
  meanPoolNormalize,
} from "../core/embedding.ts";

const CACHE_NAME = "pipa-embed-v1";

export interface LoadProgress {
  file: string;
  loaded: number;
  total: number;
  fromCache: boolean;
  /** 모든 파일 합산 진행률 0~1 */
  overall: number;
}

/** 파일별 대략 크기(진행률 합산용). 실제 Content-Length 가 오면 그 값을 쓴다. */
const APPROX: Record<string, number> = {
  "tokenizer.json": 20_323_312,
  "tokenizer_config.json": 1_156_830,
  [EMBED_ONNX]: 529_476,
  [EMBED_ONNX_DATA]: 194_628_608,
};
const TOTAL = Object.values(APPROX).reduce((a, b) => a + b, 0);

async function openCache(): Promise<Cache | null> {
  try {
    return "caches" in globalThis ? await caches.open(CACHE_NAME) : null;
  } catch {
    return null; // 사파리 개인 정보 보호 모드 등
  }
}

async function fetchFile(
  path: string,
  cache: Cache | null,
  done: number,
  onProgress: (p: LoadProgress) => void,
): Promise<{ bytes: Uint8Array; fromCache: boolean }> {
  const url = fileUrl(path);
  if (cache) {
    try {
      const hit = await cache.match(url);
      if (hit) {
        const bytes = new Uint8Array(await hit.arrayBuffer());
        onProgress({ file: path, loaded: bytes.length, total: bytes.length, fromCache: true, overall: (done + APPROX[path]) / TOTAL });
        return { bytes, fromCache: true };
      }
    } catch {
      /* 캐시를 못 읽어도 내려받아 진행 */
    }
  }
  const res = await fetch(url);
  if (!res.ok || !res.body) throw new Error(`임베딩 모델 파일을 받지 못했습니다: ${path} (HTTP ${res.status})`);
  const lenHeader = res.headers.get("Content-Length");
  const total = Number(lenHeader) || APPROX[path];
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let loaded = 0;
  for (;;) {
    const { done: end, value } = await reader.read();
    if (end) break;
    parts.push(value);
    loaded += value.length;
    onProgress({ file: path, loaded, total, fromCache: false, overall: Math.min(1, (done + (loaded / total) * APPROX[path]) / TOTAL) });
  }
  const bytes = new Uint8Array(loaded);
  let off = 0;
  for (const p of parts) {
    bytes.set(p, off);
    off += p.length;
  }
  // 본문과 Content-Length 가 있을 때만 캐시에 저장, 실패하면 한 번 더 시도
  if (cache && lenHeader) {
    const resp = () => new Response(bytes, { headers: { "Content-Type": "application/octet-stream", "Content-Length": String(loaded) } });
    try {
      await cache.put(url, resp());
    } catch {
      try {
        await cache.put(url, resp());
      } catch {
        /* 캐시 저장 실패 → 다음 방문 때 다시 받음 */
      }
    }
  }
  return { bytes, fromCache: false };
}

export interface BrowserEmbedder {
  embedQuery(text: string): Promise<number[]>;
  fromCache: boolean;
}

let loading: Promise<BrowserEmbedder> | null = null;

export function loadEmbedder(onProgress: (p: LoadProgress) => void): Promise<BrowserEmbedder> {
  if (!loading) {
    loading = (async () => {
      const cache = await openCache();
      const files: Record<string, Uint8Array> = {};
      let done = 0;
      let allCached = true;
      for (const f of MODEL_FILES) {
        const r = await fetchFile(f, cache, done, onProgress);
        files[f] = r.bytes;
        allCached &&= r.fromCache;
        done += APPROX[f];
      }
      const dec = new TextDecoder();
      const tokenizer = new Tokenizer(
        JSON.parse(dec.decode(files["tokenizer.json"])),
        JSON.parse(dec.decode(files["tokenizer_config.json"])),
      );
      // WASM 런타임은 Vite 가 node_modules 에서 함께 번들한다 (외부 CDN 사용 안 함)
      const session = await ort.InferenceSession.create(files[EMBED_ONNX], {
        executionProviders: ["wasm"],
        externalData: [{ path: EMBED_ONNX_DATA.split("/").pop()!, data: files[EMBED_ONNX_DATA] }],
      });
      delete files[EMBED_ONNX_DATA];
      return {
        fromCache: allCached,
        async embedQuery(text: string) {
          const enc = tokenizer.encode(QUERY_PREFIX + text);
          const ids = enc.ids.slice(0, MAX_TOKENS);
          const mask = enc.attention_mask.slice(0, MAX_TOKENS);
          const n = ids.length;
          const out = await session.run({
            input_ids: new ort.Tensor("int64", BigInt64Array.from(ids, (x) => BigInt(x)), [1, n]),
            attention_mask: new ort.Tensor("int64", BigInt64Array.from(mask, (x) => BigInt(x)), [1, n]),
          });
          return meanPoolNormalize(out.last_hidden_state.data as Float32Array, n, EMBED_DIMS, mask);
        },
      };
    })();
    loading.catch(() => {
      loading = null; // 실패하면 다음 질문에서 다시 시도
    });
  }
  return loading;
}
