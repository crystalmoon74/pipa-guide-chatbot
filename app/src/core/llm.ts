// LLM 엔진 어댑터 (F12). Ollama / OpenAI 호환 / Gemini.
// 브라우저와 Node 양쪽에서 fetch 로 동작한다. API Key 는 오류 메시지에 절대 넣지 않는다.

import type { ChatMessage, EngineConfig, EngineKind } from "./types.ts";


/**
 * 기본 답변·판정 엔진: Colab 에서 띄운 vLLM (OpenAI 호환, ngrok 터널).
 * Colab 런타임을 다시 켜면 ngrok 주소가 바뀔 수 있다 → 설정 화면에서 주소를 바꾸거나 이 값을 고쳐 다시 배포한다.
 */
export const DEFAULT_ENGINE: Omit<EngineConfig, "apiKey"> = {
  kind: "openai",
  baseUrl: "https://gaming-finlike-directive.ngrok-free.dev/v1",
  model: "cyankiwi/Qwen3.5-4B-AWQ-4bit",
  temperature: 0.2,
};

export const ENGINE_DEFAULTS: Record<EngineKind, Omit<EngineConfig, "apiKey">> = {
  ollama: { kind: "ollama", baseUrl: "http://localhost:11434", model: "qwen3.5:4b", temperature: 0.2 },
  openai: { ...DEFAULT_ENGINE },
  gemini: { kind: "gemini", baseUrl: "https://generativelanguage.googleapis.com/v1beta", model: "", temperature: 0.2 },
};

/** Ollama 의 컨텍스트 길이. 기본값(4096)은 검색 근거 15개를 다 담지 못한다. */
export const OLLAMA_NUM_CTX = 16384;

export type LlmErrorKind = "network" | "auth" | "model" | "http" | "stream" | "aborted" | "timeout";

const TIMEOUT_MSG = "응답 시간이 초과됐습니다. 엔진이 다른 요청을 처리 중이거나 모델이 느릴 수 있어요. 잠시 뒤 다시 시도하세요.";

/** 중지 신호가 사용자 중지인지 시간 초과인지 구분해 LlmError 로 바꾼다 */
function abortError(e: unknown, signal?: AbortSignal): LlmError | null {
  const name = (e as Error)?.name;
  const reason = (signal?.reason as Error | undefined)?.name;
  if (name === "TimeoutError" || reason === "TimeoutError") return new LlmError("timeout", TIMEOUT_MSG);
  if (name === "AbortError" || signal?.aborted) return new LlmError("aborted", "중지했습니다");
  return null;
}

export class LlmError extends Error {
  readonly kind: LlmErrorKind;
  constructor(kind: LlmErrorKind, message: string) {
    super(message);
    this.name = "LlmError";
    this.kind = kind;
  }
}

const trimBase = (u: string) => u.replace(/\/+$/, "");

export const isLocalUrl = (u: string): boolean => {
  try {
    const h = new URL(u).hostname;
    return h === "localhost" || h === "127.0.0.1" || h === "[::1]" || h === "::1";
  } catch {
    return false;
  }
};

async function doFetch(cfg: EngineConfig, url: string, init: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (e) {
    const ab = abortError(e, init.signal ?? undefined);
    if (ab) throw ab;
    throw new LlmError(
      "network",
      cfg.kind === "ollama"
        ? "Ollama에 연결하지 못했습니다. Ollama가 켜져 있는지, 배포 주소라면 OLLAMA_ORIGINS가 설정됐는지 확인하세요."
        : "엔진 주소에 연결하지 못했습니다. 주소가 맞는지, 이 API가 브라우저 호출(CORS)을 허용하는지 확인하세요.",
    );
  }
  if (res.ok) return res;
  let detail = "";
  try {
    detail = (await res.text()).slice(0, 300);
  } catch {
    /* 본문 없음 */
  }
  if (cfg.apiKey) detail = detail.split(cfg.apiKey).join("••••");
  if (res.status === 401 || res.status === 403) throw new LlmError("auth", `인증에 실패했습니다 (HTTP ${res.status}). API Key를 확인하세요.`);
  if (res.status === 404 || /not found|does not exist|not_found/i.test(detail))
    throw new LlmError("model", `모델 '${cfg.model}'을(를) 찾을 수 없습니다 (HTTP ${res.status}).`);
  throw new LlmError("http", `엔진이 오류를 돌려줬습니다 (HTTP ${res.status}) ${detail}`);
}

function headers(cfg: EngineConfig): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json" };
  if (cfg.kind === "openai" && cfg.apiKey) h.Authorization = `Bearer ${cfg.apiKey}`;
  if (cfg.kind === "gemini" && cfg.apiKey) h["x-goog-api-key"] = cfg.apiKey;
  if (cfg.kind === "ollama" && cfg.apiKey) h.Authorization = `Bearer ${cfg.apiKey}`;
  // ngrok 무료 터널은 브라우저 요청에 경고 페이지(ERR_NGROK_6024, CORS 헤더 없음)를 돌려준다. 이 헤더가 있으면 건너뛴다.
  if (isNgrok(cfg.baseUrl)) h["ngrok-skip-browser-warning"] = "1";
  return h;
}

