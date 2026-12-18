// The piggy bank next to the big figure. Its face follows how the portfolio is doing.

export type Mood = "thrilled" | "happy" | "worried" | "crying";

const SAYS: Record<Mood, string> = {
  thrilled: "The piggy is thrilled: the portfolio is at its highest",
  happy: "The piggy is happy",
  worried: "The piggy is worried: the portfolio has fallen from its peak",
  crying: "The piggy is crying: the portfolio has fallen a lot from its peak",
};

/** Mood from the fall since the last peak and from how much the money has grown. */
export function moodFor(fall: number, multiple: number): Mood {
  if (fall >= 0.4) return "crying";
  if (fall >= 0.15) return "worried";
  return fall < 0.03 && multiple >= 1.5 ? "thrilled" : "happy";
}

export function Piggy({ mood, className = "h-28 w-28" }: { mood: Mood; className?: string }) {
  const eye = "#2A1608";
  return (
    // The key restarts the bounce each time the mood changes.
    <svg key={mood} className={`piggy shrink-0 ${className}`} viewBox="56 40 400 420" role="img" aria-label={SAYS[mood]}>
      {mood === "thrilled" && (
        <g>
          <circle cx="256" cy="104" r="48" fill="#C47412" />
          <circle cx="256" cy="102" r="44" fill="#FFD23F" />
          <circle cx="256" cy="102" r="30" fill="none" stroke="#F7A21B" strokeWidth="7" />
        </g>
      )}
      {/* legs, ears, tail */}
      <g fill="#F07AA6" stroke="#B83A6E" strokeWidth="8" strokeLinejoin="round">
        <rect x="150" y="386" width="58" height="62" rx="22" />
        <rect x="304" y="386" width="58" height="62" rx="22" />
        <path d="M128 208 Q112 128 178 150 Z" />
        <path d="M384 208 Q400 128 334 150 Z" />
      </g>
      <path d="M424 296 q34 -8 26 -34 q-8 -22 -28 -8" fill="none" stroke="#B83A6E" strokeWidth="10" strokeLinecap="round" />
      {/* body */}
      <ellipse cx="256" cy="290" rx="176" ry="142" fill="#B83A6E" />
      <ellipse cx="256" cy="288" rx="170" ry="136" fill="#FFB3CC" />
      <ellipse cx="190" cy="198" rx="70" ry="26" fill="#fff" opacity="0.45" transform="rotate(-16 190 198)" />
      {/* coin slot */}
      <rect x="208" y="160" width="96" height="16" rx="8" fill="#8E2A55" />
      {/* cheeks */}
      <ellipse cx="140" cy="318" rx="34" ry="22" fill="#FF6F9C" opacity="0.55" />
      <ellipse cx="372" cy="318" rx="34" ry="22" fill="#FF6F9C" opacity="0.55" />

      {/* eyes */}
      {mood === "crying" ? (
        <g fill="none" strokeLinecap="round">
          <path d="M170 262 q24 22 48 0" stroke={eye} strokeWidth="10" />
          <path d="M294 262 q24 22 48 0" stroke={eye} strokeWidth="10" />
          <path d="M184 282 q-10 46 -2 84" stroke="#6FB7FF" strokeWidth="14" />
          <path d="M328 282 q10 46 2 84" stroke="#6FB7FF" strokeWidth="14" />
        </g>
      ) : (
        <g>
          <ellipse cx="194" cy="258" rx="28" ry="32" fill={eye} />
          <ellipse cx="318" cy="258" rx="28" ry="32" fill={eye} />
          <circle cx="184" cy="246" r={mood === "thrilled" ? 13 : 10} fill="#fff" />
          <circle cx="308" cy="246" r={mood === "thrilled" ? 13 : 10} fill="#fff" />
          <circle cx="205" cy="268" r={mood === "thrilled" ? 7 : 5} fill="#fff" />
          <circle cx="329" cy="268" r={mood === "thrilled" ? 7 : 5} fill="#fff" />
        </g>
      )}
      {mood === "worried" && (
        <g>
          <g fill="none" stroke="#8E2A55" strokeWidth="9" strokeLinecap="round">
            <path d="M160 222 l44 -16" />
            <path d="M352 222 l-44 -16" />
          </g>
          <path d="M402 170 q22 34 0 46 q-22 -12 0 -46 Z" fill="#6FB7FF" />
        </g>
      )}

      {/* snout */}
      <ellipse cx="256" cy="332" rx="62" ry="44" fill="#B83A6E" />
      <ellipse cx="256" cy="330" rx="56" ry="38" fill="#FF8FB5" />
      <ellipse cx="236" cy="330" rx="9" ry="13" fill="#8E2A55" />
      <ellipse cx="276" cy="330" rx="9" ry="13" fill="#8E2A55" />

      {/* mouth */}
      {mood === "thrilled" && <path d="M232 384 q24 34 48 0 Z" fill="#8E2A55" stroke="#8E2A55" strokeWidth="6" strokeLinejoin="round" />}
      {mood === "happy" && <path d="M240 390 q8 -11 16 0 q8 -11 16 0" fill="none" stroke="#8E2A55" strokeWidth="7" strokeLinecap="round" strokeLinejoin="round" />}
      {mood === "worried" && <path d="M236 392 q10 -8 20 0 q10 8 20 0" fill="none" stroke="#8E2A55" strokeWidth="7" strokeLinecap="round" />}
      {mood === "crying" && <path d="M236 398 q20 -22 40 0" fill="none" stroke="#8E2A55" strokeWidth="8" strokeLinecap="round" />}
    </svg>
  );
}
