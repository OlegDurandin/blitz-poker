import type { Opponent, PlayerView, TableView } from '../engine/types';
import lines from './locales/opponent-lines.ru.json';

export type SpeechKind = keyof typeof lines.alex;
export interface SpeechEvent { match: string; hand: number; key: string; who: Opponent; kind: SpeechKind }
type View = PlayerView | TableView;
export function speechEvent(view: View, settled: boolean): SpeechEvent | null {
  const ring = 'table_id' in view;
  if (!ring && view.kind !== 'standard') return null;
  const bots = ring ? view.seats.flatMap((s, seat) => s.type === 'bot' ? [{ seat, who: s.opponent }] : [])
    : [{ seat: 1, who: view.opponent }];
  const event = (who: Opponent, kind: SpeechKind): SpeechEvent => ({
    match: ring ? view.table_id : view.match_id, hand: view.hand_number, who, kind,
    key: `${view.hand_number}/${view.actions.length}/${who}/${kind}`,
  });
  if (view.result) {
    if (!ring) return view.result.outcome === 'draw' ? null
      : event(view.opponent, view.result.outcome === 'loss' ? 'win' : 'loss');
    const places = view.result.places;
    const winner = bots.find(b => places[b.seat] === 1);
    if (winner && places.filter(p => p === 1).length === 1) return event(winner.who, 'win');
    const loser = bots.find(b => places[b.seat] > 1);
    return loser ? event(loser.who, 'loss') : null;
  }
  if (view.outcome && !settled) return null;
  if (view.outcome) {
    const split = ring ? view.outcome.pots.find(p => p.winners.length > 1 && bots.some(b => p.winners.includes(b.seat))) : null;
    const sharer = ring ? bots.find(b => split?.winners.includes(b.seat)) : view.outcome.winner === null && bots[0];
    if (sharer) return event(sharer.who, 'split');
    if (view.outcome.pot >= 8 * view.bb) {
      const net = view.outcome.net;
      const involved = bots.filter(b => Math.abs(net[b.seat]) >= 4 * view.bb)
        .sort((a, b) => Math.abs(net[b.seat]) - Math.abs(net[a.seat]));
      if (involved.length) return event(involved[0].who, net[involved[0].seat] > 0 ? 'bigWin' : 'bigLoss');
    }
  }
  const action = view.actions.filter(a => a.kind !== 'return').at(-1);
  if (!action || action.kind === 'small_blind' || action.kind === 'big_blind')
    return view.hand_number === 1 && bots[0] ? event(bots[0].who, 'start') : null;
  const bot = bots.find(b => b.seat === (action.seat === 'bot' ? 1 : action.seat));
  return bot && (action.kind === 'bet' || action.kind === 'raise' || action.kind === 'call' || action.kind === 'fold')
    ? event(bot.who, action.kind) : null;
}

export const SPEECH_DURATION = 4200;
export function speechDelay(previous: { event: string; at: number } | undefined, key: string, kind: SpeechKind, now: number) {
  if (!previous) return 0;
  if (previous.event === key) return null;
  const wait = Math.max(0, previous.at + 9000 - now);
  return wait && kind !== 'win' && kind !== 'loss' ? null : wait;
}
export function chooseLine(who: Opponent, kind: SpeechKind, previous: string | undefined, random = Math.random) {
  const choices = lines[who][kind].filter(line => line !== previous);
  return choices[Math.floor(random() * choices.length)];
}
