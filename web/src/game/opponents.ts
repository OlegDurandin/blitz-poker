// The five bots the player can choose from. Their play is defined in
// crates/bot (`style`); this file only names and describes them.

import type { Opponent } from '../engine/types';

export interface OpponentInfo {
  id: Opponent;
  name: string;
  /** Short style label shown under the name. */
  style: string;
  description: string;
  strength: string;
  weakness: string;
  practice: string;
  /** Rounded P0 HU observations: postflop AFq, fold/call facing a price,
   * and betting a missed draw on the river in the 300-seed probe. */
  scales: readonly [number, number, number, number];
  /** 1 easy, 2 medium, 3 hard — measured against the other bots, see README. */
  difficulty: 1 | 2 | 3;
  /** Avatar accent. */
  color: string;
}

export const OPPONENTS: readonly OpponentInfo[] = [
  {
    id: 'novice',
    name: 'Бот Пикси',
    style: 'Новичок',
    description: 'С любопытством смотрит следующую карту и радуется неожиданным развязкам.',
    strength: 'Недорогие ставки позволяют дойти до вскрытия.',
    weakness: 'Порой переоценивает младшую пару.',
    practice: 'Для первых дуэлей и тренировки ставок с готовой рукой.',
    scales: [47, 22, 61, 6],
    difficulty: 1,
    color: '#35D69A',
  },
  {
    id: 'station',
    name: 'Бот Сэм',
    style: 'Любит уравнивать',
    description: 'Упрямый и любопытный. Ему хочется узнать, чем закончится раздача.',
    strength: 'Часто ловит соперника на блефе.',
    weakness: 'Платит за продолжение со средними руками.',
    practice: 'Чтобы потренироваться добирать с сильной комбинацией.',
    scales: [35, 14, 76, 2],
    difficulty: 1,
    color: '#F5B83D',
  },
  {
    id: 'tight',
    name: 'Бот Тихон',
    style: 'Осторожный',
    description: 'Терпеливо ждёт момента, когда риск оправдан.',
    strength: 'Выбирает сильные стартовые руки и уверенно ставит с ними.',
    weakness: 'Часто уступает банк под давлением.',
    practice: 'Чтобы освоить игру на баттоне и кражу блайндов.',
    scales: [54, 46, 30, 4],
    difficulty: 2,
    color: '#8FB0FF',
  },
  {
    id: 'alex',
    name: 'Бот Алекс',
    style: 'Сбалансированный',
    description: 'Спокойный аналитик. Если за несколько раздач видит много коллов, реже блефует. Против частых фолдов чаще пытается забрать банк ставкой.',
    strength: 'Меняет размер ставки и учитывает прежние действия соперника.',
    weakness: 'Оценка чужого диапазона приблизительна, особенно в начале матча.',
    practice: 'Для тренировки решений против разных размеров ставок.',
    scales: [60, 32, 33, 12],
    difficulty: 3,
    color: '#6A95FF',
  },
  {
    id: 'aggressor',
    name: 'Бот Рекс',
    style: 'Агрессор',
    description: 'Любит перехватывать инициативу и задавать темп раздачи.',
    strength: 'Давит частыми ставками и повышениями.',
    weakness: 'Иногда продолжает атаку с незакрывшимся дро.',
    practice: 'Чтобы потренировать защиту и коллы против блефа.',
    scales: [69, 22, 29, 28],
    difficulty: 3,
    color: '#F48F8F',
  },
];

export const DIFFICULTY_LABEL = { 1: 'Лёгкий', 2: 'Средний', 3: 'Сложный' } as const;

const ALEX = OPPONENTS.find((o) => o.id === 'alex')!;

/** Unknown or missing ids (saves from before 1.2) mean Alex. */
export function opponentInfo(id: Opponent | null | undefined): OpponentInfo {
  return OPPONENTS.find((o) => o.id === id) ?? ALEX;
}

export function botName(id: Opponent | null | undefined): string {
  return opponentInfo(id).name;
}
