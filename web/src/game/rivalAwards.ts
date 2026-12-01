import type { Opponent } from '../engine/types';
import type { Rivalry } from './rivalry';

export const RIVAL_AWARDS: Record<Opponent, string> = {
  novice: 'Первая победа над Пикси',
  station: 'Первая победа над Сэмом',
  tight: 'Первая победа над Тихоном',
  alex: 'Первая победа над Алексом',
  aggressor: 'Первая победа над Рексом',
};
export const COLLECTION_AWARD = 'Победы над всеми пятью ботами';
export function beatenCount(records: Partial<Record<Opponent, Rivalry>>) {
  return Object.values(records).filter(record => record.win > 0).length;
}
