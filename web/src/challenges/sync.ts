import { accountKey, personal } from '../profile/api';
import { PVP_URL } from '../pvp/config';
import { decodeProgress, loadProgress, saveProgress } from './progress';
import type { Attempt, DailyResult, Progress } from './types';

// Stable across SQLite/serde and browser property ordering. Attempt numbers
// are derived again after merging two devices' timelines.
function canonical(value: unknown): string {
  return JSON.stringify(value, (_, v) => v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(k => [k, v[k]])) : v);
}

function attemptKey(a: Attempt) {
  return canonical({ ...a, attempt: undefined });
}
function updated(p: Progress) {
  return p.updated_at ?? p.current?.results.at(-1)?.answered_at ?? 0;
}
function dailyFirst(a: DailyResult, b: DailyResult) {
  if (a.first_session === b.first_session) return a.first.length >= b.first.length ? a : b;
  return (a.first[0]?.answered_at ?? Infinity) <= (b.first[0]?.answered_at ?? Infinity) ? a : b;
}

export function mergeProgress(remote: Progress, local: Progress): Progress {
  if ((local.reset_at ?? 0) !== (remote.reset_at ?? 0)) {
    return (local.reset_at ?? 0) > (remote.reset_at ?? 0) ? local : remote;
  }
  const latest = updated(local) > updated(remote) ? local : remote;
  let current = latest.current ?? local.current ?? remote.current;
  const a = remote.current, b = local.current;
  if (a && b && a.id === b.id) {
    // Checking an answer and advancing to the next task are separate saves.
    if (a.results.length !== b.results.length) current = a.results.length > b.results.length ? a : b;
    else if (a.cursor !== b.cursor) current = a.cursor > b.cursor ? a : b;
  }
  const attempts = { ...remote.attempts };
  for (const [id, rows] of Object.entries(local.attempts)) {
    const history = new Map<string, Attempt>();
    for (const row of [...(remote.attempts[id] ?? []), ...rows]) history.set(attemptKey(row), row);
    attempts[id] = [...history.values()].sort((x, y) => x.answered_at - y.answered_at || attemptKey(x).localeCompare(attemptKey(y)))
      .map((row, i) => ({ ...row, attempt: i + 1 }));
  }
  const daily = { ...remote.daily };
  for (const [day, result] of Object.entries(local.daily)) daily[day] = daily[day] ? dailyFirst(daily[day], result) : result;
  return { ...latest, current, attempts, daily, active_days: [...new Set([...remote.active_days, ...local.active_days])].sort() };
}

interface Snapshot { revision: number; progress: Progress | null }
export const TRAINING_SYNC = 'blitz:training-synced';
export const TRAINING_EDIT = 'blitz:training-edit';
export const TRAINING_ERROR = 'blitz:training-sync-error';

export async function syncTraining(owner: string, version: number, ids: string[]) {
  if (!PVP_URL || accountKey() !== owner) return;
  let remote = await personal<Snapshot>('training');
  // If another device won the revision, the server returns its snapshot.
  // Read local storage again after every await to include intervening answers.
  for (let retries = 0; retries < 6; retries++) {
    if (accountKey() !== owner) return;
    const local = loadProgress(owner, version, ids);
    if (local.blocked) return;
    const decoded = decodeProgress(remote.progress ? JSON.stringify(remote.progress) : null, version, ids);
    if (decoded.blocked) throw new Error('incompatible training snapshot');
    const merged = mergeProgress(decoded.progress, local.progress);
    const value = canonical(merged);
    if (value === canonical(decoded.progress)) {
      if (value !== canonical(local.progress) && !saveProgress(owner, merged)) throw new Error('local storage');
      window.dispatchEvent(new Event(TRAINING_SYNC));
      return;
    }
    remote = await personal<Snapshot>('training', { revision: remote.revision, progress: merged });
  }
  throw new Error('concurrent training updates');
}
