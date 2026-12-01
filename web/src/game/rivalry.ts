export type MatchOutcome = 'win' | 'loss' | 'draw';
export interface Rivalry {
  win: number;
  loss: number;
  draw: number;
  timeline?: {
    tracked: number;
    current: number; // Signed: positive wins, negative losses, draw resets.
    best: number;
    recent: MatchOutcome[]; // Oldest to newest.
  };
}

export function addMeeting(previous: Rivalry | undefined, outcome: MatchOutcome): Rivalry {
  const record = previous ?? { win: 0, loss: 0, draw: 0 };
  const last = record.timeline?.current ?? 0;
  const current = outcome === 'win' ? Math.max(last, 0) + 1
    : outcome === 'loss' ? Math.min(last, 0) - 1 : 0;
  return { ...record, [outcome]: record[outcome] + 1, timeline: {
    tracked: (record.timeline?.tracked ?? 0) + 1, current,
    best: Math.max(record.timeline?.best ?? 0, current),
    recent: [...(record.timeline?.recent ?? []), outcome].slice(-5),
  } };
}

export function isTimeline(value: unknown, total: number): value is NonNullable<Rivalry['timeline']> {
  if (!value || typeof value !== 'object') return false;
  const t = value as NonNullable<Rivalry['timeline']>;
  return Number.isSafeInteger(t.tracked) && t.tracked > 0 && t.tracked <= total
    && Number.isSafeInteger(t.current) && Math.abs(t.current) <= t.tracked
    && Number.isSafeInteger(t.best) && t.best >= Math.max(0, t.current) && t.best <= t.tracked
    && Array.isArray(t.recent) && t.recent.length === Math.min(5, t.tracked)
    && t.recent.every(r => r === 'win' || r === 'loss' || r === 'draw');
}

export interface BotMeeting { opponent: import('../engine/types').Opponent; outcome: MatchOutcome }
export function tableMeetings(view: Pick<import('../engine/types').TableView, 'seats' | 'result' | 'me'>): BotMeeting[] {
  const places = view.result?.places;
  if (!places) return [];
  return view.seats.flatMap((s, seat) => s.type === 'bot' ? [{
    opponent: s.opponent,
    outcome: places[view.me] < places[seat] ? 'win' : places[view.me] > places[seat] ? 'loss' : 'draw',
  }] : []);
}
