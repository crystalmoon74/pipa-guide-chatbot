"""원문 수집 스크립트.

국가법령정보센터에서 「개인정보 보호법」과 시행령 본문을, KISA 게시판에서
개인정보보호위원회 「개인정보 처리 통합 안내서(2025.7.)」 PDF를 내려받아
corpus/raw/ 아래에 텍스트로 저장한다.

사용법 (프로젝트 루트에서):
    python corpus/fetch_sources.py

필요 패키지: pypdf
raw/ 폴더는 저장소에 올리지 않는다 (.gitignore).
"""
from __future__ import annotations

import html
import json
import re
import urllib.parse
import urllib.request
from pathlib import Path

RAW = Path(__file__).parent / "raw"
UA = {"User-Agent": "Mozilla/5.0 (pipa-guide-chatbot corpus fetcher)"}

LAWS = {
    "law": "개인정보보호법",
    "dec": "개인정보보호법시행령",
}
GUIDE_URL = (
    "https://www.kisa.or.kr/post/fileDownload?menuSeq=2060301&postSeq=32&attachSeq=1&lang_type=KO"
)


def get(url: str) -> bytes:
    req = urllib.request.Request(url, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def html_to_text(t: str) -> str:
    t = re.sub(r"<script.*?</script>", "", t, flags=re.S)
    t = re.sub(r"<br\s*/?>", "\n", t)
    t = re.sub(r"</(p|div|li|tr)>", "\n", t)
    t = re.sub(r"<[^>]+>", "", t)
    t = html.unescape(t)
    t = re.sub(r"[ \t\xa0]+", " ", t)
    return re.sub(r"\n\s*\n+", "\n", t)


def fetch_law(key: str, name: str) -> dict:
    page = get("https://www.law.go.kr/" + urllib.parse.quote(f"법령/{name}")).decode("utf-8", "replace")
    pick = lambda n: re.search(rf'name="{n}" value="([^"]+)"', page).group(1)  # noqa: E731
    meta = {
        "lsiSeq": pick("lsiSeq"),
        "efYd": pick("efYd"),
        "ancYd": re.search(r'id="ancYd" value="([^"]+)"', page).group(1),
    }
    body = get(
        "https://www.law.go.kr/LSW/lsInfoR.do?"
        f"lsiSeq={meta['lsiSeq']}&chrClsCd=010202&urlMode=lsInfoP&efYd={meta['efYd']}&ancYnChk=0"
    ).decode("utf-8", "replace")
    (RAW / f"{key}.txt").write_text(html_to_text(body), encoding="utf-8")
    return meta


def fetch_guide() -> None:
    from pypdf import PdfReader  # 지연 임포트

    pdf = RAW / "guide.pdf"
    pdf.write_bytes(get(GUIDE_URL))
    reader = PdfReader(str(pdf))
    parts = [f"\n=== P{i + 1}\n" + (p.extract_text() or "") for i, p in enumerate(reader.pages)]
    (RAW / "guide.txt").write_text("".join(parts), encoding="utf-8")


def main() -> None:
    RAW.mkdir(exist_ok=True)
    meta = {k: fetch_law(k, n) for k, n in LAWS.items()}
    fetch_guide()
    (RAW / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    print(json.dumps(meta, ensure_ascii=False))


if __name__ == "__main__":
    main()
