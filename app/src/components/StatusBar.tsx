import type { LoadProgress } from "../lib/embedder.ts";
import { engineLabel } from "../lib/pipeline.ts";
import { judgeEngine, type Settings } from "../lib/settings.ts";

export type EngineHealth =
  | { state: "checking" }
  | { state: "ok"; models: string[] }
  | { state: "down"; message: string }
  | { state: "nomodel"; models: string[] }
  | { state: "external" };

export type EmbedState = { state: "idle" } | { state: "loading"; p: LoadProgress | null } | { state: "ready"; fromCache: boolean } | { state: "error"; message: string };

export function StatusBar({
  settings,
  health,
  embed,
  onRetry,
  onSettings,
  onUseModel,
  onHome,
}: {
  settings: Settings;
  health: EngineHealth;
  embed: EmbedState;
  onRetry: () => void;
  onSettings: () => void;
  onUseModel: (m: string) => void;
  onHome: () => void;
}) {
  return (
    <header className="statusbar">
      <button className="brand" onClick={onHome} aria-label="처음 화면으로">
        <span className="brand__mark" aria-hidden>
          <svg width="16" height="18" viewBox="0 0 16 18">
            <path d="M4 8V5.5a4 4 0 0 1 8 0V8" fill="none" stroke="#04140d" strokeWidth="2.2" />
            <rect x="1" y="7.5" width="14" height="10" rx="2" fill="#04140d" />
            <circle cx="8" cy="12" r="1.6" fill="#00a86b" />
          </svg>
        </span>
        지킴이
      </button>
      <div className="status-pills">
        <Pill health={health} model={settings.gen.model} name={settings.gen.kind === "ollama" ? "Ollama" : "vLLM·API"} />
        <EmbedPill embed={embed} />
        <span className="pill pill--plain" title="답변 엔진 / 판정 엔진">
          답변 {engineLabel(settings.gen)} <span className="muted">· 판정 {settings.judgeSameAsGen ? "같은 엔진" : engineLabel(judgeEngine(settings))}</span>
        </span>
      </div>
      <button className="btn btn--ghost btn--small" onClick={onSettings} aria-label="엔진 설정">
        설정
      </button>

      {health.state === "down" && (
        <div className="banner banner--error banner--full" role="alert">
          <span>
            {health.message}
            {settings.gen.kind === "openai" && " Colab 런타임과 ngrok 터널이 켜져 있는지, 주소가 바뀌지 않았는지도 확인해 주세요."}
          </span>
          <button className="btn btn--small" onClick={onRetry}>
            다시 연결
          </button>
        </div>
      )}
      {health.state === "nomodel" && (
        <div className="banner banner--warn banner--full" role="alert">
          <span>
            {settings.gen.kind === "ollama" ? (
              <>
                Ollama는 켜져 있지만 <b>{settings.gen.model}</b> 모델이 없어요. 터미널에서 <code>ollama pull {settings.gen.model}</code> 를 실행하거나,
              </>
            ) : (
              <>
                엔진에 연결됐지만 <b>{settings.gen.model}</b> 모델이 없어요. 모델명을 확인하거나,
              </>
            )}
          </span>
          {health.models.slice(0, 3).map((m) => (
            <button key={m} className="btn btn--small" onClick={() => onUseModel(m)}>
              설치된 {m} 쓰기
            </button>
          ))}
          <button className="btn btn--ghost btn--small" onClick={onRetry}>
            다시 확인
          </button>
        </div>
      )}
    </header>
  );
}

function Pill({ health, model, name }: { health: EngineHealth; model: string; name: string }) {
  switch (health.state) {
    case "checking":
      return <span className="pill">{name} 확인 중</span>;
    case "ok":
      return <span className="pill pill--ok">{name} 연결 · {model}</span>;
    case "down":
      return <span className="pill pill--bad">{name} 연결 안 됨</span>;
    case "nomodel":
      return <span className="pill pill--warn">{name} 연결 · 모델 없음</span>;
    default:
      return <span className="pill pill--plain">외부 엔진</span>;
  }
}

function EmbedPill({ embed }: { embed: EmbedState }) {
  if (embed.state === "idle") return <span className="pill pill--plain">임베딩: 첫 질문 때 준비</span>;
  if (embed.state === "ready") return <span className="pill pill--ok">임베딩 준비됨{embed.fromCache ? " (캐시)" : ""}</span>;
  if (embed.state === "error") return <span className="pill pill--bad" title={embed.message}>임베딩 오류</span>;
  const pct = Math.round((embed.p?.overall ?? 0) * 100);
  return (
    <span className="pill pill--load" title={embed.p?.file}>
      {embed.p?.fromCache ? "캐시에서 읽는 중" : "모델 받는 중"} {pct}%
      <span className="bar" aria-hidden>
        <span style={{ width: `${pct}%` }} />
      </span>
    </span>
  );
}
