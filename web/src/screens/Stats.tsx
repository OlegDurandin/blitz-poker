import { beatenCount, COLLECTION_AWARD } from '../game/rivalAwards';
import { useRef } from 'react';
import { platform } from '../platform';
import { BotAvatar } from '../components/icons';
import { plural } from '../game/format';
import { OPPONENTS, botName } from '../game/opponents';
import { useScrollMemory } from '../game/scroll';
import { winRate, type ArchivedMatch, type Stats as StatsData } from '../game/storage';

interface Props {
  stats: StatsData;
  matches: ArchivedMatch[];
  /** Archive records that could not be read. */
  skipped: number;
  onBack: () => void;
  onOpenMatch: (m: ArchivedMatch) => void;
}

const RESULT_LABEL = { win: 'Победа', loss: 'Поражение', draw: 'Ничья' } as const;

export function matchLabel(m: ArchivedMatch): string {
  return m.status === 'abandoned' || !m.outcome ? 'Прерван' : RESULT_LABEL[m.outcome];
}

export function matchDate(m: ArchivedMatch): string {
  return new Date(m.endedAt).toLocaleString('ru-RU', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function finishedHands(m: ArchivedMatch): number {
  return m.hands.filter((h) => h.outcome).length;
}

export function Stats({ stats, matches, skipped, onBack, onOpenMatch }: Props) {
  const scroll = useRef<HTMLElement>(null);
  const withBanner = platform.name === 'vk' && import.meta.env.VITE_VK_BANNER_ADS === '1';
  useScrollMemory('stats', withBanner ? scroll : undefined);
  const rate = winRate(stats);
  return (
    <main ref={scroll} className={withBanner ? 'history stats stats--vk-banner' : 'history stats'}>
      <header className="screen-header">
        <button className="btn btn--ghost btn--small" onClick={onBack} aria-label="Назад">
          ← Назад
        </button>
        <h1 className="screen-header__title">Статистика</h1>
      </header>

      <section className="stats-card" aria-label="Итоги матчей">
        <dl className="stats-card__grid">
          <div>
            <dt>Победы</dt>
            <dd className="tone-win">{stats.wins}</dd>
          </div>
          <div>
            <dt>Поражения</dt>
            <dd>{stats.losses}</dd>
          </div>
          <div>
            <dt>Ничьи</dt>
            <dd>{stats.draws}</dd>
          </div>
          <div>
            <dt>Прервано</dt>
            <dd>{stats.abandoned}</dd>
          </div>
        </dl>
        <dl className="stats-list">
          <div>
            <dt>Доля побед</dt>
            <dd>{rate === null ? '—' : `${Math.round(rate * 100)}%`}</dd>
          </div>
          <div>
            <dt>Текущая серия побед</dt>
            <dd>{stats.currentStreak}</dd>
          </div>
          <div>
            <dt>Лучшая серия побед</dt>
            <dd>{stats.bestStreak}</dd>
          </div>
          <div>
            <dt>Раздач сыграно</dt>
            <dd>{stats.handsPlayed}</dd>
          </div>
          <div>
            <dt>Самый крупный выигранный банк</dt>
            <dd>{stats.biggestPot || '—'}</dd>
          </div>
        </dl>
        <p className="stats__note">
          Доля побед — победы среди матчей, закончившихся победой или поражением. Ничьи и прерванные матчи в неё не
          входят. Обучение не учитывается.
        </p>
      </section>

      {OPPONENTS.some((o) => stats.byOpponent[o.id]) && (
        <>
          <h2 className="stats__heading">По соперникам</h2>
          <p className="stats__note">{beatenCount(stats.byOpponent) === 5 && '✓ '}{COLLECTION_AWARD} · {beatenCount(stats.byOpponent)} / 5</p>
          <ul className="stats-card vs-list">
            {OPPONENTS.filter((o) => stats.byOpponent[o.id]).map((o) => {
              const r = stats.byOpponent[o.id]!;
              return (
                <li key={o.id} className="vs-list__row">
                  <BotAvatar opponent={o.id} />
                  <span className="vs-list__name">
                    {o.name}
                    <span className="history__sub">{o.style}</span>
                  </span>
                  <span className="vs-list__score" aria-label={`Победы ${r.win}, поражения ${r.loss}, ничьи ${r.draw}`}>
                    <span className="tone-win">{r.win}</span> – <span>{r.loss}</span>
                    {r.draw > 0 && <span className="history__sub"> · {r.draw} н.</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        </>
      )}

      <h2 className="stats__heading">Последние матчи</h2>
      {skipped > 0 && (
        <p className="stats__warning" role="status">
          {skipped} {plural(skipped, 'запись не удалось', 'записи не удалось', 'записей не удалось')} прочитать. Остальная
          история на месте.
        </p>
      )}
      {matches.length === 0 ? (
        <p className="history__empty">Здесь появятся сыгранные матчи.</p>
      ) : (
        <ol className="history__list">
          {matches.map((m) => {
            const n = finishedHands(m);
            const label = matchLabel(m);
            const tone = m.outcome === 'win' && m.status === 'completed' ? 'tone-win' : m.outcome === 'loss' && m.status === 'completed' ? 'tone-loss' : '';
            return (
              <li key={m.id} className="history__item">
                <button
                  className="history__row"
                  onClick={() => onOpenMatch(m)}
                  aria-label={`${label}, соперник ${botName(m.opponent)}, ${matchDate(m)}, ${n} ${plural(n, 'раздача', 'раздачи', 'раздач')}. Открыть раздачи`}
                >
                  <span className="history__main">
                    <span className={tone}>{label}</span>
                    <span className="history__sub">Соперник: {botName(m.opponent)}</span>
                    <span className="history__sub">
                      {matchDate(m)} · {n} {plural(n, 'раздача', 'раздачи', 'раздач')}
                    </span>
                  </span>
                  <span className="history__score" aria-label={`Стеки: вы ${m.finalStacks[0]}, бот ${m.finalStacks[1]}`}>
                    {m.finalStacks[0]} : {m.finalStacks[1]}
                  </span>
                  <span className="history__chevron" aria-hidden="true">
                    ›
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </main>
  );
}
