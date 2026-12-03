import { Mascot } from "./Mascot.tsx";

export function Landing({ onStart, chunkCount, counts }: { onStart: () => void; chunkCount: number; counts: Record<string, number> }) {
  return (
    <main className="landing">
      <section className="hero">
        <div className="hero__text">
          <p className="hero__label">
            <span>개인정보 보호법 안내 · 사내용</span>
            <span>법률 · 시행령 · 안내서</span>
          </p>
          <h1>안녕하세요, 저는 지킴이예요</h1>
          <p className="lead">
            “고객 정보를 이렇게 써도 될까?” 싶을 때 물어보세요. 개인정보 보호법 조문을 찾아 <b>어떤 조문을 근거로 했는지</b> 함께 보여 드려요.
          </p>
          <button className="btn btn--primary btn--big" onClick={onStart}>
            지킴이에게 물어보기 →
          </button>
        </div>
        <div className="hero__mascot">
          <Mascot mood="happy" size={200} />
          <span className="hero__rx" aria-hidden>
            {chunkCount}개 근거 조각
          </span>
        </div>
      </section>

      <section className="cards">
        <div className="card card--mint">
          <h2><span className="card__no" aria-hidden>1</span>이 자료로 답해요</h2>
          <ul>
            <li>
              「개인정보 보호법」 <b>2026. 9. 11. 시행</b> 본문 (벌칙·과태료 포함) · {counts.law ?? 0}개 조각
            </li>
            <li>
              「개인정보 보호법 시행령」 <b>2026. 11. 10. 시행</b> · {counts.decree ?? 0}개 조각
            </li>
            <li>
              개인정보보호위원회 「개인정보 처리 통합 안내서」 <b>2025. 7.</b> · {counts.guide ?? 0}개 조각
            </li>
          </ul>
          <p className="small muted">모두 로그인 없이 열리는 공개 원문이에요 (국가법령정보센터 · 한국인터넷진흥원 게시판). 수집일 2026-12-03, 총 {chunkCount}개 조각.</p>
        </div>
        <div className="card card--peach">
          <h2><span className="card__no" aria-hidden>2</span>이런 건 답하지 않아요</h2>
          <ul>
            <li>다른 법령(정보통신망법·신용정보법·근로기준법 등)과 사내 규정</li>
            <li>“이 업무는 위법이다/아니다” 같은 <b>확정 판단</b></li>
            <li>실제 과징금·과태료 처분 수위 예측 (조문의 상한만 알려 드려요)</li>
            <li>날씨·잡담 같은 개인정보 보호법 밖 질문</li>
          </ul>
          <p className="small muted">자료에 답이 없으면 “찾지 못했습니다”라고 솔직하게 말해요.</p>
        </div>
        <div className="card card--lavender">
          <h2><span className="card__no" aria-hidden>3</span>답을 이렇게 확인하세요</h2>
          <ul>
            <li>
              답변 속 <span className="cite cite--law">PIPA-A15-P1</span> 같은 칩을 누르면 근거 조문이 열려요
            </li>
            <li>약한 근거 배지가 보이면 자료 범위 밖일 수 있어요</li>
            <li>근거 확인 점수는 AI 자동 판정, 도움돼요·아쉬워요는 사람 평가예요 — 둘은 달라요</li>
          </ul>
        </div>
        <div className="card card--butter">
          <h2><span className="card__no" aria-hidden>!</span>꼭 읽어 주세요</h2>
          <p>
            지킴이는 <b>법률 자문이 아니에요.</b> 관련 조문과 요건을 정리해 드릴 뿐, 최종 판단은 <b>개인정보보호 담당 부서</b>에 확인하세요.
          </p>
          <p>
            질문에 <b>실명·연락처·주민등록번호 같은 실제 개인정보를 넣지 마세요.</b> 기본 설정에서는 질문이 이 PC의 Ollama로만 가지만, 외부 엔진을 고르면 그 서비스로 전송돼요.
          </p>
        </div>
      </section>

      <section className="howto card">
        <h2>처음 쓰기 전에 (1회)</h2>
        <ol>
          <li>
            <a href="https://ollama.com/download" target="_blank" rel="noopener noreferrer">
              Ollama
            </a>
            를 설치하고 터미널에서 <code>ollama pull qwen3.5:2b</code>
          </li>
          <li>
            배포 주소에서 쓸 때는 <code>OLLAMA_ORIGINS</code>에 이 사이트 주소(경로 제외)를 넣고 Ollama를 다시 켜요. 자세한 방법은 README에 있어요.
          </li>
          <li>첫 질문 때 브라우저가 임베딩 모델(약 200MB)을 한 번 내려받아요. 다음부터는 캐시를 써요.</li>
        </ol>
      </section>
    </main>
  );
}
