import type { Card, Category, Opponent, ShownHand } from '../engine/types';
export const CLASSIC_CATEGORIES = ['hand_recognition', 'winner_prediction', 'outs', 'pot_odds'] as const;
export const CATEGORIES = [...CLASSIC_CATEGORIES, 'rival_decision'] as const;
export type RiverAction = 'check' | 'bet' | 'fold' | 'call';
export type RiverModel = { type: 'facing_bet'; bluff_pct: number } | { type: 'after_check'; fold_pct: number; wins_showdown: boolean };
export type ChallengeCategory = typeof CATEGORIES[number];
export type Difficulty = 'beginner' | 'intermediate' | 'advanced';
export type Answer =
  | { type: 'action'; value: RiverAction }
  | { type: 'category'; value: Category }
  | { type: 'players'; value: number[] }
  | { type: 'cards'; value: Card[] }
  | { type: 'number'; value: number }
  | { type: 'choice'; value: boolean };
export type Rule = { type: 'rival'; opponent: Opponent; pot: number; wager: number; model: RiverModel } | { type: 'hand' | 'winners' } | { type: 'outs'; target: 'flush' | 'straight' | 'straight_or_flush' | 'full_house' | 'four_of_a_kind' } | { type: 'pot_odds'; pot: number; call: number; equity_bps: number | null };
export interface Challenge {
  id: string; version: number; category: ChallengeCategory; difficulty: Difficulty;
  board: Card[]; players: Card[][]; question_key: string; explanation_key: string;
  answer_spec: 'single_choice' | 'card_selection' | 'player_selection' | 'numeric'; rule: Rule;
}
export interface Feedback {
  is_correct: boolean;
  solution: { answer: Answer; hands: ShownHand[]; outs: Card[]; action_values?: [RiverAction, number][]; threshold_bps: number | null };
}
export interface Attempt {
  challenge_id: string; category: ChallengeCategory; difficulty: Difficulty; answer: Answer;
  is_correct: boolean; elapsed_ms: number; attempt: number; answered_at: number;
}
export type Mode = `rival_${Opponent}` | ChallengeCategory | 'daily' | 'review' | 'mixed';
export interface Session {
  id: string; mode: Mode; day: string | null; challenge_ids: string[];
  cursor: number; results: Attempt[];
}
export interface DailyResult { first_session: string; first: Attempt[]; completed: boolean }
export interface Progress {
  updated_at?: number; reset_at?: number;
  v: 1; catalog_version: number; current: Session | null;
  attempts: Record<string, Attempt[]>; daily: Record<string, DailyResult>;
  active_days: string[];
}
