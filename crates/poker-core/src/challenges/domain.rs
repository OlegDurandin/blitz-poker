use crate::{Card, Category};
use serde::{Deserialize, Serialize};

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ChallengeCategory {
    HandRecognition,
    WinnerPrediction,
    Outs,
    PotOdds,
    RivalDecision,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Difficulty {
    Beginner,
    Intermediate,
    Advanced,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", content = "value", rename_all = "snake_case")]
pub enum Answer {
    Category(Category),
    Players(Vec<usize>),
    Cards(Vec<Card>),
    Number(i64),
    Choice(bool),
    Action(RiverAction),
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AnswerSpec {
    SingleChoice,
    CardSelection,
    PlayerSelection,
    Numeric,
}
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DrawTarget {
    Flush,
    Straight,
    StraightOrFlush,
    FullHouse,
    FourOfAKind,
}
/// Explicit final-street assumptions for an authored heads-up exercise.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RiverModel {
    FacingBet { bluff_pct: u8 },
    AfterCheck { fold_pct: u8, wins_showdown: bool },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RiverAction {
    Check,
    Bet,
    Fold,
    Call,
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum Rule {
    Rival {
        opponent: crate::Opponent,
        pot: u32,
        wager: u32,
        model: RiverModel,
    },
    Hand,
    Winners,
    Outs {
        target: DrawTarget,
    },
    /// `pot` already includes the opponent's bet; `call` is our additional payment.
    PotOdds {
        pot: u32,
        call: u32,
        equity_bps: Option<u32>,
    },
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Challenge {
    pub id: String,
    pub version: u32,
    pub category: ChallengeCategory,
    pub difficulty: Difficulty,
    pub board: Vec<Card>,
    pub players: Vec<Vec<Card>>,
    pub question_key: String,
    pub explanation_key: String,
    pub answer_spec: AnswerSpec,
    pub rule: Rule,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct ShownHand {
    pub category: Category,
    pub best: Vec<Card>,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Solution {
    pub answer: Answer,
    pub hands: Vec<ShownHand>,
    pub outs: Vec<Card>,
    /// Rounded to nearest 0.01%; calculations and EV decisions use integer ratios.
    pub threshold_bps: Option<u32>,
    /// Expected net chips from this decision, in hundredths. All maxima are accepted.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub action_values: Vec<(RiverAction, i64)>,
}
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Feedback {
    pub is_correct: bool,
    pub solution: Solution,
}
