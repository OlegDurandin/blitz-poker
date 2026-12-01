import { BotAvatar } from '../components/icons';
import { botName } from '../game/opponents';
import { Segments } from './Segments';
import { useEffect, useRef, useState } from 'react';
import { PlayingCard } from '../components/PlayingCard';
import type { Card, Category } from '../engine/types';
import { CATEGORY_NAME, cardName, describeHand } from '../game/format';
import { showdownReason } from '../game/showdown';
import { percent, percentInput, t } from './i18n';
import type { Answer, Attempt, Challenge, Feedback, RiverAction } from './types';
const categories = Object.keys(CATEGORY_NAME) as Category[];
const ranks = '23456789TJQKA'.split('');
const deck = ranks.flatMap(r => 'shdc'.split('').map(s => r + s));
export function answerLabel(a: Answer): string {
  switch (a.type) {
    case 'action': return t(`action.${a.value}`);
    case 'category': return CATEGORY_NAME[a.value];
    case 'players': return a.value.map(n => t('player', { n: n + 1 })).join(', ');
    case 'cards': return a.value.map(cardName).join(', ');
    case 'number': return String(a.value);
    case 'choice': return t(a.value ? 'yes' : 'no');
  }
}
export function ChallengeTask({ challenge: c, index, total, attempt, feedback, onAnswer, onNext }: {
  challenge: Challenge; index: number; total: number; attempt?: Attempt; feedback: Feedback | null;
  onAnswer: (answer: Answer, elapsed: number) => void; onNext: () => void;
}) {
  const [selected, setSelected] = useState<Answer | null>(null);
  const [input, setInput] = useState('');
  const [focus, setFocus] = useState(0);
  const began = useRef(Date.now());
  const heading = useRef<HTMLHeadingElement>(null);
  const result = useRef<HTMLElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  useEffect(() => { if (feedback) result.current?.focus(); }, [feedback]);
  const known = [...c.board, ...c.players.flat()];
  const chosenCards = selected?.type === 'cards' ? selected.value : [];
  const chosenPlayers = selected?.type === 'players' ? selected.value : [];
  const toggleCards = (cards: Card[]) => {
    const remove = cards.every(card => chosenCards.includes(card));
    setSelected({ type: 'cards', value: remove ? chosenCards.filter(card => !cards.includes(card)) : [...new Set([...chosenCards, ...cards])] });
  };
  const handSelection = c.rule.type === 'hand' && c.answer_spec === 'card_selection';
  const significant = new Set(feedback?.solution.hands[focus]?.best ?? []);
  const showCard = (card: Card) => {
    const image = <PlayingCard card={card} size="sm" bestMine={Boolean(feedback && significant.has(card))} dim={Boolean(feedback && !significant.has(card))} />;
    return handSelection && !feedback ? <button type="button" className="challenge-card-choice" key={card} aria-pressed={chosenCards.includes(card)} aria-label={cardName(card)} onClick={() => toggleCards([card])}>{image}</button> : <span key={card}>{image}</span>;
  };
  const values: Record<string, string | number> = c.rule.type === 'pot_odds' ? { pot: c.rule.pot, call: c.rule.call, threshold: percent(feedback?.solution.threshold_bps ?? 0), equity: percent(c.rule.equity_bps ?? 0) } : {};
  const parsed = c.answer_spec === 'numeric' ? (c.rule.type === 'pot_odds' ? percentInput(input) : /^\d{1,2}$/.test(input.trim()) && Number(input) <= 52 ? Number(input) : null) : null;
  const answer = c.answer_spec === 'numeric' ? parsed === null ? null : { type: 'number' as const, value: parsed } : selected;
  const canAnswer = answer && (answer.type !== 'cards' || !handSelection || answer.value.length === 5) && (answer.type !== 'players' || answer.value.length > 0);
  const rival = c.rule.type === 'rival' ? c.rule : null;
  const actions: RiverAction[] = rival?.model.type === 'facing_bet' ? ['fold', 'call'] : ['check', 'bet'];
  const actionValues = feedback?.solution.action_values ?? [];
  const tied = actionValues.length === 2 && actionValues[0][1] === actionValues[1][1];
  return <article className="challenge-task">
    <div className="challenge-eyebrow"><span>{t('task_number', { index: index + 1, total })}</span><span>{t(`difficulty.${c.difficulty}`)}</span></div>
    <Segments done={index + (feedback ? 1 : 0)} total={total} />
    <span className="challenge-category">{t(`category.${c.category}`)}</span>
    <h1 ref={heading} tabIndex={-1}>{t(c.question_key, { target: c.rule.type === 'outs' ? t(`target.${c.rule.target}`) : '' })}</h1>
    {rival && <section className="challenge-panel rival-model">
      <div className="rival-model-heading"><BotAvatar opponent={rival.opponent} /><strong>{botName(rival.opponent)} · {t(`series.${rival.opponent}`)}</strong></div>
      <p>{t(rival.model.type === 'facing_bet' ? 'rival.facing' : 'rival.checked', {
        pot: rival.pot, wager: rival.wager, pct: rival.model.type === 'facing_bet' ? rival.model.bluff_pct : rival.model.fold_pct,
      })} {rival.model.type === 'after_check' && t(rival.model.wins_showdown ? 'rival.value' : 'rival.air')}</p>
      <small>{t('rival.equal')}</small>
    </section>}
    {c.rule.type === 'outs' && <p className="challenge-note">{t('outs_assumptions')}</p>}
    {c.rule.type === 'pot_odds' ? <section className="challenge-math" aria-label={t('category.pot_odds')}><p>{t('pot', values)}</p>{c.rule.equity_bps !== null && <strong>{t('equity', values)}</strong>}<p className="challenge-note">{t('assumptions')}</p></section> : <section className="challenge-felt" aria-label={t('board')}>
      {c.players.length > 1 && <div className="challenge-player"><p>{t('player', { n: 1 })}</p><div className="challenge-cards">{c.players[0].map(showCard)}</div></div>}
      <div><p>{t('board')}</p><div className="challenge-cards">{c.board.map(showCard)}</div></div>
      <div className="challenge-players">{c.players.slice(c.players.length > 1 ? 1 : 0).map((cards, i) => <div key={i} className="challenge-player"><div className="challenge-cards">{cards.map(showCard)}</div><p>{c.players.length === 1 ? t('hand') : t('player', { n: i + 2 })}</p></div>)}</div>
    </section>}
    {!feedback && <form onSubmit={event => { event.preventDefault(); if (canAnswer && answer) onAnswer(answer, Date.now() - began.current); }}>
      {c.answer_spec === 'single_choice' && <div className="challenge-options" role="group" aria-label={t(c.question_key)}>
        {rival ? actions.map(value => <button key={value} type="button" className="challenge-option" aria-pressed={selected?.type === 'action' && selected.value === value} onClick={() => setSelected({type: 'action', value})}>{t(`action.${value}`)}{(value === 'bet' || value === 'call') && ` ${rival.wager}`}</button>) : c.rule.type === 'hand' ? categories.map(category => <button type="button" key={category} className="challenge-option" aria-pressed={selected?.type === 'category' && selected.value === category} onClick={() => setSelected({ type: 'category', value: category })}>{CATEGORY_NAME[category]}</button>) : [true, false].map(choice => <button type="button" key={String(choice)} className="challenge-option" aria-pressed={selected?.type === 'choice' && selected.value === choice} onClick={() => setSelected({ type: 'choice', value: choice })}>{t(choice ? 'yes' : 'no')}</button>)}
      </div>}
      {c.answer_spec === 'player_selection' && <><p className="challenge-note">{t('select_players')}</p><div className="challenge-options" role="group" aria-label={t('question.winners')}>{c.players.map((_, i) => <button type="button" key={i} className="challenge-option" aria-pressed={chosenPlayers.includes(i)} onClick={() => setSelected({ type: 'players', value: chosenPlayers.includes(i) ? chosenPlayers.filter(n => n !== i) : [...chosenPlayers, i] })}>{t('player', { n: i + 1 })}</button>)}</div></>}
      {c.answer_spec === 'card_selection' && <>
        {c.rule.type === 'outs' && <fieldset className="challenge-deck"><legend>{t('unknown_cards')}</legend>{ranks.map(rank => {
          const available = deck.filter(card => card[0] === rank && !known.includes(card));
          return <div key={rank} className="challenge-deck-row"><button type="button" aria-label={t('rank_group', { rank })} disabled={!available.length} aria-pressed={available.length > 0 && available.every(card => chosenCards.includes(card))} onClick={() => toggleCards(available)}>{rank === 'T' ? '10' : rank}</button>{available.map(card => <button type="button" key={card} className="challenge-card-choice" aria-label={cardName(card)} aria-pressed={chosenCards.includes(card)} onClick={() => toggleCards([card])}><PlayingCard card={card} size="xs" /></button>)}</div>;
        })}</fieldset>}
        <p className="challenge-note" aria-live="polite">{t('select_cards', { count: chosenCards.length })}</p>
      </>}
      {c.answer_spec === 'numeric' && <label className="challenge-input">{t(c.rule.type === 'pot_odds' ? 'percent' : 'outs_number')}<input value={input} inputMode={c.rule.type === 'pot_odds' ? 'decimal' : 'numeric'} autoComplete="off" onChange={event => setInput(event.target.value)} />{c.rule.type === 'pot_odds' && <small>{t('rounding')}</small>}</label>}
      <button className="btn btn--primary btn--block" disabled={!canAnswer} type="submit">{t('confirm')}</button>
    </form>}
    {feedback && <section ref={result} tabIndex={-1} className={`challenge-feedback ${feedback.is_correct ? 'is-correct' : 'is-incorrect'}`} aria-live="polite">
      <h2>{t(feedback.is_correct ? 'correct' : 'incorrect')}</h2>
      {attempt && <p>{t('your_answer', { answer: attempt.answer.type === 'number' && c.rule.type === 'pot_odds' ? percent(attempt.answer.value) + '%' : answerLabel(attempt.answer) })}</p>}
      <h3>{t('answer')}</h3>
      <strong>{tied ? t('rival.tie') : feedback.solution.answer.type === 'number' && c.rule.type === 'pot_odds' ? percent(feedback.solution.answer.value) + '%' : answerLabel(feedback.solution.answer)}</strong>
      <p>{t(c.explanation_key, values)}</p>
      {actionValues.length > 0 && <div className="rival-ev"><h3>{t('rival.units')}</h3>
        {actionValues.map(([action, units]) => <p key={action}>{t(`action.${action}`)} · {(units / 100).toLocaleString('ru-RU', {signDisplay: 'exceptZero'})}</p>)}
      </div>}
      {c.rule.type === 'winners' && feedback.solution.hands.length === 2 && feedback.solution.answer.type === 'players' && <p>{showdownReason([feedback.solution.hands[0], feedback.solution.hands[1]], feedback.solution.answer.value.length > 1 ? null : feedback.solution.answer.value[0] === 0 ? 'human' : 'bot')}</p>}
      {!rival && feedback.solution.hands.map((hand, i) => <div key={i}><button className="btn btn--ghost" aria-pressed={focus === i} onClick={() => setFocus(i)}>{t('highlight', { n: i + 1 })}</button><p>{t('solution_hand', { n: i + 1, hand: describeHand(hand) })}</p><div className="challenge-cards">{hand.best.map(card => <PlayingCard key={card} card={card} size="xs" bestMine={focus === i} />)}</div></div>)}
      {c.rule.type === 'outs' && <><p>{t('solution_outs', { count: feedback.solution.outs.length, unseen: 52 - known.length, percent: (feedback.solution.outs.length / (52 - known.length) * 100).toLocaleString('ru-RU', { maximumFractionDigits: 2 }) })}</p><p>{t('outs_highlight')}</p><div className="challenge-cards challenge-cards--wrap">{feedback.solution.outs.length ? feedback.solution.outs.map(card => <PlayingCard key={card} card={card} size="xs" bestMine />) : t('no_outs')}</div></>}
      {c.rule.type === 'pot_odds' && <><p className="challenge-formula">{t('solution_pot', values)}</p>{c.rule.equity_bps !== null && <p>{t('solution_ev', { ...values, ev: ((c.rule.equity_bps * (c.rule.pot + c.rule.call) - 10000 * c.rule.call) / 10000).toLocaleString('ru-RU', { maximumFractionDigits: 4 }) })}</p>}</>}
      <button className="btn btn--primary btn--block" onClick={onNext}>{t(index + 1 === total ? 'finish' : 'next')}</button>
    </section>}
  </article>;
}
