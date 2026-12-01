import { readFileSync } from 'node:fs';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { challengeEngine, initEngine } from '../engine/engine';
import { ChallengeTask } from './ChallengeTask';
import { Challenges, ChallengesCard } from './Challenges';
import { messageKeys, percentInput, t } from './i18n';
import { loadProgress, saveProgress } from './progress';
import { accuracy, advance, attempts, begin, dailyKey, emptyProgress, firstAttempts, mistakes, streak, submit, training, utcDay } from './session';
import type { Answer, Challenge, Progress } from './types';
vi.mock('../profile/api', () => ({ accountKey: () => null }));
let catalog: Challenge[];
const values = new Map<string,string>();
const now = Date.parse('2026-12-01T22:00:00Z');
const storageKey = 'blitz.v1.challenges.guest';
beforeAll(async () => {
  await initEngine(readFileSync(new URL('../engine/generated/poker.wasm', import.meta.url)));
  catalog = challengeEngine.catalog().challenges;
});
beforeEach(() => {
  values.clear();
  vi.stubGlobal('localStorage', { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { values.set(key, value); }, removeItem: (key: string) => { values.delete(key); } });
});
const c = (id: string) => catalog.find(c => c.id === id)!;
function correct(challenge: Challenge): Answer {
  return challengeEngine.grade(challenge.id, { type: 'number', value: -1 }).feedback.solution.answer;
}
function reply(p: Progress, id: string, right = true, time = now): Progress {
  const challenge = c(id), answer = right ? correct(challenge) : { type: 'number' as const, value: -1 };
  return submit(p, challenge, answer, challengeEngine.grade(id, answer).feedback, 1234, time);
}
describe('challenge WASM and localized presentation', () => {
  it('round-trips every catalog solution through WASM and renders the question and explanation', () => {
    expect(catalog).toHaveLength(75);
    for (const challenge of catalog) {
      expect(messageKeys.has(challenge.question_key)).toBe(true);
      expect(messageKeys.has(challenge.explanation_key)).toBe(true);
      const answer = correct(challenge), feedback = challengeEngine.grade(challenge.id, answer).feedback;
      expect(feedback.is_correct).toBe(true);
      const html = renderToStaticMarkup(<ChallengeTask challenge={challenge} index={0} total={5} feedback={feedback} onAnswer={() => {}} onNext={() => {}} />);
      expect(html).toContain(t('correct'));
      expect(html).toContain(t('next'));
      expect(html).not.toMatch(/\{(?:target|pot|call|threshold)\}/);
      const question = renderToStaticMarkup(<ChallengeTask challenge={challenge} index={0} total={5} feedback={null} onAnswer={() => {}} onNext={() => {}} />);
      expect(question).toContain('disabled');
      expect(question).toContain(t('confirm'));
    }
  });
  it('shows errors with an explicit symbol and words and highlights relevant cards', () => {
    const feedback = challengeEngine.grade('w07', { type: 'players', value: [0] }).feedback;
    const html = renderToStaticMarkup(<ChallengeTask challenge={c('w07')} index={4} total={5} feedback={feedback} onAnswer={() => {}} onNext={() => {}} />);
    expect(html).toContain('✕'); expect(html).toContain(t('finish'));
    expect(html).toContain('кикер'); expect(html).toContain('card--best-mine');
  });
  it('renders the entry, all four categories, daily blitz and review', () => {
    const home = renderToStaticMarkup(<ChallengesCard onOpen={() => {}} />);
    expect(home).toContain(t('title')); expect(home).toContain('Решено задач: 0');
    const html = renderToStaticMarkup(<Challenges onExit={() => {}} />);
    expect(html).toContain(t('daily')); expect(html).toContain(t('review'));
    expect(html.match(/challenge-category-button/g)).toHaveLength(4);
    expect(html).toContain('aria-valuemax="5"');
  });
  it('shares deterministic generation and UTC daily ordering with native Rust', () => {
    const a = challengeEngine.generate('ffff000012345678', true).challenge;
    expect(a).toEqual(challengeEngine.generate('ffff000012345678', true).challenge);
    expect(challengeEngine.grade(a.id, correct(a)).feedback.is_correct).toBe(true);
    const daily = challengeEngine.daily('2026-12-01').challenges;
    expect(daily).toEqual(challengeEngine.daily('2026-12-01').challenges);
    expect(new Set(daily.map(c => c.category)).size).toBe(4);
    expect(utcDay(Date.parse('2026-12-02T00:30:00+03:00'))).toBe('2026-12-01');
  });
});
describe('sessions, first attempts and review', () => {
  it('persists immediately after answering and restores the explanation before advancing', () => {
    let p = begin(emptyProgress(1), 'hand_recognition', ['h01','h02'], 'session', '2026-12-01');
    p = reply(p, 'h01', false);
    expect(saveProgress(null, p)).toBe(true);
    p = loadProgress(null, 1, catalog.map(c => c.id)).progress;
    expect(p.current!.cursor).toBe(0); expect(p.current!.results).toHaveLength(1);
    expect(reply(p, 'h01')).toBe(p); // Double submit is ignored.
    p = advance(p); p = reply(p, 'h02'); p = advance(p);
    expect(p.current!.cursor).toBe(2); expect(accuracy(p.current!.results)).toBe(50);
    expect(advance(p)).toBe(p);
  });
  it('reviews recent errors first, records repeats separately, and clears only successfully repeated errors', () => {
    let p = begin(emptyProgress(1), 'mixed', ['h01','w01'], 's', '2026-12-01');
    p = reply(p, 'h01', false, now); p = advance(p); p = reply(p, 'w01', false, now + 1000);
    expect(mistakes(p)).toEqual(['w01','h01']);
    expect(training(p, catalog, 'review', 1)).toEqual(['w01','h01']);
    p = begin(p, 'review', ['w01','h01'], 'review', '2026-12-01'); p = reply(p, 'w01');
    expect(mistakes(p)).toEqual(['h01']);
    expect(firstAttempts(p).every(r => !r.is_correct)).toBe(true);
    expect(attempts(p)).toHaveLength(3); expect(p.attempts.w01[1].attempt).toBe(2);
    p = advance(p); p = reply(p, 'h01', false);
    expect(mistakes(p)).toEqual(['h01']);
  });
  it('prefers unseen catalog exercises and rejects impossible series', () => {
    let p = begin(emptyProgress(1), 'hand_recognition', ['h01'], 's', '2026-12-01'); p = reply(p,'h01');
    const ids = training(p, catalog, 'hand_recognition',0);
    expect(ids).toHaveLength(5); expect(ids).not.toContain('h01');
    expect(() => begin(p,'mixed',[],'s','2026-12-01')).toThrow();
    expect(() => begin(p,'mixed',['h01','h01'],'s','2026-12-01')).toThrow();
  });
});
describe('daily first-attempt integrity', () => {
  it('resumes first daily attempt after another category, freezes completion, and awards one completion mark', () => {
    const day = '2026-12-01', ids = challengeEngine.daily(day).challenges.map(c => c.id), key = dailyKey(day,1);
    let p = begin(emptyProgress(1),'daily',ids,'first',day);
    p = reply(p,ids[0],false); p = advance(p); p = reply(p,ids[1]);
    p = begin(p,'hand_recognition',['h01'],'other',day);
    p = begin(p,'daily',ids,'ignored',day);
    expect(p.current!.id).toBe('first'); expect(p.current!.cursor).toBe(2);
    for (const id of ids.slice(2)) { p = reply(p,id); p = advance(p); }
    const first = structuredClone(p.daily[key]);
    expect(first.completed).toBe(true); expect(correctCount(first.first)).toBe(4);
    p = begin(p,'daily',ids,'replay',day);
    for (const id of ids) { p = reply(p,id); p = advance(p); }
    expect(p.daily[key]).toEqual(first);
    expect(Object.values(p.daily).filter(r => r.completed)).toHaveLength(1);
    expect(attempts(p).filter(r => r.attempt > 1)).toHaveLength(5);
  });
  it('keeps an old unfinished day while UTC rolls over and starts a distinct new day', () => {
    const old = '2026-12-01', next = '2026-12-02', ids = challengeEngine.daily(old).challenges.map(c => c.id);
    let p = begin(emptyProgress(1),'daily',ids,'old',old);
    p = reply(p,ids[0],true,Date.parse(next+'T00:00:01Z'));
    expect(p.current!.day).toBe(old);
    expect(p.daily[dailyKey(old,1)].first).toHaveLength(1);
    expect(p.active_days).toEqual([next]);
    p = begin(p,'daily',challengeEngine.daily(next).challenges.map(c => c.id),'new',next);
    expect(Object.keys(p.daily)).toHaveLength(2); expect(p.current!.day).toBe(next);
    p = begin(p,'daily',ids,'unused',old);
    expect(p.current!.id).toBe('old'); expect(p.current!.cursor).toBe(1);
  });
  it('computes an activity streak across UTC month boundaries, allowing a return today', () => {
    const p = { ...emptyProgress(1), active_days: ['2026-11-29','2026-11-30','2026-12-01'] };
    expect(streak(p,'2026-12-01')).toBe(3); expect(streak(p,'2026-12-02')).toBe(3); expect(streak(p,'2026-12-03')).toBe(0);
  });
});
const correctCount = (a: { is_correct: boolean }[]) => a.filter(r => r.is_correct).length;
describe('storage and input boundaries', () => {
  it('scopes by account and leaves existing match saves intact', () => {
    values.set('blitz.v1.match','legacy-snapshot');
    const p = begin(emptyProgress(1),'mixed',['h01'],'s','2026-12-01');
    saveProgress('vk:1',p);
    expect(loadProgress('vk:1',1,['h01']).progress).toEqual(p);
    expect(loadProgress('tg:2',1,['h01']).progress.current).toBeNull();
    expect(values.get('blitz.v1.match')).toBe('legacy-snapshot');
  });
  it('preserves corrupt and incompatible data until the user resets it', () => {
    for (const raw of ['{broken', JSON.stringify({ ...emptyProgress(1), current: { cursor: -1 } }), JSON.stringify({ ...emptyProgress(1), catalog_version: 99 })]) {
      values.set(storageKey,raw);
      expect(loadProgress(null,1,[]).blocked).toBe(true);
      expect(values.get(storageKey)).toBe(raw);
    }
  });
  it('reports write failures without altering in-memory state', () => {
    vi.stubGlobal('localStorage',{ getItem: () => null, setItem: () => { throw new Error('quota'); } });
    const p = emptyProgress(1); expect(saveProgress(null,p)).toBe(false); expect(p).toEqual(emptyProgress(1));
  });
  it('accepts exact decimal percents and rejects ambiguous or invalid inputs', () => {
    expect(percentInput('33,33')).toBe(3333); expect(percentInput('0.01')).toBe(1); expect(percentInput('100')).toBe(10000);
    for (const raw of ['', ' ', '-1', '100.01', '1e2', '33.333', 'NaN']) expect(percentInput(raw)).toBeNull();
  });
});

