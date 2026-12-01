import type { ActionRecord, Seat, TableAction } from '../engine/types';

// The review consumes public bets and initial stacks. No hole cards or deck.
type Action = ActionRecord | TableAction;
export interface ObservedHand {
  number: number;
  start_stacks: readonly number[];
  actions: readonly Action[];
  outcome: unknown;
}
export function observeOpponent(history: readonly ObservedHand[], seat: Seat | number) {
  const index = seat === 'human' ? 0 : seat === 'bot' ? 1 : seat;
  const stats = { hands: 0, vpip: 0, pfr: 0, decisions: 0, attacks: 0, facing: 0, calls: 0, folds: 0 };
  let example: { hand: number; action: Action } | undefined;
  for (const h of history) {
    if (!h.outcome || h.start_stacks?.[index] === 0) continue;
    stats.hands++;
    let entered = false, raised = false, price = 0, committed = 0;
    let street: Action['street'] = 'preflop';
    for (const a of h.actions) {
      if (a.street !== street) { street = a.street; price = 0; committed = 0; }
      if (a.kind === 'return') continue;
      const attack = a.kind === 'bet' || a.kind === 'raise';
      if (a.seat === seat) {
        if (a.kind !== 'small_blind' && a.kind !== 'big_blind') {
          stats.decisions++;
          if (price > committed) {
            stats.facing++;
            if (a.kind === 'call') stats.calls++;
            if (a.kind === 'fold') stats.folds++;
          }
          if (attack) stats.attacks++;
          if (street === 'preflop') {
            entered ||= attack || a.kind === 'call';
            raised ||= attack;
          }
          if ((attack || a.kind === 'call' || a.kind === 'fold') && (!example || a.amount > example.action.amount))
            example = { hand: h.number, action: a };
        }
        committed = a.to;
      }
      price = Math.max(price, a.to);
    }
    if (entered) stats.vpip++;
    if (raised) stats.pfr++;
  }
  return { ...stats, example };
}
