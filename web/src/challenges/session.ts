// Pure session/progress transitions. No browser, platform, network or poker evaluator.
import { CLASSIC_CATEGORIES, type Answer, type Attempt, type Challenge, type Feedback, type Mode, type Progress, type Session } from './types';
export const utcDay = (now = Date.now()) => new Date(now).toISOString().slice(0, 10);
export const dailyKey = (day: string, version: number) => `${day}:v${version}`;
export const emptyProgress = (version: number): Progress => ({ v: 1, catalog_version: version, current: null, attempts: {}, daily: {}, active_days: [] });
export function begin(p: Progress, mode: Mode, ids: string[], id: string, day: string): Progress {
  if (!ids.length || ids.length > 5 || (mode === 'daily' && ids.length !== 5) || new Set(ids).size !== ids.length) throw new Error('invalid_series');
  const session: Session = { id, mode, day: mode === 'daily' ? day : null, challenge_ids: ids, cursor: 0, results: [] };
  const key = dailyKey(day, p.catalog_version);
  const saved = p.daily[key];
  if (mode === 'daily' && saved && !saved.completed) {
    return { ...p, current: { ...session, id: saved.first_session, results: saved.first, cursor: saved.first.length } };
  }
  return { ...p, current: session, daily: mode === 'daily' && !saved ? { ...p.daily, [key]: { first_session: id, first: [], completed: false } } : p.daily };
}
export function submit(p: Progress, c: Challenge, answer: Answer, feedback: Feedback, elapsed: number, now: number): Progress {
  const s = p.current;
  if (!s || s.challenge_ids[s.cursor] !== c.id || s.results.length !== s.cursor) return p;
  const previous = p.attempts[c.id] ?? [];
  const result: Attempt = { challenge_id: c.id, category: c.category, difficulty: c.difficulty, answer, is_correct: feedback.is_correct, elapsed_ms: Math.max(0, Math.floor(elapsed)), attempt: previous.length + 1, answered_at: now };
  const next = { ...s, results: [...s.results, result] };
  let daily = p.daily;
  if (s.mode === 'daily' && s.day) {
    const key = dailyKey(s.day, p.catalog_version), record = daily[key];
    if (record?.first_session === s.id) daily = { ...daily, [key]: { ...record, first: next.results, completed: next.results.length === s.challenge_ids.length } };
  }
  return { ...p, current: next, daily, attempts: { ...p.attempts, [c.id]: [...previous, result] }, active_days: [...new Set([...p.active_days, utcDay(now)])].sort() };
}
export function advance(p: Progress): Progress {
  const s = p.current;
  if (!s || s.results.length <= s.cursor) return p;
  return { ...p, current: { ...s, cursor: s.cursor + 1 } };
}
export const attempts = (p: Progress) => Object.values(p.attempts).flat();
export const firstAttempts = (p: Progress) => Object.values(p.attempts).flatMap(a => a.slice(0, 1));
export const accuracy = (a: Attempt[]) => a.length ? Math.round(a.filter(r => r.is_correct).length / a.length * 100) : 0;
export function mistakes(p: Progress): string[] {
  return Object.entries(p.attempts).filter(([, a]) => a.length && !a[a.length - 1].is_correct)
    .sort((a, b) => b[1][b[1].length - 1].answered_at - a[1][a[1].length - 1].answered_at).map(([id]) => id);
}
export function streak(p: Progress, today: string): number {
  let day = Date.parse(today + 'T00:00:00Z');
  if (!p.active_days.includes(today)) day -= 86400000;
  let n = 0;
  while (p.active_days.includes(utcDay(day))) { n++; day -= 86400000; }
  return n;
}
/** Prefer unseen exercises. Only the small five-task session is selected here. */
export function training(p: Progress, all: Challenge[], mode: Mode, nonce: number): string[] {
  if (mode === 'review') return mistakes(p).filter(id => all.some(c => c.id === id) || id.startsWith('generated-')).slice(0, 5);
  if (mode.startsWith('rival_')) {
    return all.filter(c => c.rule.type === 'rival' && mode === `rival_${c.rule.opponent}`)
      .map(c => c.id);
  }
  if (mode === 'mixed') {
    all = all.filter(c => c.rule.type !== 'rival');
    const selected = CLASSIC_CATEGORIES.flatMap((category, i) => training(p, all, category, nonce + i).slice(0, 1));
    const extra = all.filter(c => !selected.includes(c.id));
    const unseen = extra.filter(c => !p.attempts[c.id]);
    const rest = unseen.length ? unseen : extra;
    if (rest.length) selected.push(rest[(nonce >>> 0) % rest.length].id);
    return selected;
  }
  const pool = all.filter(c => c.category === mode);
  const offset = (nonce >>> 0) % Math.max(1, pool.length);
  const rotated = [...pool.slice(offset), ...pool.slice(0, offset)];
  return rotated.sort((a, b) => Number(Boolean(p.attempts[a.id])) - Number(Boolean(p.attempts[b.id]))).slice(0, 5).map(c => c.id);
}
