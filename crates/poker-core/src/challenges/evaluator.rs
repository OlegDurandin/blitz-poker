use super::domain::*;
use crate::{Card, Category, best_hand, card::full_deck, hand_value};
use std::collections::HashSet;

pub fn validate(c: &Challenge) -> Result<(), &'static str> {
    if c.version != super::CATALOG_VERSION {
        return Err("catalog_version");
    }
    let all: Vec<Card> = c
        .board
        .iter()
        .chain(c.players.iter().flatten())
        .copied()
        .collect();
    if all.iter().collect::<HashSet<_>>().len() != all.len() {
        return Err("duplicate_cards");
    }
    match &c.rule {
        Rule::Rival {
            pot, wager, model, ..
        } => {
            if c.players.len() != 1
                || c.players[0].len() != 2
                || c.board.len() != 5
                || *pot == 0
                || *wager == 0
            {
                return Err("river_scenario");
            }
            match model {
                RiverModel::FacingBet { bluff_pct } if *bluff_pct > 100 || wager > pot => {
                    return Err("river_price");
                }
                RiverModel::AfterCheck { fold_pct, .. } if *fold_pct > 100 => {
                    return Err("fold_frequency");
                }
                _ => {}
            }
        }
        Rule::Hand | Rule::Winners | Rule::Outs { .. } => {
            if c.players.is_empty() || c.players.len() > 4 || c.players.iter().any(|p| p.len() != 2)
            {
                return Err("players");
            }
            if !(3..=5).contains(&c.board.len()) {
                return Err("board");
            }
        }
        Rule::PotOdds {
            pot,
            call,
            equity_bps,
        } => {
            if !all.is_empty()
                || *pot == 0
                || *call == 0
                || *call > *pot
                || equity_bps.is_some_and(|e| e > 10000)
            {
                return Err("amounts");
            }
        }
    }
    let valid = match (&c.category, &c.rule, &c.answer_spec) {
        (ChallengeCategory::RivalDecision, Rule::Rival { .. }, AnswerSpec::SingleChoice) => true,
        (
            ChallengeCategory::HandRecognition,
            Rule::Hand,
            AnswerSpec::SingleChoice | AnswerSpec::CardSelection,
        ) => c.players.len() == 1,
        (ChallengeCategory::WinnerPrediction, Rule::Winners, AnswerSpec::PlayerSelection) => {
            c.board.len() == 5 && c.players.len() >= 2
        }
        (
            ChallengeCategory::Outs,
            Rule::Outs { .. },
            AnswerSpec::Numeric | AnswerSpec::CardSelection,
        ) => c.board.len() < 5 && c.players.len() == 1,
        (ChallengeCategory::PotOdds, Rule::PotOdds { equity_bps, .. }, spec) => {
            (*spec == AnswerSpec::Numeric && equity_bps.is_none())
                || (*spec == AnswerSpec::SingleChoice && equity_bps.is_some())
        }
        _ => false,
    };
    if !valid {
        return Err("category_or_answer");
    }
    if let Rule::Outs { target } = c.rule {
        let known: Vec<Card> = c.players[0].iter().chain(&c.board).copied().collect();
        if meets(hand_value(&known).category(), target) {
            return Err("target_already_made");
        }
    }
    Ok(())
}

fn meets(category: Category, target: DrawTarget) -> bool {
    use Category::*;
    match target {
        DrawTarget::Flush => matches!(category, Flush | StraightFlush | RoyalFlush),
        DrawTarget::Straight => matches!(category, Straight | StraightFlush | RoyalFlush),
        DrawTarget::StraightOrFlush => {
            matches!(category, Straight | Flush | StraightFlush | RoyalFlush)
        }
        DrawTarget::FullHouse => category == FullHouse,
        DrawTarget::FourOfAKind => category == FourOfAKind,
    }
}

/// One unknown next card, not two-street equity and not guaranteed winning outs.
fn out_cards(c: &Challenge, target: DrawTarget) -> Vec<Card> {
    let mut known = c.players[0].clone();
    known.extend(&c.board);
    full_deck()
        .into_iter()
        .filter(|card| {
            if known.contains(card) {
                return false;
            }
            let mut next = known.clone();
            next.push(*card);
            meets(hand_value(&next).category(), target)
        })
        .collect()
}

pub fn threshold_bps(pot: u32, call: u32) -> Option<u32> {
    let total = u64::from(pot) + u64::from(call);
    (total > 0).then(|| ((u64::from(call) * 10000 + total / 2) / total) as u32)
}

