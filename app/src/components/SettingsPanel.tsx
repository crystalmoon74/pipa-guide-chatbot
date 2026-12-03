// F12 엔진 설정 패널: 생성/판정 엔진의 유형·주소·Key·모델명 + 검색 설정.

import { useState } from "react";
import { ENGINE_DEFAULTS, isLocalUrl, listModels, testConnection, type ConnResult } from "../core/llm.ts";
import type { EngineConfig, EngineKind, FusionMode, PromptVariant } from "../core/types.ts";
import { clearKey, defaultSettings, externalAck, maskKey, type EngineSlot, type Settings } from "../lib/settings.ts";
import { Modal } from "./Modal.tsx";

const KIND_LABEL: Record<EngineKind, string> = { ollama: "Ollama (로컬)", openai: "OpenAI 호환 API (vLLM 등)", gemini: "Gemini API" };

export function SettingsPanel({ value, onSave, onClose }: { value: Settings; onSave: (s: Settings) => void; onClose: () => void }) {
  const [s, setS] = useState<Settings>(structuredClone(value));
  const [tab, setTab] = useState<EngineSlot | "search">("gen");

  const externalOn = !isLocalUrl(s.gen.baseUrl) || (!s.judgeSameAsGen && !isLocalUrl(s.judge.baseUrl));
  const save = () => {
    if (externalOn && !externalAck.get()) {
      const ok = window.confirm(
        "외부 API 주소가 설정돼 있어요.\n질문과 검색된 근거 자료가 해당 서비스로 전송됩니다. 실제 개인정보는 입력하지 마세요.\n계속할까요?",
      );
      if (!ok) return;
      externalAck.set();
    }
    onSave(s);
    onClose();
  };

  return (
    <Modal title="엔진 · 검색 설정" onClose={onClose} wide>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "gen"} className={`tab ${tab === "gen" ? "tab--on" : ""}`} onClick={() => setTab("gen")}>
          답변 엔진
        </button>
        <button role="tab" aria-selected={tab === "judge"} className={`tab ${tab === "judge" ? "tab--on" : ""}`} onClick={() => setTab("judge")}>
          판정 엔진
        </button>
        <button role="tab" aria-selected={tab === "search"} className={`tab ${tab === "search" ? "tab--on" : ""}`} onClick={() => setTab("search")}>
          검색·프롬프트
        </button>
      </div>

      {tab === "gen" && (
        <EngineForm
          slot="gen"
          cfg={s.gen}
          remember={s.rememberKey.gen}
          onChange={(gen, remember) => setS({ ...s, gen, rememberKey: { ...s.rememberKey, gen: remember } })}
        />
      )}
      {tab === "judge" && (
        <>
          <label className="check">
            <input type="checkbox" checked={s.judgeSameAsGen} onChange={(e) => setS({ ...s, judgeSameAsGen: e.target.checked })} />
            답변 엔진과 같은 엔진으로 판정하기
          </label>
          <p className="small muted">같은 모델이 답하고 판정하면 독립 평가로 보기 어려워요. 다른 모델을 고르면 판정의 독립성이 높아져요.</p>
          {!s.judgeSameAsGen && (
            <EngineForm
              slot="judge"
              cfg={s.judge}
              remember={s.rememberKey.judge}
              onChange={(judge, remember) => setS({ ...s, judge, rememberKey: { ...s.rememberKey, judge: remember } })}
            />
          )}
        </>
      )}
      {tab === "search" && (
        <div className="form">
          <label>
            검색 방식
            <select
              className="input"
              value={s.retrieval.mode}
              onChange={(e) => setS({ ...s, retrieval: { ...s.retrieval, mode: e.target.value as FusionMode } })}
            >
              <option value="hybrid">하이브리드 (벡터 + BM25 추가)</option>
              <option value="vector">벡터만</option>
              <option value="rrf">RRF 결합</option>
            </select>
          </label>
          <div className="grid2">
            <label>
              벡터 후보 수
              <input className="input" type="number" min={1} max={40} value={s.retrieval.vectorK}
                onChange={(e) => setS({ ...s, retrieval: { ...s.retrieval, vectorK: clamp(+e.target.value, 1, 40) } })} />
            </label>
            <label>
              BM25 추가 후보 수
              <input className="input" type="number" min={0} max={20} value={s.retrieval.bm25K}
                onChange={(e) => setS({ ...s, retrieval: { ...s.retrieval, bm25K: clamp(+e.target.value, 0, 20) } })} />
            </label>
            <label>
              약한 근거 임계값
              <input className="input" type="number" step={0.01} min={0} max={1} value={s.retrieval.threshold}
                onChange={(e) => setS({ ...s, retrieval: { ...s.retrieval, threshold: clamp(+e.target.value, 0, 1) } })} />
            </label>
            <label>
              답변 프롬프트
              <select className="input" value={s.variant} onChange={(e) => setS({ ...s, variant: e.target.value as PromptVariant })}>
                <option value="base">기본</option>
                <option value="short">짧게 (5문장 이내)</option>
                <option value="strict-cite">인용 강화 (모든 문장에 [ID])</option>
              </select>
            </label>
          </div>
          <label className="check">
            <input type="checkbox" checked={s.retrieval.expand} onChange={(e) => setS({ ...s, retrieval: { ...s.retrieval, expand: e.target.checked } })} />
            키워드 동의어 확장 (예: CCTV → 영상정보처리기기)
          </label>
        </div>
      )}

      {externalOn && <div className="banner banner--warn small">외부 API를 쓰면 질문과 검색된 근거가 그 서비스로 전송돼요. 실명·연락처 같은 실제 개인정보는 넣지 마세요.</div>}

      <div className="row space modal__foot">
        <button className="btn btn--ghost" onClick={() => setS(defaultSettings())}>
          기본값(vLLM)으로
        </button>
        <div className="row">
          <button className="btn btn--ghost" onClick={onClose}>
            취소
          </button>
          <button className="btn btn--primary" onClick={save}>
            저장
          </button>
        </div>
      </div>
    </Modal>
  );
}

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : lo);

