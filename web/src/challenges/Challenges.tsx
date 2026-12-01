import { Segments } from './Segments';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ConfirmDialog } from '../components/Dialog';
import type { Opponent } from '../engine/types';
import { OPPONENTS } from '../game/opponents';
import { BotAvatar, PokerChallengesIcon } from '../components/icons';
import { challengeEngine } from '../engine/engine';
import { PVP_URL } from '../pvp/config';
import { TRAINING_EDIT, TRAINING_SYNC, TRAINING_ERROR } from './sync';
import { accountKey } from '../profile/api';
import { ChallengeTask } from './ChallengeTask';
import { t } from './i18n';
import { loadProgress, saveProgress } from './progress';
import { accuracy, advance, attempts, begin, dailyKey, emptyProgress, firstAttempts, mistakes, streak, submit, training } from './session';
import { CLASSIC_CATEGORIES, CATEGORIES, type Answer, type Challenge, type Mode, type Progress } from './types';
import { useUtcDay } from './useUtcDay';
const correctCount = (results: { is_correct: boolean }[]) => results.filter(a => a.is_correct).length;
function stored() {
  const catalog = challengeEngine.catalog();
  return { ...catalog, ...loadProgress(accountKey(), catalog.version, catalog.challenges.map(c => c.id)) };
}
function useStoredSummary() {
  const [, refresh] = useState(0);
  useEffect(() => {
    const changed = () => refresh(n => n + 1);
    window.addEventListener(TRAINING_SYNC, changed);
    return () => window.removeEventListener(TRAINING_SYNC, changed);
  }, []);
  return stored().progress;
}
function resolve(id: string, catalog: Challenge[]): Challenge {
  const c = catalog.find(c => c.id === id);
  if (c) return c;
  const match = /^generated-(hand|winner|pot)-([0-9a-f]{16})$/.exec(id);
  if (!match) throw new Error('challenge_id');
  return match[1] === 'pot' ? challengeEngine.generateMath(match[2]).challenge : challengeEngine.generate(match[2], match[1] === 'winner').challenge;
}
export function ChallengesCard({ onOpen, onContinue }: { onOpen: () => void; onContinue?: () => void }) {
  const day = useUtcDay();
  const p = useStoredSummary();
  const daily = p.daily[dailyKey(day, p.catalog_version)];
  const unfinished = p.current && p.current.cursor < p.current.challenge_ids.length;
  return <section className="challenges-home-entry">
    <button className="home-mode challenges-home-card" onClick={onOpen}>
      <PokerChallengesIcon />
      <span><strong>{t('title')}</strong><small>{t('subtitle')}</small><small>{t('daily_progress', { done: daily?.first.length ?? 0, total: attempts(p).length })}</small></span>
      <span aria-hidden="true">›</span>
    </button>
    {unfinished && onContinue && <button className="btn btn--ghost btn--block challenges-continue" onClick={onContinue}>{t('continue')} ›</button>}
  </section>;
}
export function ChallengesProfile({ onOpen }: { onOpen: () => void }) {
  const p = useStoredSummary();
  return <section className="profile-detail"><h2>{t('profile')}</h2><ProgressStats progress={p} /><button className="btn btn--secondary btn--block" onClick={onOpen}>{t('title')} ›</button></section>;
}
export function ProgressStats({ progress: p }: { progress: Progress }) {
  const day = useUtcDay();
  const first = firstAttempts(p), repeated = attempts(p).filter(a => a.attempt > 1);
  return <div className="challenge-statistics"><p>{t('first_stats', { correct: correctCount(first), total: first.length, accuracy: accuracy(first) })}</p><p>{t('repeat_stats', { correct: correctCount(repeated), total: repeated.length, accuracy: accuracy(repeated) })}</p><p>{t('streak', { count: streak(p, day) })}</p></div>;
}
type StartMode = Mode | 'generated_hand' | 'generated_winner' | 'generated_pot';
export function Challenges({ onExit, resume = false, onPlayRival }: { onExit: () => void; resume?: boolean; onPlayRival?: (id: Opponent) => void }) {
  const data = useMemo(stored, []);
  const owner = useRef(accountKey());
  const [p, setProgress] = useState(data.progress);
  const [blocked, setBlocked] = useState(data.blocked);
  const [saveError, setSaveError] = useState(false);
  const [error, setError] = useState(false);
  const [syncError, setSyncError] = useState(false);
  useEffect(() => {
    const synced = () => {
      if (owner.current !== accountKey() || saveError) return;
      const saved = stored();
      if (!saved.blocked) setProgress(saved.progress);
      setSyncError(false);
    };
    const failed = () => setSyncError(true);
    window.addEventListener(TRAINING_SYNC, synced);
    window.addEventListener(TRAINING_ERROR, failed);
    if (owner.current && PVP_URL) window.dispatchEvent(new Event(TRAINING_EDIT));
    return () => {
      window.removeEventListener(TRAINING_SYNC, synced);
      window.removeEventListener(TRAINING_ERROR, failed);
    };
  }, [saveError]);
  const [page, setPage] = useState<'menu' | 'task'>(resume && data.progress.current ? 'task' : 'menu');
  const [pending, setPending] = useState<StartMode | 'reset' | null>(null);
  const day = useUtcDay();
  const catalog = data.challenges, first = firstAttempts(p), session = p.current;
  const daily = p.daily[dailyKey(day, data.version)];
  const update = (next: Progress) => {
    if (owner.current !== accountKey()) { setError(true); return; }
    const stamped = { ...next, updated_at: Math.max(Date.now(), (p.updated_at ?? 0) + 1) };
    setProgress(stamped);
    const saved = saveProgress(owner.current, stamped);
    setSaveError(!saved);
    if (saved && owner.current && PVP_URL) window.dispatchEvent(new Event(TRAINING_EDIT));
  };
  const start = (mode: StartMode) => {
    try {
      let ids: string[];
      if (mode === 'daily') ids = challengeEngine.daily(day).challenges.map(c => c.id);
      else if (mode.startsWith('generated_')) ids = Array.from({ length: 5 }, () => {
        const seed = Array.from(crypto.getRandomValues(new Uint32Array(2)), n => n.toString(16).padStart(8, '0')).join('');
        return (mode === 'generated_pot' ? challengeEngine.generateMath(seed) : challengeEngine.generate(seed, mode === 'generated_winner')).challenge.id;
      });
      else ids = training(p, catalog, mode as Mode, crypto.getRandomValues(new Uint32Array(1))[0]);
      if (!ids.length) return;
      update(begin(p, mode.startsWith('generated_') ? 'mixed' : mode as Mode, ids, crypto.randomUUID(), day));
      setPage('task'); setError(false);
    } catch { setError(true); }
  };
  const requestStart = (mode: StartMode) => {
    if (mode.startsWith('rival_') && session?.mode === mode && session.cursor < session.challenge_ids.length) { setPage('task'); return; }
    if (mode === 'daily' && !daily?.completed && session?.mode === 'daily' && session.day === day && session.cursor < session.challenge_ids.length) { setPage('task'); return; }
    if (session && session.cursor < session.challenge_ids.length && session.results.length < session.challenge_ids.length) setPending(mode);
    else start(mode);
  };
  const answer = (c: Challenge, a: Answer, elapsed: number) => {
    try { update(submit(p, c, a, challengeEngine.grade(c.id, a).feedback, elapsed, Date.now())); }
    catch { setError(true); }
  };
  let content;
  if (blocked) content = <section className="challenge-panel"><p role="alert">{t('load_error')}</p><button className="btn btn--secondary btn--block" onClick={() => setPending('reset')}>{t('reset')}</button></section>;
  else if (page === 'task' && session) {
    if (session.cursor >= session.challenge_ids.length) {
      const rival = OPPONENTS.find(o => session.mode === `rival_${o.id}`);
      const weakest = [...CATEGORIES].sort((a,b) => accuracy(session.results.filter(r => r.category === a)) - accuracy(session.results.filter(r => r.category === b))).find(cat => session.results.some(r => r.category === cat && !r.is_correct));
      content = <section className="challenge-summary"><span className="challenges-emblem" aria-hidden="true">✓</span><h1>{t('summary')}</h1><p className="challenge-score">{t('score', { correct: correctCount(session.results), total: session.results.length, accuracy: accuracy(session.results) })}</p><div className="challenge-panel">{CATEGORIES.filter(cat => session.results.some(r => r.category === cat)).map(cat => <p key={cat}>{t(`category.${cat}`)}: {correctCount(session.results.filter(r => r.category === cat))}/{session.results.filter(r => r.category === cat).length}</p>)}</div><p>{weakest ? t('recommend', { category: t(`category.${weakest}`) }) : t('recommend_success')}</p>{session.mode === 'daily' && <DailyFirst progress={p} day={session.day!} />}{rival && onPlayRival ? <button className="btn btn--primary btn--block" onClick={() => onPlayRival(rival.id)}>{t('play_rival', {name: rival.name})}</button> : <button className="btn btn--primary btn--block" onClick={() => start('mixed')}>{t('start')}</button>}<button className="btn btn--secondary btn--block" disabled={!mistakes(p).length} onClick={() => start('review')}>{t('review')}</button><button className="btn btn--ghost btn--block" onClick={() => setPage('menu')}>{t('menu')}</button></section>;
    } else {
      try {
        const c = resolve(session.challenge_ids[session.cursor], catalog), attempt = session.results[session.cursor];
        const feedback = attempt ? challengeEngine.grade(c.id, attempt.answer).feedback : null;
        content = <>{session.mode === 'daily' && session.day !== day && <p className="challenge-note">{t('daily_old', { day: session.day! })}</p>}<ChallengeTask key={`${session.id}:${session.cursor}`} challenge={c} index={session.cursor} total={session.challenge_ids.length} attempt={attempt} feedback={feedback} onAnswer={(a, elapsed) => answer(c, a, elapsed)} onNext={() => update(advance(p))} /></>;
      } catch { content = <p role="alert">{t('error')}</p>; }
    }
  } else content = <>
    <header className="challenges-intro"><h1>{t('title')}</h1><span className="challenge-streak" aria-label={t('streak', { count: streak(p, day) })}>◴ {streak(p, day)}</span></header>
    {session && <button className="btn btn--secondary btn--block" onClick={() => setPage('task')}>{session.cursor >= session.challenge_ids.length ? t('finish') : t('continue')} · {Math.min(session.results.length,session.challenge_ids.length)}/{session.challenge_ids.length}</button>}
    <section className="challenge-daily challenge-panel"><span className="challenge-kicker">{t('daily_kicker')}</span><h2>{t('daily')}</h2><p>{t('daily_hint', { day })}</p><Segments done={daily?.first.length ?? 0} /><p className="challenge-note">{t('daily_done', { count: daily?.first.length ?? 0 })}</p>{daily && <DailyFirst progress={p} day={day} />}<button className="btn btn--primary btn--block" onClick={() => requestStart('daily')}>{daily?.completed ? t('replay') : daily ? t('continue') : t('start')}</button></section>
    <h2>{t('training')}</h2>
    <p>{t('catalog_mastery', { done: catalog.filter(c => p.attempts[c.id]?.some(a => a.is_correct)).length, total: catalog.length })}</p>
    <div className="challenge-category-grid">{CLASSIC_CATEGORIES.map((category, i) => {
      const pool = catalog.filter(c => c.category === category), results = first.filter(r => r.category === category);
      const done = results.filter(r => pool.some(c => c.id === r.challenge_id)).length;
      return <button className="challenge-panel challenge-category-button" key={category} onClick={() => requestStart(category)}><CategoryIcon index={i} /><strong>{t(`category.${category}`)}</strong><span>{done} / {pool.length}</span><small>{t('difficulty_range')} · {accuracy(results)}%</small></button>;
    })}</div>
    <section className="rival-series"><h2>{t('rival_series')}</h2>
      {OPPONENTS.map(o => {
        const series = catalog.filter(c => c.rule.type === 'rival' && c.rule.opponent === o.id);
        const done = series.filter(c => p.attempts[c.id]?.some(a => a.is_correct)).length;
        return <button className="challenge-panel rival-series-row" key={o.id} onClick={() => requestStart(`rival_${o.id}`)}>
          <BotAvatar opponent={o.id} /><span><strong>{t(`series.${o.id}`)}</strong><small>{o.name} · {t('rival_progress', {done, total: series.length})}</small></span><span aria-hidden="true">›</span>
        </button>;
      })}
    </section>
    <button className="challenge-panel challenge-review" disabled={!mistakes(p).length} onClick={() => requestStart('review')}><span aria-hidden="true">↶</span><span><strong>{t('review')}</strong><small>{mistakes(p).length ? t('review_hint', { count: mistakes(p).length }) : t('review_empty')}</small></span><span aria-hidden="true">›</span></button>
    <section className="challenge-panel"><h2>{t('mixed')}</h2><button className="btn btn--secondary btn--block" onClick={() => requestStart('mixed')}>{t('start')}</button><p className="challenge-note">{t('generated_hint')}</p><div className="button-row"><button className="btn btn--ghost" onClick={() => requestStart('generated_hand')}>{t('generated_hand')}</button><button className="btn btn--ghost" onClick={() => requestStart('generated_winner')}>{t('generated_winner')}</button><button className="btn btn--ghost" onClick={() => requestStart('generated_pot')}>{t('generated_pot')}</button></div></section>
    <details className="challenge-panel"><summary>{t('profile')}</summary><ProgressStats progress={p} />{(['beginner','intermediate','advanced'] as const).map(d => { const results = first.filter(r => r.difficulty === d); return <p key={d}>{t(`difficulty.${d}`)}: {correctCount(results)}/{results.length} · {accuracy(results)}%</p>; })}<p>{t('daily_marks', { count: Object.values(p.daily).filter(d => d.completed).length })}</p>{Object.keys(p.daily).length > 0 && <><h2>{t('history')}</h2>{Object.entries(p.daily).sort(([a],[b]) => b.localeCompare(a)).slice(0,7).map(([key,r]) => <p key={key}>{t('daily_history', { day: key.split(':')[0], correct: correctCount(r.first), total: r.first.length, suffix: r.completed ? ' ✓' : t('daily_partial') })}</p>)}</>}</details>
    <p className="challenge-note">{owner.current && PVP_URL ? 'После подключения учебный прогресс синхронизируется с вашим аккаунтом.' : t('local_note')}</p>
  </>;
  return <main className="challenges-screen"><nav className="challenges-nav"><button className="btn btn--ghost" onClick={onExit}>‹ {t('back')}</button>{page === 'task' && <button className="btn btn--ghost" onClick={() => setPage('menu')}>{t('menu')}</button>}</nav>{syncError && <p role="status">Не удалось синхронизировать задачи. Повторим при подключении. <button className="btn btn--ghost" onClick={() => window.dispatchEvent(new Event(TRAINING_EDIT))}>Повторить сейчас</button></p>}{saveError && <section className="challenge-panel" role="alert"><p>{t('save_error')}</p><button className="btn btn--secondary btn--block" onClick={() => update(p)}>{t('retry_save')}</button></section>}{error && <p role="alert">{t('error')}</p>}{content}{pending && <ConfirmDialog title={t(pending === 'reset' ? 'reset_title' : 'replace_title')} text={t(pending === 'reset' ? 'reset_text' : 'replace_text')} confirmLabel={t(pending === 'reset' ? 'reset' : 'replace')} cancelLabel={t('cancel')} onCancel={() => setPending(null)} onConfirm={() => { if (pending === 'reset') { update({ ...emptyProgress(data.version), reset_at: Date.now() }); setBlocked(false); } else start(pending); setPending(null); }} />}</main>;
}
function DailyFirst({ progress: p, day }: { progress: Progress; day: string }) {
  const r = p.daily[dailyKey(day, p.catalog_version)];
  return r ? <div className="challenge-daily-first"><p>{t('daily_first', { correct: correctCount(r.first), suffix: r.completed ? ' ✓' : t('daily_partial') })}</p><small>{t('daily_replay')}</small></div> : null;
}
function CategoryIcon({ index }: { index: number }) {
  const paths = ['M4 10l4-6h8l4 6-2 2H6z M5 16h14 M7 20h10', 'M8 3h8v9a4 4 0 0 1-8 0z M8 5H3v3a5 5 0 0 0 5 5 M16 5h5v3a5 5 0 0 1-5 5 M12 16v4 M7 21h10', 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20 M12 6a6 6 0 1 0 0 12 6 6 0 0 0 0-12 M12 10a2 2 0 1 0 0 4 2 2 0 0 0 0-4', 'M6 2h12a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2 M8 7h8 M8 12h1 M14 12h1 M8 17h1 M14 17h1'];
  return <svg className="challenge-category-icon" width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={paths[index]} /></svg>;
}
