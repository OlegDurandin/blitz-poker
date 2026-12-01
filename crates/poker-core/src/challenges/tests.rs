use super::*;
use crate::{Category, card::cards};
use serde_json::Value;
use std::collections::HashSet;

#[test]
fn catalog_has_sixty_independently_checked_exercises() {
    let all: Vec<_> = catalog::catalog()
        .into_iter()
        .filter(|c| c.category != ChallengeCategory::RivalDecision)
        .collect();
    let expected: Value = serde_json::from_str(include_str!("expected.json")).unwrap();
    assert_eq!(all.len(), 60);
    assert_eq!(all.iter().map(|c| &c.id).collect::<HashSet<_>>().len(), 60);
    for (category, counts) in [
        (ChallengeCategory::HandRecognition, [8, 5, 2]),
        (ChallengeCategory::WinnerPrediction, [6, 6, 3]),
        (ChallengeCategory::Outs, [5, 7, 3]),
        (ChallengeCategory::PotOdds, [5, 7, 3]),
    ] {
        for (difficulty, count) in [
            Difficulty::Beginner,
            Difficulty::Intermediate,
            Difficulty::Advanced,
        ]
        .into_iter()
        .zip(counts)
        {
            assert_eq!(
                all.iter()
                    .filter(|c| c.category == category && c.difficulty == difficulty)
                    .count(),
                count
            );
        }
    }
    for c in all {
        let s = solution(&c).unwrap_or_else(|e| panic!("{}: {e}", c.id));
        let e = &expected[&c.id];
        if let Some(cat) = e.get("category") {
            assert_eq!(
                serde_json::to_value(s.hands[0].category).unwrap(),
                *cat,
                "{}",
                c.id
            );
        }
        if let Some(players) = e.get("players") {
            assert_eq!(
                serde_json::to_value(&s.answer).unwrap()["value"],
                *players,
                "{}",
                c.id
            );
        }
        if let Some(outs) = e.get("outs") {
            assert_eq!(s.outs.len(), outs.as_u64().unwrap() as usize, "{}", c.id);
        }
        if let Some(number) = e.get("number") {
            assert_eq!(
                s.answer,
                Answer::Number(number.as_i64().unwrap()),
                "{}",
                c.id
            );
        }
        if let Some(choice) = e.get("choice") {
            assert_eq!(
                s.answer,
                Answer::Choice(choice.as_bool().unwrap()),
                "{}",
                c.id
            );
        }
        assert!(grade(&c, &s.answer).unwrap().is_correct);
        assert!(!grade(&c, &Answer::Number(-1)).unwrap().is_correct);
    }
}

#[test]
fn ten_thousand_deterministic_generations() {
    for seed in 0..10000 {
        let c = generator::generate(seed, seed % 2 == 0);
        assert_eq!(c, generator::generate(seed, seed % 2 == 0));
        validate(&c).unwrap();
        let s = solution(&c).unwrap();
        assert!(grade(&c, &s.answer).unwrap().is_correct);
        assert_eq!(resolve(&c.id).unwrap(), c);
    }
}

#[test]
fn answers_are_sets_but_duplicates_and_wrong_types_are_rejected() {
    let c = resolve("w09").unwrap();
    assert!(grade(&c, &Answer::Players(vec![1, 0])).unwrap().is_correct);
    assert!(
        !grade(&c, &Answer::Players(vec![0, 0, 1]))
            .unwrap()
            .is_correct
    );
    assert!(!grade(&c, &Answer::Players(vec![0])).unwrap().is_correct);
    let c = resolve("o12").unwrap();
    assert!(grade(&c, &Answer::Cards(cards("7d"))).unwrap().is_correct);
    assert!(
        !grade(&c, &Answer::Cards(cards("7d 7d")))
            .unwrap()
            .is_correct
    );
    let c = resolve("h13").unwrap();
    assert!(
        grade(&c, &Answer::Cards(cards("7s 7h 7d 7c Ah")))
            .unwrap()
            .is_correct
    );
    assert!(
        !grade(&c, &Answer::Cards(cards("7s 7h 7d 7c Kd")))
            .unwrap()
            .is_correct
    );
    assert!(
        !grade(&c, &Answer::Category(Category::FourOfAKind))
            .unwrap()
            .is_correct
    );
}

#[test]
fn interchangeable_best_five_are_accepted() {
    let mut c = resolve("h10").unwrap();
    c.board = cards("As Ah Ac Kd Kc");
    c.players = vec![cards("Ad Kh")];
    assert!(
        grade(&c, &Answer::Cards(cards("As Ah Ac Ad Kh")))
            .unwrap()
            .is_correct
    );
    assert!(
        grade(&c, &Answer::Cards(cards("As Ah Ac Ad Kd")))
            .unwrap()
            .is_correct
    );
    assert!(
        !grade(&c, &Answer::Cards(cards("As Ah Ac Ad 2s")))
            .unwrap()
            .is_correct
    );
}

