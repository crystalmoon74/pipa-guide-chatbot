// 마스코트 '지킴이': 자물쇠 모양의 동글동글한 캐릭터 (이 프로젝트용 오리지널 SVG)

export type Mood = "happy" | "think" | "oops" | "sleep";

export function Mascot({ mood = "happy", size = 96 }: { mood?: Mood; size?: number }) {
  return (
    <svg
      className={`mascot mascot--${mood}`}
      width={size}
      height={size}
      viewBox="0 0 120 120"
      role="img"
      aria-label={`지킴이 (${mood === "think" ? "생각 중" : mood === "oops" ? "곤란" : mood === "sleep" ? "쉬는 중" : "웃는 얼굴"})`}
    >
      {/* 고리 (자물쇠 윗부분) */}
      <path d="M38 52 V38 a22 22 0 0 1 44 0 V52" fill="none" stroke="var(--mascot-ring)" strokeWidth="9" strokeLinecap="round" />
      {/* 몸통 */}
      <rect x="18" y="46" width="84" height="64" rx="28" fill="var(--mascot-body)" />
      <rect x="18" y="46" width="84" height="64" rx="28" fill="url(#shine)" opacity=".35" />
      <defs>
        <linearGradient id="shine" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset=".6" stopColor="#fff" stopOpacity="0" />
        </linearGradient>
      </defs>
      {/* 볼 */}
      <ellipse cx="36" cy="86" rx="8" ry="5" fill="var(--mascot-blush)" />
      <ellipse cx="84" cy="86" rx="8" ry="5" fill="var(--mascot-blush)" />
      {/* 눈 */}
      {mood === "sleep" ? (
        <g stroke="var(--mascot-ink)" strokeWidth="3.5" strokeLinecap="round" fill="none">
          <path d="M38 76 q6 5 12 0" />
          <path d="M70 76 q6 5 12 0" />
        </g>
      ) : mood === "happy" ? (
        <g stroke="var(--mascot-ink)" strokeWidth="4" strokeLinecap="round" fill="none">
          <path d="M38 78 q6 -8 12 0" />
          <path d="M70 78 q6 -8 12 0" />
        </g>
      ) : (
        <g fill="var(--mascot-ink)">
          <circle cx={mood === "think" ? 46 : 44} cy={mood === "think" ? 72 : 76} r="5.5" />
          <circle cx={mood === "think" ? 78 : 76} cy={mood === "think" ? 72 : 76} r="5.5" />
          <circle cx={mood === "think" ? 47.5 : 45.5} cy={mood === "think" ? 70 : 74} r="1.8" fill="#fff" />
          <circle cx={mood === "think" ? 79.5 : 77.5} cy={mood === "think" ? 70 : 74} r="1.8" fill="#fff" />
        </g>
      )}
      {/* 입 */}
      {mood === "oops" ? (
        <path d="M54 95 q6 -5 12 0" stroke="var(--mascot-ink)" strokeWidth="3.5" fill="none" strokeLinecap="round" />
      ) : mood === "think" ? (
        <circle cx="60" cy="94" r="3.5" fill="var(--mascot-ink)" />
      ) : (
        <path d="M52 90 q8 8 16 0" stroke="var(--mascot-ink)" strokeWidth="3.5" fill="none" strokeLinecap="round" />
      )}
      {/* 열쇠 구멍 배지 */}
      <g transform="translate(92 98)">
        <circle r="11" fill="var(--mascot-badge)" stroke="var(--surface)" strokeWidth="3" />
        <circle cy="-2.5" r="3" fill="var(--surface)" />
        <rect x="-1.6" y="-1" width="3.2" height="7" rx="1.5" fill="var(--surface)" />
      </g>
      {mood === "think" && (
        <g fill="var(--mascot-ring)" className="mascot__dots">
          <circle cx="98" cy="30" r="3" />
          <circle cx="106" cy="20" r="4" />
          <circle cx="112" cy="8" r="5" />
        </g>
      )}
      {mood === "oops" && <path d="M100 52 q4 8 0 12 q-4 -4 0 -12z" fill="#8ecbf0" />}
      {mood === "sleep" && (
        <text x="94" y="34" fontFamily="Jua, sans-serif" fontSize="18" fill="var(--mascot-ring)">
          z
        </text>
      )}
    </svg>
  );
}
