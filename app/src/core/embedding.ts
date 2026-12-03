// 임베딩 공통 설정과 풀링. 문서(Node)와 질문(브라우저)이 반드시 같은 값을 쓴다.

export const EMBED_MODEL = "onnx-community/embeddinggemma-300m-ONNX";
/** Hugging Face 리비전을 고정해 문서·질문 벡터가 같은 파일에서 나오게 한다 */
export const EMBED_REVISION = "5090578d9565bb06545b4552f76e6bc2c93e4a66";
export const EMBED_ONNX = "onnx/model_no_gather_q4.onnx";
export const EMBED_ONNX_DATA = "onnx/model_no_gather_q4.onnx_data";
export const EMBED_DIMS = 768;
/** embeddinggemma 최대 입력 길이. 청크는 이보다 훨씬 짧다. */
export const MAX_TOKENS = 2048;

/** embeddinggemma 모델 카드의 검색용 역할 접두어 */
export const QUERY_PREFIX = "task: search result | query: ";
export const DOC_PREFIX = "title: none | text: ";

export const fileUrl = (path: string): string =>
  `https://huggingface.co/${EMBED_MODEL}/resolve/${EMBED_REVISION}/${path}`;

export const MODEL_FILES = ["tokenizer.json", "tokenizer_config.json", EMBED_ONNX, EMBED_ONNX_DATA];

/**
 * last_hidden_state [1, seq, hidden] 에서 attention_mask 가 1인 토큰만 평균(mean pooling)하고
 * L2 정규화한다. 정규화된 두 벡터의 내적 = 코사인 유사도.
 */
export function meanPoolNormalize(hidden: Float32Array, seqLen: number, dims: number, mask: ArrayLike<number | bigint>): number[] {
  const out = new Float64Array(dims);
  let count = 0;
  for (let t = 0; t < seqLen; t++) {
    if (Number(mask[t]) === 0) continue;
    count++;
    const base = t * dims;
    for (let d = 0; d < dims; d++) out[d] += hidden[base + d];
  }
  let norm = 0;
  for (let d = 0; d < dims; d++) {
    out[d] /= Math.max(count, 1);
    norm += out[d] * out[d];
  }
  norm = Math.sqrt(norm) || 1;
  return Array.from(out, (v) => v / norm);
}

export function dot(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function cosine(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot(a, b) / (Math.sqrt(na) * Math.sqrt(nb) || 1);
}
