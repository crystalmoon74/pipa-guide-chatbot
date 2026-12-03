"""청크 생성 스크립트.

corpus/raw/ 의 원문 텍스트(fetch_sources.py 결과)를 읽어 사실 단위 청크를 만들고
app/public/chunks.json 으로 저장한다.

규칙 (PRD §5.3~5.4)
- 법률·시행령: 항(①②…) 단위로 자르고, 본문 앞에 "법령명 제N조(제목) 제k항:"을 붙인다.
  120자 미만이면 같은 조의 다음 항과 합친다(P1_2). 너무 길면 호 묶음으로 나눈다(-H1_4).
  <개정 …> 같은 연혁 표기와 "삭제" 항·호는 뺀다. 원문 문장은 고치지 않는다.
- 안내서: 지정한 쪽의 시작·끝 문구 사이를 그대로 잘라 쓴다(요약·해석 추가 없음).

사용법 (프로젝트 루트에서):
    python corpus/build_chunks.py
"""
from __future__ import annotations

import json
import re
import urllib.parse
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "corpus" / "raw"
OUT = ROOT / "app" / "public" / "chunks.json"
RETRIEVED_AT = "2026-12-03"

LAW_META = {
    "law": {
        "name": "개인정보 보호법",
        "slug": "개인정보보호법",
        "prefix": "PIPA",
        "sourceType": "law",
        "effectiveDate": "2026-09-11",
    },
    "dec": {
        "name": "개인정보 보호법 시행령",
        "slug": "개인정보보호법시행령",
        "prefix": "PIPD",
        "sourceType": "decree",
        "effectiveDate": "2026-11-10",
    },
}

# 조문별로 넣을 항 번호 (None = 전부)
LAW_PICK: dict[str, list[int] | None] = {
    "제2조": None,
    "제15조": None,
    "제17조": None,
    "제18조": [1, 2],
    "제21조": None,
    "제22조": [1, 3, 5],
    "제23조": None,
    "제24조": [1, 3],
    "제24조의2": None,
    "제25조": [1, 2, 4],
    "제26조": None,
    "제29조": None,
    "제34조": None,
    "제35조": [1, 3],
    "제64조의2": [1],
    "제71조": None,
    "제72조": None,
    "제73조": None,
    "제75조": None,
}
DEC_PICK: dict[str, list[int] | None] = {
    "제16조": None,
    "제17조": [1, 2],
    "제18조": None,
    "제19조": None,
    "제21조의2": None,
    "제24조": [1],
    "제28조": None,
    "제30조": [1],
    "제39조": None,
    "제40조": None,
}

CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮⑯⑰⑱⑲⑳"
MAX_LEN = 650
MIN_LEN = 120


def clean(line: str) -> str:
    line = re.sub(r"<(개정|신설|전문개정|타법개정|본조신설)[^>]*>", "", line)
    line = re.sub(r"\[(본조신설|전문개정|제목개정|종전|시행일)[^\]]*\]", "", line)
    line = re.sub(r"\[[^\]]*이동[^\]]*\]", "", line)
    return re.sub(r"\s+", " ", line).strip()


def is_deleted(line: str) -> bool:
    return bool(re.match(rf"^([{CIRCLED}]|\d+(의\d+)?\.)\s*삭제\b", line))


def parse_articles(path: Path) -> dict:
    lines = [l.strip() for l in path.read_text(encoding="utf-8").split("\n")]
    chapter = ""
    arts: dict = {}
    cur = None
    for l in lines:
        m_ch = re.match(r"^(제\d+장(의\d+)?)\s+(.+)$", l)
        if m_ch and len(l) < 60:
            chapter = clean(f"{m_ch.group(1)} {m_ch.group(3)}")
            continue
        m = re.match(r"^(제\d+조(?:의\d+)?)\((.*?)\)\s*(.*)$", l)
        if m:
            if m.group(1) == "제1조" and m.group(2) == "시행일":
                break  # 부칙 시작
            cur = m.group(1)
            arts[cur] = {"title": m.group(2), "chapter": chapter, "lines": [m.group(3)]}
            continue
        if cur and l and "href=" not in l and "src=" not in l:
            arts[cur]["lines"].append(l)
    return arts


def split_paragraphs(lines: list[str]) -> list[tuple[int, list[str]]]:
    """항 단위로 묶는다. 항 기호가 없으면 0번 항 하나."""
    paras: list[tuple[int, list[str]]] = []
    for raw in lines:
        l = clean(raw)
        if not l or is_deleted(l):
            continue
        if l[0] in CIRCLED:
            paras.append((CIRCLED.index(l[0]) + 1, [l[1:].strip()]))
        elif not paras:
            paras.append((0, [l]))
        else:
            paras[-1][1].append(l)
    return paras