#[test]
fn overlap_and_boundary_math() {
    assert_eq!(solution(&resolve("o08").unwrap()).unwrap().outs.len(), 15);
    assert_eq!(solution(&resolve("o09").unwrap()).unwrap().outs.len(), 12);
    assert_eq!(evaluator::threshold_bps(0, 0), None);
    assert_eq!(evaluator::threshold_bps(u32::MAX, u32::MAX), Some(5000));
    assert_eq!(
        solution(&resolve("p11").unwrap()).unwrap().answer,
        Answer::Choice(true)
    );
    assert_eq!(
        solution(&resolve("p15").unwrap()).unwrap().answer,
        Answer::Choice(false)
    );
    let mut c = resolve("p01").unwrap();
    c.rule = Rule::PotOdds {
        pot: 0,
        call: 0,
        equity_bps: None,
    };
    assert!(solution(&c).is_err());
    let mut c = resolve("h01").unwrap();
    c.board[0] = c.players[0][0];
    assert!(solution(&c).is_err());
    c.board.clear();
    assert!(solution(&c).is_err());
}

#[test]
fn daily_is_versioned_mixed_ordered_and_date_checked() {
    let a = catalog::daily("2026-12-01").unwrap();
    assert_eq!(a, catalog::daily("2026-12-01").unwrap());
    assert_ne!(a, catalog::daily("2026-12-02").unwrap());
    assert_eq!(a.len(), 5);
    assert_eq!(a.iter().map(|c| &c.id).collect::<HashSet<_>>().len(), 5);
    assert!(a.windows(2).all(|c| c[0].difficulty <= c[1].difficulty));
    assert_eq!(
        a.iter()
            .map(|c| format!("{:?}", c.category))
            .collect::<HashSet<_>>()
            .len(),
        4
    );
    for day in ["2026-02-29", "2026-13-01", "2026-12-00", "bad", "🔥-12-01"] {
        assert!(catalog::daily(day).is_err());
    }
    assert!(catalog::daily("2024-02-29").is_ok());
}

#[test]
fn procedural_math_is_valid_reproducible_and_uses_exact_ev() {
    for seed in 0..10000 {
        let c = generator::generate_math(seed);
        assert_eq!(c, generator::generate_math(seed));
        assert_eq!(resolve(&c.id).unwrap(), c);
        let s = solution(&c).unwrap();
        assert!(grade(&c, &s.answer).unwrap().is_correct);
        let Rule::PotOdds {
            pot,
            call,
            equity_bps,
        } = c.rule
        else {
            panic!("math category")
        };
        if let Some(e) = equity_bps {
            let ev = i64::from(e) * i64::from(pot) - (10000 - i64::from(e)) * i64::from(call);
            assert_eq!(s.answer, Answer::Choice(ev >= 0));
        }
    }
}

#[test]
fn rival_scenarios_grade_every_action_by_exact_payoff() {
    use RiverAction::*;
    // Independent net chip values x 100 for passive and active lines.
    let cases = [
        ("novice", [(10000, 13200), (0, -1200), (0, 0)]),
        ("station", [(0, -3500), (12000, 17100), (0, -3000)]),
        ("tight", [(0, 3000), (0, -2400), (0, -900)]),
        ("aggressor", [(0, 3000), (0, -2250), (0, 0)]),
        ("alex", [(0, 0), (0, 1000), (0, -800)]),
    ];
    let all = catalog::catalog();
    assert_eq!(all.len(), 75);
    for (who, cases) in cases {
        for (i, (passive, active)) in cases.into_iter().enumerate() {
            let c = resolve(&format!("rival-{who}-{}", i + 1)).unwrap();
            let Rule::Rival {
                opponent, model, ..
            } = c.rule
            else {
                panic!("missing rival")
            };
            assert_eq!(serde_json::to_value(opponent).unwrap(), who);
            let (a, b) = if matches!(model, RiverModel::FacingBet { .. }) {
                (Fold, Call)
            } else {
                (Check, Bet)
            };
            assert_eq!(
                solution(&c).unwrap().action_values,
                vec![(a, passive), (b, active)]
            );
            for action in [Fold, Call, Check, Bet] {
                assert_eq!(
                    grade(&c, &Answer::Action(action)).unwrap().is_correct,
                    (action == a && passive >= active) || (action == b && active >= passive),
                    "{}",
                    c.id
                );
            }
        }
    }
}