it('restores procedural math exercises through the same save and WASM bridge', () => {
  const challenge = challengeEngine.generateMath('0123456789abcdef').challenge;
  expect(challenge.category).toBe('pot_odds');
  expect(challengeEngine.grade(challenge.id,correct(challenge)).feedback.is_correct).toBe(true);
  const p = begin(emptyProgress(1),'mixed',[challenge.id],'math','2026-12-01');
  expect(saveProgress(null,p)).toBe(true);
  expect(loadProgress(null,1,catalog.map(c => c.id)).progress.current).toEqual(p.current);
});

it('returns actionable errors for invalid WASM requests rather than undefined data', () => {
  expect(() => challengeEngine.daily('2026-02-29')).toThrow('bad_request');
  expect(() => challengeEngine.grade('missing-id', { type: 'number', value: 0 })).toThrow('challenge_id');
  expect(() => challengeEngine.generate('not-hex', false)).toThrow('bad_request');
});

it('keeps mixed training mixed and opens a saved explanation from the home resume action', () => {
  const ids = training(emptyProgress(1),catalog,'mixed',77);
  expect(ids).toHaveLength(5);
  expect(new Set(ids.map(id => c(id).category)).size).toBe(4);
  let p = begin(emptyProgress(1),'mixed',ids,'resume','2026-12-01');
  p = reply(p,ids[0]); saveProgress(null,p);
  const entry = renderToStaticMarkup(<ChallengesCard onOpen={() => {}} onContinue={() => {}} />);
  expect(entry).toContain(t('continue'));
  const task = renderToStaticMarkup(<Challenges onExit={() => {}} resume />);
  expect(task).toContain(t('correct'));
  expect(task).toContain(t('your_answer', { answer: '' }).trim());
});

