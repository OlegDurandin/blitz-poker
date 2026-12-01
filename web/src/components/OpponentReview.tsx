import type { Opponent, Seat } from '../engine/types';
import { botName } from '../game/opponents';
import { observeOpponent, type ObservedHand } from '../game/opponentReview';
import { actionLabel, STREET_NAME } from '../game/format';

export function OpponentReview({ opponent, seat, hands }: {
  opponent: Opponent; seat: Seat | number; hands: readonly ObservedHand[];
}) {
  const s = observeOpponent(hands, seat);
  const metrics = [
    ['Вошёл в банк добровольно', s.vpip, s.hands], ['Повысил на префлопе', s.pfr, s.hands],
    ['Поставил или повысил', s.attacks, s.decisions], ['Уравнял при доплате', s.calls, s.facing],
    ['Сбросил при доплате', s.folds, s.facing],
  ] as const;
  const e = s.example;
  return <details className="opponent-review">
    <summary>{botName(opponent)} · разбор игры</summary>
    {s.hands < 20 && <p>Малая выборка. Частоты относятся только к этому матчу.</p>}
    <dl>{metrics.map(([label, hits, total]) => <div key={label}><dt>{label}</dt>
      <dd>{total ? `${Math.round(100 * hits / total)}% · ${hits}/${total}` : 'Нет наблюдений'}</dd>
    </div>)}</dl>
    {e && <p>Раздача №{e.hand} · {STREET_NAME[e.action.street]} · {actionLabel({ ...e.action, seat: 'bot' })}</p>}
  </details>;
}
