import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isLocalUrl, listModels, LlmError } from "./core/llm.ts";
import { Retriever } from "./core/retrieval.ts";
import type { VectorStore } from "./core/types.ts";
import { Landing } from "./components/Landing.tsx";
import { Mascot } from "./components/Mascot.tsx";
import { SettingsPanel } from "./components/SettingsPanel.tsx";
import { StatusBar, type EmbedState, type EngineHealth } from "./components/StatusBar.tsx";
import { TurnCard } from "./components/TurnCard.tsx";
import { loadEmbedder, type BrowserEmbedder } from "./lib/embedder.ts";
import { exportFeedback } from "./lib/feedback.ts";
import { judgeTurn, newTurn, runTurn, type Turn } from "./lib/pipeline.ts";
import { externalAck, judgeEngine, loadSettings, saveSettings, type Settings } from "./lib/settings.ts";

const EXAMPLES = [
  "개인정보를 동의 없이 수집할 수 있는 경우는?",
  "고객 개인정보가 유출되면 무엇을 해야 하나요?",
  "외부 업체에 고객 정보 처리를 맡기려면 뭘 해야 하나요?",
  "CCTV 영상을 다른 부서에 공유해도 되나요?",
  "내일 서울 날씨 어때?",
];

export default function App() {
  const [view, setView] = useState<"landing" | "chat">(() => {
    try {
      return sessionStorage.getItem("pipa.view") === "chat" ? "chat" : "landing";
    } catch {
      return "landing";
    }
  });
  const [store, setStore] = useState<VectorStore | null>(null);
  const [storeError, setStoreError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [health, setHealth] = useState<EngineHealth>({ state: "checking" });
  const [embed, setEmbed] = useState<EmbedState>({ state: "idle" });
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [input, setInput] = useState("");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem("pipa.view", view);
    } catch {
      /* 무시 */
    }
  }, [view]);

  // 벡터스토어 로드
  useEffect(() => {
    fetch(`${import.meta.env.BASE_URL}pipa-docs.json`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(setStore)
      .catch((e) => setStoreError(`자료 파일(pipa-docs.json)을 불러오지 못했어요: ${e.message}`));
  }, []);
  const retriever = useMemo(() => (store ? new Retriever(store.chunks) : null), [store]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    store?.chunks.forEach((x) => (c[x.sourceType] = (c[x.sourceType] ?? 0) + 1));
    return c;
  }, [store]);

  // 엔진 상태: Ollama(/api/tags)·OpenAI 호환(/models)은 모델 목록으로 연결·모델 여부를 확인. Gemini 는 확인하지 않는다
  const checkHealth = useCallback(async () => {
    if (settings.gen.kind === "gemini") return setHealth({ state: "external" });
    setHealth({ state: "checking" });
    try {
      const models = await listModels(settings.gen, AbortSignal.timeout(5000));
      setHealth(models.includes(settings.gen.model) ? { state: "ok", models } : { state: "nomodel", models });
    } catch (e) {
      // 모델 목록 API 가 없는 OpenAI 호환 서버는 연결 실패로 보지 않는다
      if (settings.gen.kind === "openai" && e instanceof LlmError && !["network", "auth", "timeout"].includes(e.kind)) return setHealth({ state: "external" });
      setHealth({
        state: "down",
        message:
          e instanceof LlmError
            ? e.message
            : "답변 엔진에 연결하지 못했어요. 엔진 설정의 주소를 확인한 뒤 다시 연결을 눌러 주세요.",
      });
    }
  }, [settings.gen]);
  useEffect(() => {
    checkHealth();
  }, [checkHealth]);

  const getEmbedder = useCallback((): Promise<BrowserEmbedder> => {
    setEmbed((s) => (s.state === "ready" ? s : { state: "loading", p: null }));
    return loadEmbedder((p) => setEmbed({ state: "loading", p })).then(
      (e) => {
        setEmbed({ state: "ready", fromCache: e.fromCache });
        return e;
      },
      (err) => {
        setEmbed({ state: "error", message: err.message });
        throw err;
      },
    );
  }, []);

  const patchTurn = (id: string) => (p: (t: Turn) => Turn) => setTurns((ts) => ts.map((t) => (t.id === id ? p(t) : t)));

  const ask = async (q: string) => {
    const question = q.trim();
    if (!question || busy || !retriever) return;
    // 기본 엔진(vLLM)도 외부 서버라, 탭마다 첫 질문을 보내기 전에 한 번 확인을 받는다
    const external = !isLocalUrl(settings.gen.baseUrl) || !isLocalUrl(judgeEngine(settings).baseUrl);
    if (external && !externalAck.get()) {
      const ok = window.confirm(
        `질문과 검색된 근거 자료가 외부 엔진(${settings.gen.baseUrl})으로 전송됩니다.
실명·연락처 같은 실제 개인정보는 입력하지 마세요.
계속할까요?`,
      );
      if (!ok) return;
      externalAck.set();
    }
    setInput("");
    const turn = newTurn(question, settings);
    setTurns((ts) => [...ts, turn]);
    setBusy(true);
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      await runTurn({ turn, settings, getEmbedder, retriever, signal: ctrl.signal, update: patchTurn(turn.id) });
    } finally {
      setBusy(false);
      abortRef.current = null;
    }
  };

  const rejudge = async (t: Turn) => {
    if (!t.retrieval) return;
    await judgeTurn({ question: t.question, retrieval: t.retrieval, answer: t.answer, settings, update: patchTurn(t.id) });
  };

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [turns.length, turns.at(-1)?.answer.length]);

  const updateSettings = (s: Settings) => {
    setSettings(s);
    saveSettings(s);
  };

  return (
    <div className="app">
      <StatusBar
        settings={settings}
        health={health}
        embed={embed}
        onRetry={checkHealth}
        onSettings={() => setSettingsOpen(true)}
        onUseModel={(m) => updateSettings({ ...settings, gen: { ...settings.gen, model: m } })}
        onHome={() => setView("landing")}
      />
      {storeError && (
        <div className="banner banner--error" role="alert">
          {storeError}
        </div>
      )}

      {view === "landing" ? (
        <Landing onStart={() => setView("chat")} chunkCount={store?.chunks.length ?? 0} counts={counts} />
      ) : (
        <main className="chat">
          {turns.length === 0 && (
            <div className="empty">
              <Mascot mood="happy" size={110} />
              <h2>무엇이 궁금하세요?</h2>
              <p className="muted">업무 상황을 편하게 적어 주세요. 근거 조문과 함께 답해 드릴게요.</p>
            </div>
          )}
          {turns.map((t) => (
            <TurnCard
              key={t.id}
              turn={t}
              busy={busy}
              onStop={() => abortRef.current?.abort()}
              onRejudge={() => rejudge(t)}
              onRetry={() => ask(t.question)}
              onOpenSettings={() => setSettingsOpen(true)}
            />
          ))}
          <div ref={endRef} />
        </main>
      )}

      {view === "chat" && (
        <footer className="composer">
          <div className="examples" aria-label="예시 질문">
            {EXAMPLES.map((e) => (
              <button key={e} className="chip chip--example" disabled={busy} onClick={() => ask(e)}>
                {e}
              </button>
            ))}
          </div>
          <form
            className="composer__form"
            onSubmit={(e) => {
              e.preventDefault();
              ask(input);
            }}
          >
            <textarea
              className="input composer__input"
              rows={2}
              maxLength={500}
              placeholder="예) 이벤트 응모자 연락처를 마케팅에 써도 되나요?"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  ask(input);
                }
              }}
              aria-label="질문 입력"
            />
            {busy ? (
              <button type="button" className="btn btn--stop" onClick={() => abortRef.current?.abort()}>
                중지
              </button>
            ) : (
              <button type="submit" className="btn btn--primary" disabled={!input.trim() || !retriever}>
                보내기
              </button>
            )}
          </form>
          <p className="composer__warn">
            실명·연락처·주민등록번호 등 <b>실제 개인정보는 입력하지 마세요.</b> 답변은 법률 자문이 아니에요.
            <button className="link-btn" onClick={exportFeedback}>
              피드백 내보내기
            </button>
          </p>
        </footer>
      )}

      {settingsOpen && <SettingsPanel value={settings} onSave={updateSettings} onClose={() => setSettingsOpen(false)} />}
    </div>
  );
}
