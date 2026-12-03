// 공통 타입. 브라우저(Vite)와 Node 스크립트(타입 제거 실행)가 함께 쓰므로
// enum·parameter property 같은 런타임 문법 없이 타입만 둔다.

export type SourceType = "law" | "decree" | "guide";

export interface Chunk {
  id: string;
  text: string;
  url: string;
  section: string;
  sourceType: SourceType;
  law: string;
  effectiveDate: string;
  retrievedAt: string;
}

export interface DocChunk extends Chunk {
  vector: number[];
}

export interface VectorStore {
  model: string;
  revision: string;
  onnxFile: string;
  dims: number;
  docPrefix: string;
  queryPrefix: string;
  pooling: string;
  createdAt: string;
  chunks: DocChunk[];
}

export type SearchMethod = "vector" | "bm25";

export interface Hit {
  chunk: DocChunk;
  /** vector: 코사인 유사도, bm25: 추가된 BM25 후보 중 최댓값으로 나눈 점수 */
  score: number;
  method: SearchMethod;
  rank: number;
}

export type FusionMode = "hybrid" | "vector" | "rrf";

export interface RetrievalOptions {
  vectorK: number;
  bm25K: number;
  threshold: number;
  mode: FusionMode;
  /** BM25 질의에 동의어(예: CCTV→영상정보처리기기)를 덧붙일지 */
  expand: boolean;
}

export interface RetrievalResult {
  hits: Hit[];
  topCosine: number;
  weak: boolean;
  bm25Terms: string[];
}

export type EngineKind = "ollama" | "openai" | "gemini";

export interface EngineConfig {
  kind: EngineKind;
  baseUrl: string;
  apiKey: string;
  model: string;
  temperature: number;
}

export type Role = "system" | "user" | "assistant";

export interface ChatMessage {
  role: Role;
  content: string;
}

export interface JudgeResult {
  grounded: boolean;
  noHalluc: boolean;
  cited: boolean;
  refusal: boolean;
  score: number;
  comment: string;
}

export type PromptVariant = "base" | "short" | "strict-cite";