def ho_groups(body: list[str], limit: int) -> list[tuple[str, list[str]]]:
    """호(1. 2. …) 묶음으로 나눈다. 첫 줄(본문)은 각 묶음 앞에 반복."""
    head, items = body[0], body[1:]
    groups: list[list[str]] = [[]]
    for it in items:
        cand = groups[-1] + [it]
        if groups[-1] and len(head) + sum(len(x) for x in cand) > limit and re.match(r"^\d+(의\d+)?\.", it):
            groups.append([it])
        else:
            groups[-1] = cand
    # 마지막 묶음이 너무 짧으면 앞 묶음에 붙인다
    if len(groups) > 1 and len(head) + sum(len(x) for x in groups[-1]) < MIN_LEN * 1.5:
        tail = groups.pop()
        groups[-1] = groups[-1] + tail
    out = []
    for g in groups:
        nums = [re.match(r"^(\d+(?:의\d+)?)\.", x) for x in g]
        nums = [n.group(1) for n in nums if n]
        tag = f"H{nums[0]}_{nums[-1]}".replace("의", "-") if nums else "H"
        out.append((tag, [head] + g))
    return out


def law_chunks(key: str, picks: dict) -> list[dict]:
    meta = LAW_META[key]
    arts = parse_articles(RAW / f"{key}.txt")
    chunks: list[dict] = []
    for art, want in picks.items():
        a = arts[art]
        num = art.replace("제", "").replace("조", "").replace("의", "_")
        url = "https://www.law.go.kr/" + urllib.parse.quote(f"법령/{meta['slug']}/{art}")
        section = " > ".join(x for x in [meta["name"], a["chapter"], f"{art}({a['title']})"] if x)
        paras = [(n, b) for n, b in split_paragraphs(a["lines"]) if want is None or n in want or n == 0]

        # 짧은 항은 다음 항과 합친다
        merged: list[tuple[list[int], list[str]]] = []
        for n, b in paras:
            if merged and len(" ".join(merged[-1][1])) < MIN_LEN:
                merged[-1] = (merged[-1][0] + [n], merged[-1][1] + [f"{CIRCLED[n - 1]} " + b[0]] + b[1:])
            else:
                merged.append(([n], b))
        # 마지막 항이 짧으면 앞 항에 붙인다
        if len(merged) > 1 and len(" ".join(merged[-1][1])) < MIN_LEN:
            (pn, pb), (ln, lb) = merged[-2], merged[-1]
            merged[-2:] = [(pn + ln, pb + [f"{CIRCLED[ln[0] - 1]} " + lb[0]] + lb[1:])]

        for nums, body in merged:
            p_tag = "P" + "_".join(str(n) for n in nums) if nums != [0] else "P0"
            p_label = (
                f" 제{nums[0]}항" if len(nums) == 1 and nums[0] else (f" 제{nums[0]}~{nums[-1]}항" if nums != [0] else "")
            )
            prefix = f"{meta['name']} {art}({a['title']}){p_label}: "
            full = " ".join(body)
            pieces = [("", body)] if len(full) <= MAX_LEN else ho_groups(body, MAX_LEN)
            for h_tag, part in pieces:
                cid = f"{meta['prefix']}-A{num}-{p_tag}" + (f"-{h_tag}" if h_tag else "")
                chunks.append(
                    {
                        "id": cid,
                        "text": prefix + " ".join(part),
                        "url": url,
                        "section": section,
                        "sourceType": meta["sourceType"],
                        "law": meta["name"],
                        "effectiveDate": meta["effectiveDate"],
                        "retrievedAt": RETRIEVED_AT,
                    }
                )
    return chunks


