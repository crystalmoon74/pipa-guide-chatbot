// 엔진·검색 설정 저장 (F12).
// - 설정(주소·모델명 등)은 localStorage
// - API Key 는 기본 sessionStorage(탭을 닫으면 삭제), "이 브라우저에 기억"을 켰을 때만 localStorage
// - 모든 저장소 접근은 실패할 수 있으므로 try/catch

import { DEFAULT_ENGINE } from "../core/llm.ts";
import { DEFAULT_RETRIEVAL } from "../core/retrieval.ts";
import type { EngineConfig, PromptVariant, RetrievalOptions } from "../core/types.ts";

export type EngineSlot = "gen" | "judge";

export interface Settings {
  gen: EngineConfig;
  judge: EngineConfig;
  judgeSameAsGen: boolean;
  rememberKey: Record<EngineSlot, boolean>;
  retrieval: RetrievalOptions;
  variant: PromptVariant;
}

// v2: 기본 엔진을 Ollama 에서 vLLM 으로 바꾸면서, 예전(v1) 저장값이 새 기본값을 가리지 않도록 키를 바꿨다
const SETTINGS_KEY = "pipa.settings.v2";
const keyName = (slot: EngineSlot) => `pipa.apikey.${slot}`;

function safe<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

export function defaultSettings(): Settings {
  return {
    gen: { ...DEFAULT_ENGINE, apiKey: "" },
    judge: { ...DEFAULT_ENGINE, apiKey: "" },
    judgeSameAsGen: true,
    rememberKey: { gen: false, judge: false },
    retrieval: { ...DEFAULT_RETRIEVAL },
    variant: "base",
  };
}

function readKey(slot: EngineSlot, remember: boolean): string {
  return safe(() => (remember ? localStorage.getItem(keyName(slot)) : sessionStorage.getItem(keyName(slot))) ?? "", "");
}

export function loadSettings(): Settings {
  const base = defaultSettings();
  const raw = safe(() => localStorage.getItem(SETTINGS_KEY), null);
  if (!raw) return base;
  const s = safe(() => JSON.parse(raw) as Partial<Settings>, {} as Partial<Settings>);
  const merged: Settings = {
    ...base,
    ...s,
    gen: { ...base.gen, ...s.gen, apiKey: "" },
    judge: { ...base.judge, ...s.judge, apiKey: "" },
    rememberKey: { ...base.rememberKey, ...s.rememberKey },
    retrieval: { ...base.retrieval, ...s.retrieval },
  };
  merged.gen.apiKey = readKey("gen", merged.rememberKey.gen);
  merged.judge.apiKey = readKey("judge", merged.rememberKey.judge);
  return merged;
}

export function saveSettings(s: Settings): void {
  // Key 는 설정 JSON 에 절대 넣지 않는다
  const strip = (e: EngineConfig) => ({ ...e, apiKey: "" });
  safe(() => localStorage.setItem(SETTINGS_KEY, JSON.stringify({ ...s, gen: strip(s.gen), judge: strip(s.judge) })), undefined);
  for (const slot of ["gen", "judge"] as const) {
    const key = s[slot].apiKey;
    safe(() => {
      localStorage.removeItem(keyName(slot));
      sessionStorage.removeItem(keyName(slot));
      if (key) (s.rememberKey[slot] ? localStorage : sessionStorage).setItem(keyName(slot), key);
    }, undefined);
  }
}

export function clearKey(slot: EngineSlot): void {
  safe(() => {
    localStorage.removeItem(keyName(slot));
    sessionStorage.removeItem(keyName(slot));
  }, undefined);
}

export const maskKey = (k: string): string => (k ? `••••${k.slice(-4)}` : "");

export const judgeEngine = (s: Settings): EngineConfig => (s.judgeSameAsGen ? s.gen : s.judge);

/** 외부 전송 경고 확인 여부 (탭 단위) */
export const externalAck = {
  get: (): boolean => safe(() => sessionStorage.getItem("pipa.externalAck") === "1", false),
  set: (): void => safe(() => sessionStorage.setItem("pipa.externalAck", "1"), undefined),
};
