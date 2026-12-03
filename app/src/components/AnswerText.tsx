// 답변 텍스트 렌더러. HTML 을 쓰지 않고(XSS 방지) 줄·목록·굵게·[ID] 칩만 처리한다.

import type { ReactNode } from "react";
import { findIds, resolveId } from "../core/judge.ts";
import type { Hit } from "../core/types.ts";

// [ID] 또는 [ID1, ID2] 처럼 대괄호 안에 ID 가 하나 이상 있는 묶음
const CITE_GROUP = /\[([^\[\]\n]{4,200})\]/g;

function inline(text: string, hits: Hit[], onCite: (h: Hit) => void, key: string): ReactNode[] {
  const out: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(CITE_GROUP)) {
    const ids = findIds(m[1]);
    if (!ids.length) continue; // ID 가 없는 대괄호는 그냥 글자로 둔다
    if (m.index! > last) out.push(...bold(text.slice(last, m.index), `${key}-t${i}`));
    const known = new Set(hits.map((h) => h.chunk.id));
    for (const id of ids) {
      const real = resolveId(id, known);
      const hit = real ? hits.find((h) => h.chunk.id === real) : undefined;
      out.push(
        hit ? (
          <button
            key={`${key}-c${i}`}
            className={`cite cite--${hit.chunk.sourceType}`}
            onClick={() => onCite(hit)}
            title={real === id ? `${hit.chunk.section} — 근거 보기` : `${hit.chunk.section} — 근거 보기 (답변에는 ${id}로 적혀 있어 맞춤)`}
          >
            {hit.chunk.id}
          </button>
        ) : (
          <span key={`${key}-c${i}`} className="cite cite--invalid" title="검색 결과에 없는 ID입니다">
            {id} ?
          </span>
        ),
      );
      i++;
    }
    last = m.index! + m[0].length;
  }
  if (last < text.length) out.push(...bold(text.slice(last), `${key}-t${i}`));
  return out;
}

function bold(s: string, key: string): ReactNode[] {
  return s.split(/\*\*(.+?)\*\*/g).map((p, i) => (i % 2 ? <strong key={`${key}-${i}`}>{p}</strong> : p));
}

export function AnswerText({ text, hits, onCite }: { text: string; hits: Hit[]; onCite: (h: Hit) => void }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const blocks: ReactNode[] = [];
  let list: ReactNode[] = [];
  const flush = (k: number) => {
    if (list.length) blocks.push(<ul key={`ul${k}`}>{list}</ul>);
    list = [];
  };
  lines.forEach((raw, k) => {
    const l = raw.replace(/^#{1,6}\s*/, "");
    const li = l.match(/^\s*(?:[-*•]|\d+[.)])\s+(.*)$/);
    if (li) {
      list.push(<li key={`li${k}`}>{inline(li[1], hits, onCite, `l${k}`)}</li>);
      return;
    }
    flush(k);
    if (l.trim()) blocks.push(<p key={`p${k}`}>{inline(l, hits, onCite, `p${k}`)}</p>);
  });
  flush(lines.length);
  return <div className="answer-text">{blocks}</div>;
}