# ── 안내서 ─────────────────────────────────────────────
GUIDE = {
    "name": "개인정보 처리 통합 안내서(2025.7.)",
    "url": "https://www.kisa.or.kr/2060301/form?postSeq=32&lang_type=KO",
    "published": "2025-07",
}
# (id 순번, PDF 쪽, 인쇄 쪽, 섹션, 시작 문구, 끝 문구)
GUIDE_PICK = [
    (1, 24, 22, "Ⅱ. 개인정보의 수집･이용과 제공 > 1. 개인정보의 수집･이용(법 제15조) > 개요",
     "개인정보 ‘수집’이란", "개인정보처리자가 직접 \n정보를 생성하는 경우"),
    (2, 24, 22, "Ⅱ. 개인정보의 수집･이용과 제공 > 1. 개인정보의 수집･이용(법 제15조) > 개요",
     "개인정보처리자가 정보주체의 개인정보를 수집하여 이용하려는 때에는", "개인정보의 수집･이용이 가능하도록 일원화하였다."),
    (3, 106, 104, "Ⅲ. 개인정보의 파기(법 제21조) > 개요",
     "개인정보처리자는 보유기간의 경과,", "개인정보를 안전하게 보호하려는 것이다."),
    (4, 107, 105, "Ⅲ. 개인정보의 파기(법 제21조) > 파기의무의 발생",
     "∙ (목적 달성)", "개별･구체적인 상황에 따라 처리 목적 달성여부를 판단해야 한다."),
    (5, 107, 105, "Ⅲ. 개인정보의 파기(법 제21조) > 안전성 확보조치 기준 제13조(개인정보의 파기)",
     "개인정보의 안전성 확보조치 기준 제13조(개인정보의 파기)", "마스킹, 구멍 뚫기 등으로 삭제 "),
    (6, 116, 114, "Ⅳ. 동의를 받는 방법(법 제22조) > 개요",
     "2023년 법 개정을 통해 종전 법 제39조의3에서", "자유로운 의사에 \n따라 이루어지도록 구체화하였다."),
    (7, 158, 156, "Ⅴ. 특별한 보호 > 4. 주민등록번호 처리의 제한(법 제24조의2) > 주요 내용",
     "개인정보처리자는 법률･대통령령･국회규칙", "구체적으로 정하고 있는 경우를 말한다."),
    (8, 158, 156, "Ⅴ. 특별한 보호 > 4. 주민등록번호 처리의 제한(법 제24조의2) > 주요 내용",
     "제24조의2 제1항 각 호에서 정하는 예외사유에 해당하지 않는 한", "처리하는 것이 금지된다. "),
    (9, 159, 157, "Ⅴ. 특별한 보호 > 4. 주민등록번호 처리의 제한(법 제24조의2) > 주요 내용",
     "⚫정보주체의 동의는 요구되지 않으므로", "(법 제24조의2 제3항)"),
    (10, 164, 162, "Ⅵ. 업무위탁에 따른 개인정보의 처리 제한(법 제26조) > 개요",
     "업무위탁은 현대사회의 분업화", "위탁자의 동의를 받도록 함"),
    (11, 166, 164, "Ⅵ. 업무위탁에 따른 개인정보의 처리 제한(법 제26조) > 업무 위탁의 개념",
     "개인정보 처리 업무의 위탁이란", "2016도13263 판결)"),
    (12, 165, 163, "Ⅵ. 업무위탁에 따른 개인정보의 처리 제한(법 제26조) > 2023년 법 개정 주요내용",
     "∙ (수탁자 제재규정 신설)", "제76조(과태료) "),
]


def guide_chunks() -> list[dict]:
    t = (RAW / "guide.txt").read_text(encoding="utf-8")
    parts = re.split(r"\n=== P(\d+)\n", t)
    pages = {int(parts[i]): parts[i + 1] for i in range(1, len(parts), 2)}
    out = []
    for seq, pdf_p, print_p, sec, start, end in GUIDE_PICK:
        page = pages[pdf_p]
        s = page.index(start)
        e = page.index(end, s) + len(end)
        body = page[s:e]
        # PDF 줄바꿈: 줄 끝 공백이 있으면 띄어쓰기, 없으면 단어 중간이므로 붙인다
        body = re.sub(r" \n", " ", body).replace("\n", "")
        body = re.sub(r"\s+", " ", body).strip()
        out.append(
            {
                "id": f"PIPC-GUIDE-{seq:02d}",
                "text": f"개인정보보호위원회 「{GUIDE['name']}」 {sec.split(' > ')[0]}: {body}",
                "url": GUIDE["url"],
                "section": f"{GUIDE['name']} > {sec} (p.{print_p})",
                "sourceType": "guide",
                "law": "개인정보 처리 통합 안내서",
                "effectiveDate": GUIDE["published"],
                "retrievedAt": RETRIEVED_AT,
            }
        )
    return out


def main() -> None:
    chunks = law_chunks("law", LAW_PICK) + law_chunks("dec", DEC_PICK) + guide_chunks()
    ids = [c["id"] for c in chunks]
    dup = {i for i in ids if ids.count(i) > 1}
    assert not dup, f"중복 ID: {dup}"
    short = [c["id"] for c in chunks if len(c["text"]) < MIN_LEN]
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(chunks, ensure_ascii=False, indent=1), encoding="utf-8")
    by = {}
    for c in chunks:
        by[c["sourceType"]] = by.get(c["sourceType"], 0) + 1
    print(f"청크 {len(chunks)}개 {by} → {OUT}")
    if short:
        print("120자 미만:", short)


if __name__ == "__main__":
    main()