pub fn solution(c: &Challenge) -> Result<Solution, &'static str> {
    validate(c)?;
    let best: Vec<_> = c
        .players
        .iter()
        .map(|p| {
            let mut cards = p.clone();
            cards.extend(&c.board);
            best_hand(&cards)
        })
        .collect();
    let mut s = Solution {
        answer: Answer::Number(0),
        hands: best
            .iter()
            .map(|h| ShownHand {
                category: h.category(),
                best: h.cards.to_vec(),
            })
            .collect(),
        outs: vec![],
        threshold_bps: None,
        action_values: vec![],
    };
    s.answer = match c.rule {
        Rule::Rival {
            pot, wager, model, ..
        } => {
            use RiverAction::*;
            let pot = i64::from(pot);
            let wager = i64::from(wager);
            s.action_values = match model {
                RiverModel::FacingBet { bluff_pct } => {
                    let win = i64::from(bluff_pct);
                    vec![(Fold, 0), (Call, win * pot - (100 - win) * wager)]
                }
                RiverModel::AfterCheck {
                    fold_pct,
                    wins_showdown,
                } => {
                    let fold = i64::from(fold_pct);
                    let check = if wins_showdown { pot } else { 0 };
                    let called = if wins_showdown { pot + wager } else { -wager };
                    vec![
                        (Check, 100 * check),
                        (Bet, fold * pot + (100 - fold) * called),
                    ]
                }
            };
            let best = s
                .action_values
                .iter()
                .max_by_key(|(_, value)| value)
                .expect("two legal actions");
            Answer::Action(best.0)
        }
        Rule::Hand if c.answer_spec == AnswerSpec::CardSelection => {
            Answer::Cards(best[0].cards.to_vec())
        }
        Rule::Hand => Answer::Category(best[0].category()),
        Rule::Winners => {
            let max = best.iter().map(|h| h.value).max().ok_or("players")?;
            Answer::Players(
                best.iter()
                    .enumerate()
                    .filter(|(_, h)| h.value == max)
                    .map(|(i, _)| i)
                    .collect(),
            )
        }
        Rule::Outs { target } => {
            s.outs = out_cards(c, target);
            if c.answer_spec == AnswerSpec::CardSelection {
                Answer::Cards(s.outs.clone())
            } else {
                Answer::Number(s.outs.len() as i64)
            }
        }
        Rule::PotOdds {
            pot,
            call,
            equity_bps,
        } => {
            s.threshold_bps = threshold_bps(pot, call);
            if let Some(e) = equity_bps {
                Answer::Choice(
                    u64::from(e) * (u64::from(pot) + u64::from(call)) >= u64::from(call) * 10000,
                )
            } else {
                Answer::Number(i64::from(s.threshold_bps.ok_or("amounts")?))
            }
        }
    };
    Ok(s)
}

fn same_set<T: Eq + std::hash::Hash>(a: &[T], b: &[T]) -> bool {
    let a_set: HashSet<_> = a.iter().collect();
    let b_set: HashSet<_> = b.iter().collect();
    a_set.len() == a.len() && b_set.len() == b.len() && a_set == b_set
}

pub fn grade(c: &Challenge, answer: &Answer) -> Result<Feedback, &'static str> {
    let solution = solution(c)?;
    let is_correct = match (&solution.answer, answer) {
        // Accept every equally strong five, including interchangeable suits.
        (Answer::Cards(_), Answer::Cards(selected)) if matches!(c.rule, Rule::Hand) => {
            let known: Vec<_> = c.players[0].iter().chain(&c.board).copied().collect();
            selected.len() == 5
                && selected.iter().collect::<HashSet<_>>().len() == 5
                && selected.iter().all(|c| known.contains(c))
                && hand_value(selected) == hand_value(&known)
        }
        (Answer::Action(_), Answer::Action(chosen)) => {
            let best = solution.action_values.iter().map(|(_, v)| v).max();
            solution
                .action_values
                .iter()
                .any(|(a, v)| a == chosen && Some(v) == best)
        }
        (Answer::Cards(a), Answer::Cards(b)) => same_set(a, b),
        (Answer::Players(a), Answer::Players(b)) => same_set(a, b),
        (a, b) => a == b,
    };
    Ok(Feedback {
        is_correct,
        solution,
    })
}
