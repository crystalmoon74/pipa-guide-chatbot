// 한국어 법령용 간단 BM25.
// - 소문자화 후 한글·영문·숫자 덩어리로 자른다 ("제24조의2" 같은 조문 번호는 한 토큰으로 남는다)
// - 흔한 조사를 떼고, 한 글자 토큰과 불용어를 뺀다
// - 질문 토큰이 본문 토큰의 일부와 일치해도 센다 (예: "주민등록" → "주민등록번호")
// - 청크 ID는 검색하지 않는다 (본문만)

const JOSA = [
  "에서는", "으로는", "에게는", "이라는", "이라고", "에서", "으로", "에게", "께서", "부터", "까지", "처럼", "보다",
  "이나", "이며", "하고", "라는", "라고", "을", "를", "이", "가", "은", "는", "의", "에", "로", "와", "과", "도", "만", "나",
];

const STOP = new Set([
  "그리고", "그러나", "또는", "및", "등", "수", "것", "때", "경우", "어떤", "어떻게", "무엇", "뭐", "뭔가요", "있나요", "되나요",
  "하나요", "해야", "하려면", "해도", "되는", "있는", "없는", "알려줘", "알려", "주세요", "궁금", "우리", "회사", "제가",
  "저는", "업무", "관련", "대한", "대해", "해당", "다음", "각", "호", "항", "조", "이하", "같다", "한다", "있다", "아니", "필요",
  "the", "a", "of",
]);

/** 질의 확장용 동의어 (BM25 질의에만 붙는다) */
export const SYNONYMS: Record<string, string[]> = {
  cctv: ["영상정보처리기기", "고정형"],
  씨씨티비: ["영상정보처리기기"],
  주민번호: ["주민등록번호"],
  마케팅: ["홍보", "판매", "권유"],
  광고: ["홍보", "판매"],
  외주: ["위탁", "수탁자"],
  아웃소싱: ["위탁", "수탁자"],
  업체: ["수탁자", "제3자"],
  유출: ["유출등"],
  해킹: ["유출등"],
  삭제: ["파기"],
  폐기: ["파기"],
  퇴사자: ["파기", "보유기간"],
  탈퇴: ["파기"],
  처벌: ["벌칙", "징역", "벌금"],
  제재: ["과태료", "과징금", "벌칙"],
  벌금: ["벌칙", "벌금"],
  건강정보: ["민감정보", "건강"],
  암호화: ["암호화", "안전성"],
};

function stripJosa(tok: string): string {
  if (!/[가-힣]$/.test(tok)) return tok;
  for (const j of JOSA) {
    if (tok.length - j.length >= 2 && tok.endsWith(j)) return tok.slice(0, -j.length);
  }
  return tok;
}

export function tokenize(text: string): string[] {
  const raw = text.toLowerCase().match(/[0-9a-z가-힣]+/g) ?? [];
  const out: string[] = [];
  for (const r of raw) {
    const t = stripJosa(r);
    if (t.length < 2 || STOP.has(t)) continue;
    out.push(t);
  }
  return out;
}

export function expandQuery(tokens: string[]): string[] {
  const out = new Set(tokens);
  for (const t of tokens) for (const s of SYNONYMS[t] ?? []) out.add(s);
  return [...out];
}

export interface Bm25Index {
  docs: string[][];
  avgLen: number;
}

export function buildIndex(texts: string[]): Bm25Index {
  const docs = texts.map(tokenize);
  const avgLen = docs.reduce((s, d) => s + d.length, 0) / Math.max(docs.length, 1);
  return { docs, avgLen };
}

/** 문서별 BM25 점수 (질의 토큰이 문서 토큰의 일부이면 일치로 센다) */
export function bm25Scores(index: Bm25Index, queryTokens: string[], k1 = 1.2, b = 0.75): number[] {
  const N = index.docs.length;
  const terms = [...new Set(queryTokens)];
  const scores = new Array<number>(N).fill(0);
  for (const q of terms) {
    const tfs = index.docs.map((d) => d.filter((t) => t.includes(q)).length);
    const df = tfs.filter((x) => x > 0).length;
    if (df === 0) continue;
    const idf = Math.log(1 + (N - df + 0.5) / (df + 0.5));
    for (let i = 0; i < N; i++) {
      const tf = tfs[i];
      if (!tf) continue;
      const len = index.docs[i].length;
      scores[i] += idf * ((tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * len) / index.avgLen)));
    }
  }
  return scores;
}
