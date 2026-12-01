import { useEffect, useState } from 'react';
import { accountKey, personal, syncLocal, type Profile } from '../profile/api';
import { RIVAL_AWARDS } from '../game/rivalAwards';
import type { Rivalry } from '../game/rivalry';
import type { Opponent } from '../engine/types';
import { DIFFICULTY_LABEL, OPPONENTS, type OpponentInfo } from '../game/opponents';
import { plural } from '../game/format';
import type { Stats } from '../game/storage';
import { Dialog } from './Dialog';
import { BotAvatar } from './icons';

interface Props {
  selected: Opponent;
  stats: Stats;
  onSelect: (id: Opponent) => void;
  onClose: () => void;
}

export function Difficulty({ level }: { level: OpponentInfo['difficulty'] }) {
  return (
    <span className="difficulty" aria-label={`Сложность: ${DIFFICULTY_LABEL[level].toLowerCase()}`}>
      {[1, 2, 3].map((i) => (
        <i key={i} className={i <= level ? 'is-on' : ''} aria-hidden="true" />
      ))}
      <span aria-hidden="true">{DIFFICULTY_LABEL[level]}</span>
    </span>
  );
}

const SCALE_LABELS = ['Агрессивность', 'Осторожность', 'Склонность к коллу', 'Блеф на ривере'];
const OUTCOMES = { win: 'Победа', loss: 'Поражение', draw: 'Ничья' };

function RivalryRecord({ record }: { record?: Rivalry }) {
  const count = record ? record.win + record.loss + record.draw : 0;
  if (!record || !count) return <p>Пока нет завершённых встреч.</p>;
  const t = record.timeline;
  return <>
    <p>{count} {plural(count, 'матч', 'матча', 'матчей')} · побед {record.win} · поражений {record.loss} · ничьих {record.draw}</p>
    <p>Победы — {Math.round(100 * record.win / count)}% всех встреч.</p>
    {t && <>
      <p>{t.current === 0 ? 'Последняя встреча — ничья.' :
        `Сейчас ${Math.abs(t.current)} ${t.current > 0 ? plural(t.current, 'победа', 'победы', 'побед') : plural(-t.current, 'поражение', 'поражения', 'поражений')} подряд.`}
        {' '}Лучшая серия побед — {t.best}.</p>
      <small>Последние встречи</small>
      <ol className="rivalry-recent" aria-label="Последние встречи, от старой к новой">
        {t.recent.map((o, i) => <li key={i} className={`rivalry-${o}`}>{OUTCOMES[o]}</li>)}
      </ol>
    </>}
    {(!t || t.tracked < count) && <small>Серии учитывают встречи с известным порядком результатов.</small>}
  </>;
}

export function OpponentPicker({ selected, stats, onSelect, onClose }: Props) {
  const [picked, setPicked] = useState(selected);
  const owner = accountKey();
  const [response, setResponse] = useState<{ owner: string; records?: Profile['rivalries'] }>();
  const account = response?.owner === owner ? response?.records : undefined;
  const [source, setSource] = useState<'account' | 'device'>(owner ? 'account' : 'device');
  const loading = response?.owner !== owner;
  useEffect(() => {
    if (!owner) return;
    let active = true;
    const load = async () => {
      await syncLocal().catch(() => {});
      const p = await personal<Profile>('profile').catch(() => undefined);
      if (active && accountKey() === owner) setResponse({ owner, records: p?.rivalries });
    };
    void load();
    return () => { active = false; };
  }, [owner]);
  const o = OPPONENTS.find(bot => bot.id === picked)!;
  const record = (owner && source === 'account' ? account : stats.byOpponent)?.[picked];
  return <Dialog title="Выбор соперника" onClose={onClose}>
    <div className="persona-heading"><h2 className="surface__title">Выберите соперника</h2>
      <button className="btn btn--ghost" onClick={onClose} aria-label="Закрыть">×</button></div>
    <div className="persona-roster" role="group" aria-label="Соперники">
      {OPPONENTS.map(bot => <button key={bot.id} aria-pressed={picked === bot.id}
        onClick={() => setPicked(bot.id)}><BotAvatar opponent={bot.id} />{bot.name.replace('Бот ', '')}</button>)}
    </div>
    <section className="persona-card" style={{ borderColor: o.color }}>
      <div className="persona-id"><BotAvatar opponent={o.id} /><div><h3>{o.name}</h3>
        <span>{o.style}</span></div><Difficulty level={o.difficulty} /></div>
      <p>{o.description}</p>
      <dl className="persona-scales">{o.scales.map((value, i) => <div key={i}>
        <dt>{SCALE_LABELS[i]}</dt><dd><meter aria-label={SCALE_LABELS[i]} min={0} max={100} value={value}
          style={{ accentColor: o.color }} />{value}%</dd>
      </div>)}</dl>
      <details className="persona-method"><summary>Как измерен стиль</summary><p>
        В дуэлях измерены агрессия после флопа, фолд и колл при доплате. Блеф — ставка с незакрывшимся дро после чека на ривере, 300 повторов одной позиции.
      </p></details>
      <dl className="persona-traits"><dt>Сильная сторона</dt><dd>{o.strength}</dd>
        <dt>Слабая сторона</dt><dd>{o.weakness}</dd><dt>Кому подойдёт</dt><dd>{o.practice}</dd></dl>
    </section>
    <section className="persona-record"><h3>Ваши встречи</h3>
      <small>За общим столом сравниваем ваше итоговое место с местом бота.</small>
      {owner && <div className="segmented" role="group" aria-label="Источник результатов">
        <button aria-pressed={source === 'account'} className={source === 'account' ? 'is-on' : ''} onClick={() => setSource('account')}>Аккаунт</button>
        <button aria-pressed={source === 'device'} className={source === 'device' ? 'is-on' : ''} onClick={() => setSource('device')}>На устройстве</button>
      </div>}
      {owner && source === 'account' && !account
        ? <p>{loading ? 'Загружаем историю…' : 'История аккаунта сейчас недоступна.'}</p>
        : <><RivalryRecord record={record} /><p className="rival-award">{record?.win ? '✓' : '○'} {RIVAL_AWARDS[picked]} · {record?.win ? 'открыто' : 'впереди'}</p></>}
    </section>
    <button className="btn btn--primary btn--block persona-choose" onClick={() => onSelect(picked)}>
      Выбрать · {o.name.replace('Бот ', '')}
    </button>
  </Dialog>;
}
