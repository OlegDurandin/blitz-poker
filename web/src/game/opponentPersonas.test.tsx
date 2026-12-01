import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { OpponentPicker } from '../components/OpponentPicker';
import type { ActionRecord, PlayerView, TableView } from '../engine/types';
import { observeOpponent } from './opponentReview';
import { chooseLine, speechDelay, speechEvent, type SpeechKind } from './opponentSpeech';
import lines from './locales/opponent-lines.ru.json';
import { OPPONENTS } from './opponents';
import { parseStats, recordResult, recordTableMeetings } from './storage';
import { tableMeetings } from './rivalry';

vi.mock('../profile/api', () => ({ accountKey: () => null }));

function action(kind: ActionRecord['kind'], seat: ActionRecord['seat'], to = 0, street: ActionRecord['street'] = 'preflop'): ActionRecord {
  return { kind, seat, street, amount: to, to, all_in: false };
}
const view = { match_id: 'm', kind: 'standard', opponent: 'tight', hand_number: 1, bb: 20,
  actions: [action('small_blind', 'bot', 10), action('big_blind', 'human', 20)], result: null, outcome: null } as PlayerView;

describe('character reactions', () => {
  it('spaces reactions and preserves the final line across the result transition', () => {
    const previous = { event: 'one', at: 1000 };
    expect(speechDelay(undefined, 'one', 'start', 10)).toBe(0);
    expect(speechDelay(previous, 'one', 'call', 12000)).toBeNull();
    expect(speechDelay(previous, 'two', 'raise', 9999)).toBeNull();
    expect(speechDelay(previous, 'two', 'raise', 10000)).toBe(0);
    expect(speechDelay(previous, 'two', 'loss', 4000)).toBe(6000);
  });
  it('covers ten events in five local voices, with a choice different from the last line', () => {
    const kinds: SpeechKind[] = ['start','bet','raise','call','fold','bigWin','bigLoss','split','win','loss'];
    for (const { id } of OPPONENTS) for (const kind of kinds) {
      expect(new Set(lines[id][kind]).size).toBeGreaterThanOrEqual(2);
      const first = chooseLine(id, kind, undefined, () => 0);
      expect(chooseLine(id, kind, first, () => 0)).not.toBe(first);
    }
  });
  it('reacts only to published bot actions and settled outcomes', () => {
    expect(speechEvent(view, false)?.kind).toBe('start');
    for (const kind of ['bet', 'raise', 'call', 'fold'] as const) {
      expect(speechEvent({ ...view, actions: [action(kind, 'bot')] }, false)?.kind).toBe(kind);
      expect(speechEvent({ ...view, actions: [action(kind, 'human')] }, false)).toBeNull();
    }
    for (const kind of ['duel', 'tutorial'] as const) expect(speechEvent({ ...view, kind }, true)).toBeNull();
    const won = { ...view, outcome: { winner: 'bot', pot: 240, net: [-120, 120] } } as PlayerView;
    expect(speechEvent(won, false)).toBeNull();
    expect(speechEvent(won, true)?.kind).toBe('bigWin');
    expect(speechEvent({ ...won, outcome: { ...won.outcome!, winner: 'human', net: [120,-120] } }, true)?.kind).toBe('bigLoss');
    expect(speechEvent({ ...won, outcome: { ...won.outcome!, winner: null } }, true)?.kind).toBe('split');
    for (const outcome of ['win','loss'] as const) {
      expect(speechEvent({ ...view, result: { outcome } } as PlayerView, true)?.kind).toBe(outcome === 'win' ? 'loss' : 'win');
    }
  });
  it('assigns a split side pot to a bot that shared it', () => {
    const ring = { table_id:'table', hand_number: 2, bb: 20, seats: [{type:'player'},{type:'bot',opponent:'alex'},{type:'bot',opponent:'tight'}],
      actions: [], outcome: {pot: 800, net:[100,-180,80],pots:[{winners:[0]}, {winners:[0,2]}]}} as unknown as TableView;
    expect(speechEvent(ring, true)).toMatchObject({who:'tight',kind:'split'});
  });
});

it('counts public opportunities, excludes blinds, omitted seats, returns and unfinished hands', () => {
  const hands = [
    { number: 1, start_stacks: [600,600], outcome: {}, actions: [
      action('small_blind','human',10),action('big_blind','bot',20),action('raise','human',60),
      action('call','bot',60),action('check','bot',0,'flop'),action('bet','human',60,'flop'),
      action('fold','bot',0,'flop'),action('return','human',0,'flop')] },
    { number: 2, start_stacks: [600,600], outcome: {}, actions: [
      action('small_blind','bot',10),action('big_blind','human',20),action('raise','bot',50),action('fold','human',20)] },
    { number: 3, start_stacks: [100,0], outcome: {}, actions: [] },
    { number: 4, start_stacks: [100,100], outcome: null, actions: [] },
  ];
  expect(observeOpponent(hands, 'bot')).toMatchObject({hands:2, vpip:2, pfr:1, decisions:4, attacks:1, facing:3, calls:1, folds:1, example:{hand:1}});
});

it('keeps old totals, updates streaks, persists only real results and deduplicates tables and solo', () => {
  const old = parseStats(JSON.stringify({byOpponent:{alex:{win:7,loss:4,draw:1}}}));
  expect(old.byOpponent.alex?.timeline).toBeUndefined();
  let s = old;
  for (const [i, o] of (['win','win','draw','loss','win','loss','loss'] as const).entries())
    s = recordResult(s, String(i), o, undefined, 'alex');
  const meetings = tableMeetings({seats:[{type:'player'},{type:'bot',opponent:'alex'},{type:'bot',opponent:'tight'}],
    result:{places:[2,2,1]},me:0} as TableView);
  const updated = recordTableMeetings(s, 'mixed', meetings);
  expect(recordTableMeetings(updated,'mixed',meetings)).toBe(updated);
  expect(recordResult(updated,'0','win',undefined,'alex')).toBe(updated);
  expect(parseStats(JSON.stringify(updated)).byOpponent).toEqual({alex:{win:10,loss:7,draw:3,
    timeline:{tracked:8,current:0,best:2,recent:['loss','win','loss','loss','draw']}},
    tight:{win:0,loss:1,draw:0,timeline:{tracked:1,current:-1,best:0,recent:['loss']}}});
});

it('shows each character, four measured scales and a distinct difficulty in the picker', () => {
  for (const o of OPPONENTS) {
    const html = renderToStaticMarkup(<OpponentPicker selected={o.id} stats={parseStats(null)} onClose={()=>{}} onSelect={()=>{}}/>);
    expect(html.match(/<meter /g)).toHaveLength(4);
    expect(html).toContain(o.practice);
    expect(html).toContain('Сложность:');
    expect(html).toContain('Пока нет завершённых встреч');
  }
});
