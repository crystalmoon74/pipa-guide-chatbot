import { useState } from "react";
import type { Hit } from "../core/types.ts";
import type { StepKey, Turn } from "../lib/pipeline.ts";
import { upsertFeedback, type FeedbackRecord } from "../lib/feedback.ts";
import { AnswerText } from "./AnswerText.tsx";
import { Mascot } from "./Mascot.tsx";
import { CopyButton, Modal } from "./Modal.tsx";

const SOURCE = { law: "법률", decree: "시행령", guide: "안내서" } as const;
const STEPS: [StepKey, string][] = [
  ["embed", "질문 이해"],
  ["search", "자료 찾기"],
  ["generate", "답변 쓰기"],
  ["judge", "근거 확인"],
];

export function TurnCard({
  turn,
  busy,
  onStop,
  onRejudge,
  onRetry,
  onOpenSettings,
}: {
  turn: Turn;
  busy: boolean;
  onStop: () => void;
  onRejudge: () => void;
  onRetry: () => void;
  onOpenSettings: () => void;
}) {
  const [evidence, setEvidence] = useState<Hit | null>(null);
  const [judgeOpen, setJudgeOpen] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const hits = turn.retrieval?.hits ?? [];
  const citedSet = new Set(turn.citation?.valid ?? []);
  const shown = showAll ? hits : hits.filter((h) => citedSet.has(h.chunk.id)).concat(citedSet.size ? [] : hits.slice(0, 5));
  const generating = turn.steps.generate === "run";
  const mood = turn.answerError ? "oops" : generating || turn.steps.embed === "run" || turn.steps.search === "run" ? "think" : "happy";

  return (
    <article className="turn">
      <div className="bubble bubble--user">
        <span className="bubble__who">나</span>
        <p>{turn.question}</p>
      </div>

      <div className="turn__bot">
        <div className="turn__avatar">
          <Mascot mood={mood} size={52} />
        </div>
        <div className="bubble bubble--bot">
          <ol className="steps" aria-label="진행 단계">
            {STEPS.map(([k, label]) => (
              <li key={k} className={`step step--${turn.steps[k]}`}>
                <span className="step__dot" aria-hidden />
                {label}
              </li>
            ))}
          </ol>

          {turn.retrieval?.weak && (
            <div className="banner banner--warn" role="status">
              <b>약한 근거</b> — 가장 비슷한 자료의 유사도가 {turn.retrieval.topCosine.toFixed(2)}로 낮아요. 자료 범위 밖 질문일 수 있어요.
            </div>
          )}

          {turn.answer ? (
            <AnswerText text={turn.answer} hits={hits} onCite={setEvidence} />
          ) : (
            !turn.answerError && !turn.stopped && <p className="muted typing">지킴이가 자료를 살펴보는 중이에요<span>.</span><span>.</span><span>.</span></p>
          )}
          {generating && (
            <button className="btn btn--ghost btn--small" onClick={onStop}>
              그만 쓰기
            </button>
          )}
          {turn.stopped && <p className="muted small">중지했어요. 여기까지 받은 답변이에요.</p>}
          {turn.answerError && (
            <div className="banner banner--error" role="alert">
              <p>{turn.answerError}</p>
              <div className="row">
                <button className="btn btn--small" onClick={onRetry} disabled={busy}>
                  다시 시도
                </button>
                <button className="btn btn--ghost btn--small" onClick={onOpenSettings}>
                  엔진 설정 열기
                </button>
              </div>
            </div>
          )}

          {hits.length > 0 && (
            <section className="sources" aria-label="출처">
              <div className="sources__head">
                <span>{citedSet.size ? `답변에 인용된 자료 ${citedSet.size}개` : "검색된 자료"}</span>
                <button className="link-btn" onClick={() => setShowAll((v) => !v)}>
                  {showAll ? "접기" : `검색된 ${hits.length}개 모두 보기`}
                </button>
              </div>
              <div className="chips">
                {shown.map((h) => (
                  <button key={h.chunk.id} className={`chip chip--${h.chunk.sourceType}`} onClick={() => setEvidence(h)}>
                    <span className="chip__type">{SOURCE[h.chunk.sourceType]}</span>
                    <span className="chip__id">{h.chunk.id}</span>
                    <span className="chip__meta">
                      {h.method === "vector" ? "의미" : "키워드"} · {h.score.toFixed(2)}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          )}

          {(turn.steps.judge !== "wait" && turn.steps.judge !== "skip") && (
            <JudgeStrip turn={turn} onOpen={() => setJudgeOpen(true)} onRejudge={onRejudge} />
          )}

          {(turn.steps.generate === "done" || turn.stopped) && turn.answer && <FeedbackBox turn={turn} />}

          <p className="engine-note">
            답변: {turn.engineLabel} · 판정: {turn.judgeLabel}
          </p>
        </div>
      </div>

      {evidence && <EvidenceModal hit={evidence} onClose={() => setEvidence(null)} />}
      {judgeOpen && <JudgeModal turn={turn} onClose={() => setJudgeOpen(false)} />}
    </article>
  );
}

function JudgeStrip({ turn, onOpen, onRejudge }: { turn: Turn; onOpen: () => void; onRejudge: () => void }) {
  const j = turn.judge;
  const c = turn.citation;
  return (
    <section className="judge" aria-label="근거 확인 (자동 판정)">
      <div className="judge__label">
        <b>근거 확인</b> <span className="muted small">AI 자동 판정 · 출처가 있는 답인지 확인해요</span>
      </div>
      {turn.steps.judge === "run" && <p className="muted small">판정 중…</p>}
      {j && (
        <div className="judge__row">
          <span className={`score score--${j.score >= 80 ? "good" : j.score >= 50 ? "mid" : "low"}`}>{j.score}점</span>
          <Flag ok={j.grounded} yes="자료 기반" no="자료 밖 내용 섞임" />
          <Flag ok={j.noHalluc} yes="지어낸 내용 없음" no="지어낸 내용 의심" />
          <Flag ok={j.cited} yes="[ID] 인용" no="[ID] 인용 없음" />
          {j.refusal && <span className="flag flag--info">자료 없음 안내</span>}
          <button className="link-btn" onClick={onOpen}>
            상세 보기
          </button>
        </div>
      )}
      {j && <p className="judge__comment">“{j.comment}”</p>}
      {turn.judgeError && (
        <div className="banner banner--error small" role="alert">
          judgeError: {turn.judgeError} — 답변은 그대로예요.
          <button className="btn btn--tiny" onClick={onRejudge}>
            다시 판정
          </button>
          <button className="link-btn" onClick={onOpen}>
            상세
          </button>
        </div>
      )}
      {c && c.cited.length > 0 && (
        <p className="small muted">
          인용 대조(코드 계산): 인용한 {c.cited.length}개 중 {c.cited.length - c.invalid.length}개가 실제 검색 결과에 있어요
          {c.corrected?.length > 0 && <> (번호를 덧붙여 쓴 {c.corrected.length}개는 검색 결과 ID로 맞춤)</>}
          {c.invalid.length > 0 && <b className="danger"> · 없는 ID: {c.invalid.join(", ")}</b>}
        </p>
      )}
    </section>
  );
}

const Flag = ({ ok, yes, no }: { ok: boolean; yes: string; no: string }) => (
  <span className={`flag flag--${ok ? "ok" : "no"}`}>{ok ? yes : no}</span>
);

function FeedbackBox({ turn }: { turn: Turn }) {
  const [vote, setVote] = useState<"up" | "down" | null>(null);
  const [memo, setMemo] = useState("");
  const [saved, setSaved] = useState(false);
  const save = (v: "up" | "down" | null, m: string) => {
    const rec: FeedbackRecord = {
      id: turn.id,
      at: new Date().toISOString(),
      question: turn.question,
      answer: turn.answer,
      citedIds: turn.citation?.cited ?? [],
      engine: turn.engineLabel,
      judgeEngine: turn.judgeLabel,
      judge: turn.judge ?? null,
      judgeError: turn.judgeError ?? null,
      vote: v,
      memo: m,
    };
    upsertFeedback(rec);
    setSaved(true);
  };
  return (
    <section className="feedback" aria-label="도움 정도 (사람 평가)">
      <div className="judge__label">
        <b>도움이 됐나요?</b> <span className="muted small">사람 평가 · 답변이 읽기 쉽고 쓸모 있었는지</span>
      </div>
      <div className="row">
        <button className={`vote ${vote === "up" ? "vote--on" : ""}`} aria-pressed={vote === "up"} onClick={() => { setVote("up"); save("up", memo); }}>
          도움돼요
        </button>
        <button className={`vote ${vote === "down" ? "vote--on" : ""}`} aria-pressed={vote === "down"} onClick={() => { setVote("down"); save("down", memo); }}>
          아쉬워요
        </button>
        <input
          className="input input--memo"
          placeholder="한 줄 메모 (선택)"
          value={memo}
          maxLength={200}
          onChange={(e) => { setMemo(e.target.value); setSaved(false); }}
          onBlur={() => (vote || memo) && save(vote, memo)}
        />
        {saved && <span className="small muted">이 브라우저에 저장됨 ✓</span>}
      </div>
    </section>
  );
}

function EvidenceModal({ hit, onClose }: { hit: Hit; onClose: () => void }) {
  const c = hit.chunk;
  return (
    <Modal title="근거 자료 보기" onClose={onClose}>
      <div className="evidence">
        <div className="chips">
          <span className={`chip chip--${c.sourceType}`}>
            <span className="chip__type">{SOURCE[c.sourceType]}</span>
            <span className="chip__id">{c.id}</span>
          </span>
        </div>
        <p className="small muted">{c.section}</p>
        <blockquote>{c.text}</blockquote>
        <dl className="meta">
          <dt>검색 방식</dt>
          <dd>{hit.method === "vector" ? "의미 검색(벡터 코사인)" : "키워드 검색(BM25, 최댓값 대비)"} · 점수 {hit.score.toFixed(4)} · {hit.rank}위</dd>
          <dt>{c.sourceType === "guide" ? "발행" : "시행일"}</dt>
          <dd>{c.effectiveDate}</dd>
          <dt>수집일</dt>
          <dd>{c.retrievedAt}</dd>
        </dl>
        <a className="btn" href={c.url} target="_blank" rel="noopener noreferrer">
          원문 열기 ({new URL(c.url).hostname})
        </a>
        {c.sourceType === "guide" && <p className="small muted">안내서는 법 조문이 아니라 개인정보보호위원회의 해석·실무 참고 자료예요. 원문은 게시물의 첨부 PDF에서 쪽수로 찾을 수 있어요.</p>}
      </div>
    </Modal>
  );
}

function JudgeModal({ turn, onClose }: { turn: Turn; onClose: () => void }) {
  const input = turn.judgeInput ?? "";
  const json = turn.judge ? JSON.stringify(turn.judge, null, 2) : turn.judgeRaw || "(판정 결과 없음)";
  return (
    <Modal title="판정 상세" onClose={onClose} wide>
      <p className="small muted">판정 엔진: {turn.judgeLabel}. 답변과 같은 모델이 판정하면 독립 평가가 아니에요 — 출처를 직접 열어 확인하세요.</p>
      {turn.judgeError && <p className="danger">judgeError: {turn.judgeError}</p>}
      <div className="row space">
        <h3>판정 JSON</h3>
        <CopyButton text={json} />
      </div>
      <pre className="code">{json}</pre>
      <div className="row space">
        <h3>판정 입력 (질문 · 검색 근거 청크와 순서 · 답변)</h3>
        <CopyButton text={input} />
      </div>
      <pre className="code code--tall">{input}</pre>
    </Modal>
  );
}
