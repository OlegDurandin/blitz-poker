use super::*;
use crate::{Category, best_hand, card::full_deck, rng::Rng};

pub fn generate(seed: u64, winners: bool) -> Challenge {
    let mut rng = Rng::new(seed);
    let mut deck = full_deck();
    rng.shuffle(&mut deck);
    let players = if winners {
        vec![deck[5..7].to_vec(), deck[7..9].to_vec()]
    } else {
        vec![deck[5..7].to_vec()]
    };
    let hands: Vec<_> = players
        .iter()
        .map(|p| {
            let mut cards = deck[..5].to_vec();
            cards.extend(p);
            best_hand(&cards)
        })
        .collect();
    let difficulty = if winners && hands[0].category() == hands[1].category() {
        Difficulty::Intermediate
    } else if hands.iter().any(|h| h.category() >= Category::FullHouse) {
        Difficulty::Advanced
    } else {
        Difficulty::Beginner
    };
    Challenge {
        id: format!(
            "generated-{}-{seed:016x}",
            if winners { "winner" } else { "hand" }
        ),
        version: CATALOG_VERSION,
        category: if winners {
            ChallengeCategory::WinnerPrediction
        } else {
            ChallengeCategory::HandRecognition
        },
        difficulty,
        board: deck[..5].to_vec(),
        players,
        question_key: if winners {
            "question.winners"
        } else {
            "question.hand"
        }
        .into(),
        explanation_key: if winners {
            "lesson.generated_winner"
        } else {
            "lesson.generated_hand"
        }
        .into(),
        answer_spec: if winners {
            AnswerSpec::PlayerSelection
        } else {
            AnswerSpec::SingleChoice
        },
        rule: if winners { Rule::Winners } else { Rule::Hand },
    }
}

/// Parameterized exact pot-odds exercises, with explicit no-future-betting model.
pub fn generate_math(seed: u64) -> Challenge {
    let mut rng = Rng::new(seed);
    let call = (rng.below(100) + 1) as u32;
    let pot = call + (rng.below(500) + 1) as u32;
    let threshold = super::evaluator::threshold_bps(pot, call).expect("positive total");
    let equity_bps = if seed.is_multiple_of(2) {
        None
    } else {
        Some(threshold.saturating_add_signed(rng.below(21) as i32 - 10))
    };
    Challenge {
        id: format!("generated-pot-{seed:016x}"),
        version: CATALOG_VERSION,
        category: ChallengeCategory::PotOdds,
        difficulty: if equity_bps.is_some() {
            Difficulty::Advanced
        } else {
            Difficulty::Intermediate
        },
        board: vec![],
        players: vec![],
        question_key: if equity_bps.is_some() {
            "question.call"
        } else {
            "question.pot"
        }
        .into(),
        explanation_key: "lesson.generated_pot".into(),
        answer_spec: if equity_bps.is_some() {
            AnswerSpec::SingleChoice
        } else {
            AnswerSpec::Numeric
        },
        rule: Rule::PotOdds {
            pot,
            call,
            equity_bps,
        },
    }
}