function EngineForm({ slot, cfg, remember, onChange }: { slot: EngineSlot; cfg: EngineConfig; remember: boolean; onChange: (c: EngineConfig, remember: boolean) => void }) {
  const [conn, setConn] = useState<ConnResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [models, setModels] = useState<string[]>([]);
  const [showKey, setShowKey] = useState(false);
  const set = (patch: Partial<EngineConfig>) => {
    setConn(null);
    onChange({ ...cfg, ...patch }, remember);
  };
  const id = (n: string) => `${slot}-${n}`;

  return (
    <div className="form">
      <label htmlFor={id("kind")}>엔진 유형</label>
      <select
        id={id("kind")}
        className="input"
        value={cfg.kind}
        onChange={(e) => {
          const kind = e.target.value as EngineKind;
          setModels([]);
          set({ ...ENGINE_DEFAULTS[kind], apiKey: kind === "ollama" ? "" : cfg.apiKey });
        }}
      >
        {(Object.keys(KIND_LABEL) as EngineKind[]).map((k) => (
          <option key={k} value={k}>
            {KIND_LABEL[k]}
          </option>
        ))}
      </select>

      {cfg.kind === "ollama" && <OllamaHowto />}

      <label htmlFor={id("url")}>주소 (Base URL)</label>
      <input id={id("url")} className="input" value={cfg.baseUrl} onChange={(e) => set({ baseUrl: e.target.value.trim() })} spellCheck={false} />

      <label htmlFor={id("key")}>API Key {cfg.kind === "ollama" && <span className="muted small">(Ollama는 비워 두세요)</span>}</label>
      <div className="row">
        <input
          id={id("key")}
          className="input grow"
          type={showKey ? "text" : "password"}
          autoComplete="off"
          value={cfg.apiKey}
          placeholder={cfg.kind === "ollama" ? "필요 없음" : "sk-… / AIza…"}
          onChange={(e) => set({ apiKey: e.target.value.trim() })}
        />
        <button className="btn btn--ghost btn--small" onClick={() => setShowKey((v) => !v)} aria-label={showKey ? "Key 가리기" : "Key 보기"}>
          {showKey ? "숨기기" : "보기"}
        </button>
        <button
          className="btn btn--ghost btn--small"
          onClick={() => {
            clearKey(slot);
            set({ apiKey: "" });
          }}
        >
          Key 지우기
        </button>
      </div>
      <label className="check">
        <input type="checkbox" checked={remember} onChange={(e) => onChange(cfg, e.target.checked)} />
        이 브라우저에 Key 기억하기 <span className="muted small">(끄면 탭을 닫을 때 지워져요 · 공용 PC에서는 켜지 마세요{cfg.apiKey ? ` · 현재 ${maskKey(cfg.apiKey)}` : ""})</span>
      </label>

      <label htmlFor={id("model")}>모델명</label>
      <div className="row">
        <input id={id("model")} className="input grow" list={id("models")} value={cfg.model} onChange={(e) => set({ model: e.target.value.trim() })} spellCheck={false} />
        <datalist id={id("models")}>
          {models.map((m) => (
            <option key={m} value={m} />
          ))}
        </datalist>
        <button
          className="btn btn--ghost btn--small"
          onClick={async () => {
            try {
              setModels(await listModels(cfg, AbortSignal.timeout(8000)));
            } catch (e) {
              setConn({ status: "network", message: (e as Error).message });
            }
          }}
        >
          모델 목록 불러오기
        </button>
      </div>
      {models.length > 0 && (
        <div className="chips">
          {models.slice(0, 12).map((m) => (
            <button key={m} className={`chip ${m === cfg.model ? "chip--on" : ""}`} onClick={() => set({ model: m })}>
              {m}
            </button>
          ))}
        </div>
      )}

      <label htmlFor={id("temp")}>temperature</label>
      <input id={id("temp")} className="input input--short" type="number" step={0.1} min={0} max={2} value={cfg.temperature} onChange={(e) => set({ temperature: clamp(+e.target.value, 0, 2) })} />

      <div className="row">
        <button
          className="btn"
          disabled={testing}
          onClick={async () => {
            setTesting(true);
            setConn(await testConnection(cfg));
            setTesting(false);
          }}
        >
          {testing ? "확인 중…" : "연결 테스트"}
        </button>
        {conn && (
          <span className={`conn conn--${conn.status}`} role="status">
            {{ ok: "정상", network: "연결 실패/CORS 차단", auth: "인증 실패", model: "모델 없음", http: "오류" }[conn.status]} — {conn.message}
          </span>
        )}
      </div>
    </div>
  );
}

/** Ollama 를 골랐을 때만 보이는 준비 안내 (예전 랜딩의 '처음 쓰기 전에') */
function OllamaHowto() {
  return (
    <div className="banner banner--warn small howto-ollama">
      <div>
        <b>Ollama를 처음 쓰기 전에 (1회)</b>
        <ol>
          <li>
            <a href="https://ollama.com/download" target="_blank" rel="noopener noreferrer">
              Ollama
            </a>
            를 설치하고 터미널에서 <code>ollama pull qwen3.5:4b</code> (2b는 평가에서 기준 미달)
          </li>
          <li>
            배포 주소에서 쓸 때는 <code>OLLAMA_ORIGINS</code>에 이 사이트 주소(경로 제외)를 넣고 Ollama를 완전히 껐다 켜요. 자세한 방법은 README에 있어요.
          </li>
          <li>Ollama를 쓰면 질문이 이 PC 밖으로 나가지 않아요. 대신 CPU만 있는 PC에서는 답변 하나에 1~2분 걸릴 수 있어요.</li>
        </ol>
      </div>
    </div>
  );
}