it('resumes a themed series with either break-even answer and reviews the actual mistakes', () => {
  const ids = training(emptyProgress(1), catalog, 'rival_alex', 0);
  expect(ids).toEqual(['rival-alex-1','rival-alex-2','rival-alex-3']);
  for (const action of ['check','bet'] as const) {
    const answer: Answer = {type:'action',value:action};
    const feedback = challengeEngine.grade(ids[0],answer).feedback;
    expect(feedback.is_correct).toBe(true);
    let p = begin(emptyProgress(1),'rival_alex',ids,'alex-run','2026-12-01');
    p = submit(p,c(ids[0]),answer,feedback,25,now);
    expect(saveProgress(null,p)).toBe(true);
    const loaded = loadProgress(null,1,catalog.map(c => c.id));
    expect(loaded.blocked).toBe(false);
    expect(loaded.progress.current).toEqual(p.current);
    const html = renderToStaticMarkup(<ChallengeTask challenge={c(ids[0])} index={0} total={3}
      feedback={feedback} attempt={p.current!.results[0]} onAnswer={()=>{}} onNext={()=>{}} />);
    expect(html).toContain(t('rival.tie'));
    expect(html).toContain('Бот Алекс');
    p = reply(advance(loaded.progress), ids[1], false);
    expect(training(p,catalog,'review',0)).toEqual([ids[1]]);
    expect(Object.keys(p.daily)).toHaveLength(0);
  }
});

describe('cross-device training', () => {
  it('merges offline answers, keeps an advanced cursor and stays idempotent on retry', async () => {
    const { mergeProgress } = await import('./sync');
    const base = begin(emptyProgress(1), 'hand_recognition', ['h01', 'h02'], 'phone', '2026-12-01');
    const phone = advance(reply(base, 'h01'));
    const other = reply(begin(emptyProgress(1), 'mixed', ['h01'], 'tablet', '2026-12-02'), 'h01', false, now + 86400000);
    const merged = mergeProgress(phone, other);
    expect(merged.attempts.h01.map(a => [a.attempt, a.is_correct])).toEqual([[1,true],[2,false]]);
    expect(merged.active_days).toHaveLength(2);
    expect(merged.current?.id).toBe('tablet');
    expect(mergeProgress(merged, phone)).toEqual(merged);
    expect(mergeProgress(base, phone).current?.cursor).toBe(1);
    expect(mergeProgress(merged, {...emptyProgress(1), reset_at: now} ).current).toBeNull();
  });
});
