import { readLocal, writeLocal } from '../game/storage';
import { OPPONENTS } from '../game/opponents';
import { CATEGORIES, type Answer, type Attempt, type Progress, type Session } from './types';
import { emptyProgress } from './session';
const key = (owner: string | null) => `blitz.v1.challenges.${owner ?? 'guest'}`;
const obj = (x: unknown): x is Record<string, unknown> => x !== null && typeof x === 'object' && !Array.isArray(x);
const int = (x: unknown): x is number => typeof x === 'number' && Number.isSafeInteger(x) && x >= 0;
const date = (x: unknown): x is string => typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) && Number.isFinite(Date.parse(`${x}T00:00:00Z`));
function isAnswer(x: unknown): x is Answer {
  if (!obj(x)) return false;
  if (x.type === 'number') return typeof x.value === 'number' && Number.isSafeInteger(x.value);
  if (x.type === 'action') return ['check','bet','fold','call'].includes(String(x.value));
  if (x.type === 'choice') return typeof x.value === 'boolean';
  if (x.type === 'category') return ['high_card', 'pair', 'two_pair', 'three_of_a_kind', 'straight', 'flush', 'full_house', 'four_of_a_kind', 'straight_flush', 'royal_flush'].includes(String(x.value));
  if (x.type === 'cards') return Array.isArray(x.value) && x.value.every(c => typeof c === 'string' && /^[2-9TJQKA][shdc]$/.test(c));
  return x.type === 'players' && Array.isArray(x.value) && x.value.every(int);
}
function isAttempt(x: unknown): x is Attempt {
  return obj(x) && typeof x.challenge_id === 'string' && CATEGORIES.includes(x.category as never) && ['beginner','intermediate','advanced'].includes(String(x.difficulty)) && isAnswer(x.answer) && typeof x.is_correct === 'boolean' && int(x.elapsed_ms) && int(x.attempt) && x.attempt > 0 && int(x.answered_at);
}
function isSession(s: unknown, validId: (id: string) => boolean): s is Session {
  return obj(s) && typeof s.id === 'string' && [...CATEGORIES, ...OPPONENTS.map(o => `rival_${o.id}`), 'daily', 'review', 'mixed'].includes(s.mode as never) && (s.day === null || date(s.day)) && (s.mode !== 'daily' || date(s.day)) && Array.isArray(s.challenge_ids) && s.challenge_ids.length > 0 && s.challenge_ids.length <= 5 && s.challenge_ids.every(id => typeof id === 'string' && validId(id)) && new Set(s.challenge_ids).size === s.challenge_ids.length && int(s.cursor) && s.cursor <= s.challenge_ids.length && Array.isArray(s.results) && s.results.every(isAttempt) && s.results.length >= s.cursor && s.results.length <= Math.min(s.cursor + 1, s.challenge_ids.length) && s.results.every((a, i) => a.challenge_id === (s.challenge_ids as string[])[i]);
}
export interface Loaded { progress: Progress; warning: boolean; blocked: boolean }
export function loadProgress(owner: string | null, version: number, ids: string[]): Loaded {
  const raw = readLocal(key(owner));
  return decodeProgress(raw, version, ids);
}
export function decodeProgress(raw: string | null, version: number, ids: string[]): Loaded {
  const fresh = emptyProgress(version);
  if (raw === null) return { progress: fresh, warning: false, blocked: false };
  try {
    const x: unknown = JSON.parse(raw);
    if (!obj(x) || x.v !== 1 || !int(x.catalog_version) || (x.updated_at !== undefined && !int(x.updated_at)) || (x.reset_at !== undefined && !int(x.reset_at))) throw new Error('schema');
    if (x.catalog_version !== version) return { progress: fresh, warning: true, blocked: true };
    if (!obj(x.attempts) || !Object.values(x.attempts).every(a => Array.isArray(a) && a.every(isAttempt)) || !Object.entries(x.attempts).every(([id,a]) => (a as Attempt[]).every((r,i) => r.challenge_id === id && r.attempt === i + 1))) throw new Error('attempts');
    if (!obj(x.daily) || !Object.values(x.daily).every(d => obj(d) && typeof d.first_session === 'string' && typeof d.completed === 'boolean' && Array.isArray(d.first) && d.first.length <= 5 && d.first.every(isAttempt) && d.completed === (d.first.length === 5))) throw new Error('daily');
    if (!Array.isArray(x.active_days) || !x.active_days.every(date)) throw new Error('days');
    const validId = (id: string) => ids.includes(id) || /^generated-(hand|winner|pot)-[0-9a-f]{16}$/.test(id);
    if (x.current !== null && !isSession(x.current, validId)) throw new Error('session');
    return { progress: x as unknown as Progress, warning: false, blocked: false };
  } catch { return { progress: fresh, warning: true, blocked: true }; }
}
export function saveProgress(owner: string | null, p: Progress): boolean {
  return writeLocal(key(owner), JSON.stringify(p));
}