/**
 * vLLM·SGLang 등에서 돌리는 Qwen3 계열은 기본이 생각(thinking) 모드라, 한국어 질문에서 생각이 끝나지 않아 시간 초과가 난다.
 * Ollama 경로의 think:false 와 같게 chat_template_kwargs 로 끈다. OpenAI 공식 API 는 모르는 필드를 거절하므로 보내지 않는다.
 */
function openaiExtras(cfg: EngineConfig): Record<string, unknown> {
  if (!/qwen3/i.test(cfg.model)) return {};
  try {
    if (new URL(cfg.baseUrl).hostname === "api.openai.com") return {};
  } catch {
    return {};
  }
  return { chat_template_kwargs: { enable_thinking: false } };
}

function isNgrok(url: string): boolean {
  try {
    return /(^|\.)ngrok(-free)?\.(app|dev|io)$/.test(new URL(url).hostname);
  } catch {
    return false;
  }
}

function geminiBody(messages: ChatMessage[], temperature: number, json: boolean) {
  const sys = messages.filter((m) => m.role === "system").map((m) => m.content).join("\n");
  return {
    ...(sys ? { systemInstruction: { parts: [{ text: sys }] } } : {}),
    contents: messages
      .filter((m) => m.role !== "system")
      .map((m) => ({ role: m.role === "assistant" ? "model" : "user", parts: [{ text: m.content }] })),
    generationConfig: { temperature, ...(json ? { responseMimeType: "application/json" } : {}) },
  };
}

