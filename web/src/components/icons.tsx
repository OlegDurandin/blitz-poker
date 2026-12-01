import type { Opponent } from '../engine/types';
import { opponentInfo } from '../game/opponents';
// Inline SVG icons. Decorative unless a label is passed.

export function SpadeLogo({ size = 32 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path
        d="M32 6C23 19 10 26 10 38a11 11 0 0 0 18.5 8L25 58h14l-3.5-12A11 11 0 0 0 54 38C54 26 41 19 32 6Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="4.5"
        strokeLinejoin="round"
      />
      <path d="M36 18 25 37h7.5L28 51l12-20.5h-7.5L36 18Z" fill="var(--action-primary)" />
    </svg>
  );
}

export function HeroSpade() {
  return (
    <svg className="hero-spade" viewBox="0 0 120 120" aria-hidden="true">
      <defs>
        <linearGradient id="bolt" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#6A95FF" />
          <stop offset="1" stopColor="#2E5BD8" />
        </linearGradient>
      </defs>
      <path
        d="M60 10C44 33 20 45 20 67a20 20 0 0 0 33.5 14.8L47 106h26l-6.5-24.2A20 20 0 0 0 100 67C100 45 76 33 60 10Z"
        fill="#16233A"
        stroke="#fff"
        strokeWidth="7"
        strokeLinejoin="round"
      />
      <path d="M67 32 45 68h14l-8 26 23-38H60l7-24Z" fill="url(#bolt)" />
    </svg>
  );
}

/** The same silhouettes appear at the table, in the picker and in history. */
export function BotAvatar({ opponent }: { opponent: Opponent }) {
  const { color } = opponentInfo(opponent);
  return (
    <svg className="bot-avatar" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="23" fill="#192b3e" stroke={color} strokeWidth="2" />
      <path d="M10 44q1-10 14-10t14 10" fill={color} opacity=".7" />
      <rect x="10" y="13" width="28" height="22" rx={opponent === 'aggressor' ? 5 : 10} fill={color} />
      <rect x="13" y="18" width="22" height="12" rx="5" fill="#142537" />
      {opponent === 'novice' && <g fill="#e1fff1">
        <path d="m18 13-3-5m13 5 4-6" stroke={color} strokeWidth="2" />
        <circle cx="19" cy="23" r="3" /><circle cx="29" cy="23" r="3" />
        <path d="M21 27q3 3 6 0" fill="none" stroke="#e1fff1" />
      </g>}
      {opponent === 'station' && <g stroke={color} strokeWidth="2" fill="none">
        <path d="M10 20v8M38 20v8M17 25q2-4 5 0m4 0q2-4 5 0" />
        <path d="M16 12q5-7 12-4l4 4" fill={color} />
      </g>}
      {opponent === 'tight' && <g stroke={color} strokeWidth="2.5" strokeLinecap="round">
        <path d="m16 24 6 1m5 0 5-2" /><path d="m12 16 6-7 12-1 6 7" fill="#394e67" />
      </g>}
      {opponent === 'alex' && <g stroke={color} strokeWidth="1.7" fill="none">
        <circle cx="19" cy="24" r="3.5" /><circle cx="29" cy="24" r="3.5" />
        <path d="M22 23h4m-2-10V8" /><circle cx="24" cy="7" r="2" fill={color} />
      </g>}
      {opponent === 'aggressor' && <g fill={color}>
        <path d="m12 16-2-7 9 5m10 0 9-5-2 8M15 21l8 3-6 2zm18 0-8 3 6 2z" />
      </g>}
    </svg>
  );
}