/** 줄 단위 스트림 읽기. 끊긴 줄은 다음 조각과 합친다. */
async function* readLines(res: Response, signal?: AbortSignal): AsyncGenerator<string> {
  if (!res.body) throw new LlmError("stream", "응답 스트림이 없습니다");
  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  try {
    while (true) {
      if (signal?.aborted) throw abortError(null, signal)!;
      let r: ReadableStreamReadResult<Uint8Array>;
      try {
        r = await reader.read();
      } catch (e) {
        const ab = abortError(e, signal);
        if (ab) throw ab;
        throw new LlmError("stream", "스트림을 읽는 중 연결이 끊겼습니다");
      }
      if (r.done) break;
      buf += dec.decode(r.value, { stream: true });
      let nl: number;
      while ((nl = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (line) yield line;
      }
    }
    if (buf.trim()) yield buf.trim();
  } finally {
    reader.releaseLock();
  }
}

function parseLine(line: string): Record<string, any> {
  try {
    return JSON.parse(line);
  } catch {
    throw new LlmError("stream", "스트림 응답(JSON 줄)을 해석하지 못했습니다");
  }
}

/** 답변을 조각(문자열)으로 흘려보낸다 */
export async function* streamChat(cfg: EngineConfig, messages: ChatMessage[], signal?: AbortSignal): AsyncGenerator<string> {
  const base = trimBase(cfg.baseUrl);
  if (cfg.kind === "ollama") {
    const res = await doFetch(cfg, `${base}/api/chat`, {
      method: "POST",
      headers: headers(cfg),
      signal,
      body: JSON.stringify({
        model: cfg.model,
        stream: true,
        think: false,
        messages,
        options: { temperature: cfg.temperature, num_ctx: OLLAMA_NUM_CTX },
      }),
    });
    for await (const line of readLines(res, signal)) {
      const obj = parseLine(line);
      if (obj.error) throw new LlmError("stream", `Ollama 오류: ${obj.error}`);
      const t = obj.message?.content;
      if (t) yield t;
      if (obj.done) return;
    }
    return;
  }
  if (cfg.kind === "openai") {
    const res = await doFetch(cfg, `${base}/chat/completions`, {
      method: "POST",
      headers: headers(cfg),
      signal,
      body: JSON.stringify({ model: cfg.model, stream: true, temperature: cfg.temperature, messages, ...openaiExtras(cfg) }),
    });
    for await (const line of readLines(res, signal)) {
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      const obj = parseLine(data);
      if (obj.error) throw new LlmError("stream", `엔진 오류: ${obj.error.message ?? "알 수 없음"}`);
      const t = obj.choices?.[0]?.delta?.content;
      if (t) yield t;
    }
    return;
  }
  // gemini
  const res = await doFetch(cfg, `${base}/models/${encodeURIComponent(cfg.model)}:streamGenerateContent?alt=sse`, {
    method: "POST",
    headers: headers(cfg),
    signal,
    body: JSON.stringify(geminiBody(messages, cfg.temperature, false)),
  });
  for await (const line of readLines(res, signal)) {
    if (!line.startsWith("data:")) continue;
    const obj = parseLine(line.slice(5).trim());
    if (obj.error) throw new LlmError("stream", `Gemini 오류: ${obj.error.message ?? "알 수 없음"}`);
    const parts = obj.candidates?.[0]?.content?.parts ?? [];
    const t = parts.map((p: { text?: string }) => p.text ?? "").join("");
    if (t) yield t;
  }
}

/** 판정용: 스트리밍 없이 JSON 문자열 하나를 받는다 (temperature 0) */
export async function completeJSON(cfg: EngineConfig, messages: ChatMessage[], signal?: AbortSignal): Promise<string> {
  const base = trimBase(cfg.baseUrl);
  if (cfg.kind === "ollama") {
    const res = await doFetch(cfg, `${base}/api/chat`, {
      method: "POST",
      headers: headers(cfg),
      signal,
      body: JSON.stringify({
        model: cfg.model,
        stream: false,
        think: false,
        format: "json",
        messages,
        options: { temperature: 0, num_ctx: OLLAMA_NUM_CTX },
      }),
    });
    const obj = await res.json();
    if (obj.error) throw new LlmError("http", `Ollama 오류: ${obj.error}`);
    return String(obj.message?.content ?? "");
  }
  if (cfg.kind === "openai") {
    const res = await doFetch(cfg, `${base}/chat/completions`, {
      method: "POST",
      headers: headers(cfg),
      signal,
      body: JSON.stringify({ model: cfg.model, temperature: 0, messages, response_format: { type: "json_object" }, ...openaiExtras(cfg) }),
    });
    const obj = await res.json();
    return String(obj.choices?.[0]?.message?.content ?? "");
  }
  const res = await doFetch(cfg, `${base}/models/${encodeURIComponent(cfg.model)}:generateContent`, {
    method: "POST",
    headers: headers(cfg),
    signal,
    body: JSON.stringify(geminiBody(messages, 0, true)),
  });
  const obj = await res.json();
  return (obj.candidates?.[0]?.content?.parts ?? []).map((p: { text?: string }) => p.text ?? "").join("");
}

/** 모델 목록 (불러올 수 있는 엔진만) */
export async function listModels(cfg: EngineConfig, signal?: AbortSignal): Promise<string[]> {
  const base = trimBase(cfg.baseUrl);
  if (cfg.kind === "ollama") {
    const res = await doFetch(cfg, `${base}/api/tags`, { headers: headers(cfg), signal });
    const obj = await res.json();
    return (obj.models ?? []).map((m: { name: string }) => m.name);
  }
  if (cfg.kind === "openai") {
    const res = await doFetch(cfg, `${base}/models`, { headers: headers(cfg), signal });
    const obj = await res.json();
    return (obj.data ?? []).map((m: { id: string }) => m.id);
  }
  const res = await doFetch(cfg, `${base}/models`, { headers: headers(cfg), signal });
  const obj = await res.json();
  return (obj.models ?? [])
    .filter((m: { supportedGenerationMethods?: string[] }) => m.supportedGenerationMethods?.includes("generateContent"))
    .map((m: { name: string }) => m.name.replace(/^models\//, ""));
}

export type ConnStatus = "ok" | "network" | "auth" | "model" | "http";

export interface ConnResult {
  status: ConnStatus;
  message: string;
  models?: string[];
}

/** 연결 테스트: 주소 → 인증 → 모델 순서로 확인 */
export async function testConnection(cfg: EngineConfig): Promise<ConnResult> {
  if (!cfg.model.trim()) return { status: "model", message: "모델명을 입력하세요." };
  try {
    let models: string[] | undefined;
    try {
      models = await listModels(cfg, AbortSignal.timeout(8000));
    } catch (e) {
      if (e instanceof LlmError && (e.kind === "network" || e.kind === "auth")) throw e;
      models = undefined; // 목록 API가 없는 호환 서버
    }
    if (models && models.length && !models.includes(cfg.model)) {
      return { status: "model", message: `모델 '${cfg.model}'이(가) 목록에 없습니다.`, models };
    }
    const out = await completeJSON(
      cfg,
      [{ role: "user", content: '{"ping":true} 를 그대로 JSON으로 돌려주세요.' }],
      AbortSignal.timeout(60000),
    );
    return { status: "ok", message: `연결 성공 (${out.length}자 응답)`, models };
  } catch (e) {
    if (e instanceof LlmError) {
      const map: Record<LlmErrorKind, ConnStatus> = {
        network: "network",
        auth: "auth",
        model: "model",
        http: "http",
        stream: "http",
        aborted: "http",
        timeout: "http",
      };
      return { status: map[e.kind], message: e.message };
    }
    return { status: "http", message: (e as Error).name === "TimeoutError" ? "응답 시간이 초과됐습니다." : "알 수 없는 오류" };
  }
}