/** Two pocket cards and a lightning bolt for the ordinary quick-game action. */
export function QuickPlayIcon() {
  return (
    <svg className="quick-play-icon" viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="23" fill="#19324F" stroke="#416D99" strokeWidth="1.5" />
      <rect x="12" y="12" width="18" height="26" rx="3.5" transform="rotate(-16 21 25)" fill="#72B6F5" />
      <rect x="22" y="9" width="18" height="27" rx="3.5" transform="rotate(10 31 22.5)" fill="#EDF6FF" />
      <path d="m32 15-9 11h7l-2 8 10-13h-7l1-6Z" fill="#2F6DE0" stroke="#EDF6FF" strokeWidth="1" strokeLinejoin="round" />
      <path d="M6 21h5M5 27h5" stroke="#8FDCCF" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}

export function PokerChallengesIcon() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true">
      <circle cx="24" cy="24" r="23" fill="#183B32" stroke="#698B71" strokeWidth="1.5" />
      <g transform="rotate(-12 21 24)">
        <rect x="11" y="9" width="21" height="29" rx="3" fill="#FFF2D3" />
        <path d="m15 12 2 3-2 3-2-3z" fill="#9B592C" />
        <path d="M22 17c-2 3-6 5-6 8a3.3 3.3 0 0 0 5.4 2.5L20 31h4l-1.4-3.5A3.3 3.3 0 0 0 28 25c0-3-4-5-6-8Z" fill="#1B4439" />
      </g>
      <path d="m33 31 6 6" stroke="#193C32" strokeWidth="6" strokeLinecap="round" />
      <path d="m33 31 6 6" stroke="#EAC475" strokeWidth="3.5" strokeLinecap="round" />
      <circle cx="30" cy="28" r="6" fill="#2D5949" stroke="#EAC475" strokeWidth="3" />
      <path d="M27.5 27a2.7 2.7 0 0 1 2.5-2" fill="none" stroke="#C9E9D1" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}

export function Trophy() {
  return (
    <svg className="result-icon" viewBox="0 0 96 96" aria-hidden="true">
      <path d="M30 14h36v20a18 18 0 0 1-36 0V14Z" fill="#F5B83D" />
      <path
        d="M30 20H18a12 12 0 0 0 12 16M66 20h12a12 12 0 0 1-12 16"
        fill="none"
        stroke="#F5B83D"
        strokeWidth="5"
      />
      <path d="M43 52h10v14H43z" fill="#E0A12C" />
      <rect x="32" y="66" width="32" height="10" rx="3" fill="#F5B83D" />
      <path d="m48 21 3.5 7 7.5 1-5.5 5.3 1.4 7.7L48 38.3 41.1 42l1.4-7.7L37 29l7.5-1L48 21Z" fill="#fff" opacity=".85" />
    </svg>
  );
}

export function HandshakeIcon() {
  return (
    <svg className="result-icon" viewBox="0 0 96 96" aria-hidden="true">
      <circle cx="48" cy="48" r="34" fill="none" stroke="#C3CFDA" strokeWidth="5" />
      <path d="M30 48h36" stroke="#C3CFDA" strokeWidth="6" strokeLinecap="round" />
    </svg>
  );
}

export function CardsIcon() {
  return (
    <svg className="result-icon" viewBox="0 0 96 96" aria-hidden="true">
      <rect x="22" y="22" width="34" height="48" rx="5" fill="#23395A" stroke="#C3CFDA" strokeWidth="3" transform="rotate(-10 39 46)" />
      <rect x="40" y="24" width="34" height="48" rx="5" fill="#F8FAFC" />
      <path d="M57 36c-4 6-9 8-9 13a5 5 0 0 0 8.4 3.6L55 58h4l-1.4-5.4A5 5 0 0 0 66 49c0-5-5-7-9-13Z" fill="#101827" />
    </svg>
  );
}

export function ChipIcon() {
  return (
    <svg className="chip-icon" viewBox="0 0 16 16" aria-hidden="true">
      <ellipse cx="8" cy="11" rx="6.5" ry="2.6" fill="currentColor" opacity=".55" />
      <ellipse cx="8" cy="8" rx="6.5" ry="2.6" fill="currentColor" opacity=".8" />
      <ellipse cx="8" cy="5" rx="6.5" ry="2.6" fill="currentColor" />
    </svg>
  );
}
