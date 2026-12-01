//! All ten heads-up matchups. Usage: persona_arena [even matches per pair] [seed] > results.json
use bot::{Personality, decide};
use poker_core::{
    ActionKind, Match, Opponent, Phase, PlayerAction, PlayerView, Seat, Street, rng::Rng,
};
use serde::Serialize;
use std::{cmp::Ordering, thread};

#[derive(Default, Serialize)]
struct Actions {
    decisions: u64,
    facing_price: u64,
    checks: u64,
    calls: u64,
    folds: u64,
    bets: u64,
    raises: u64,
    own_all_ins: u64,
    effective_shoves: u64,
    size_pot_ratio_sum: f64,
}

impl Actions {
    fn observe(&mut self, v: &PlayerView, action: PlayerAction) {
        self.decisions += 1;
        self.facing_price += u64::from(v.to_call > 0);
        match action {
            PlayerAction::Check => self.checks += 1,
            PlayerAction::Fold => self.folds += 1,
            PlayerAction::Call => {
                self.calls += 1;
                self.own_all_ins += u64::from(v.legal.as_ref().unwrap().call_is_all_in);
            }
            PlayerAction::RaiseTo { amount } => {
                let max_bet = v.bets[0].max(v.bets[1]);
                if max_bet == 0 {
                    self.bets += 1;
                } else {
                    self.raises += 1;
                }
                let pot_after_call = v.pot + v.bets.iter().sum::<u32>() + v.to_call;
                self.size_pot_ratio_sum += f64::from(amount - max_bet) / f64::from(pot_after_call);
                self.own_all_ins += u64::from(amount == v.bets[v.me.idx()] + v.stacks[v.me.idx()]);
                self.effective_shoves +=
                    u64::from(amount == v.legal.as_ref().unwrap().raise.as_ref().unwrap().max_to);
            }
        }
    }
}

#[derive(Default, Serialize)]
struct Stats {
    wins: u64,
    draws: u64,
    first_button_wins: u64,
    first_bb_wins: u64,
    hands: u64,
    vpip_hands: u64,
    pfr_hands: u64,
    streets: [Actions; 4],
}

/// Keep sample sizes with each estimate. An empty denominator has no estimate.
fn metric(sum: f64, observations: u64) -> serde_json::Value {
    serde_json::json!({"sum": sum, "n": observations, "mean": (observations > 0).then(|| sum / observations as f64)})
}

impl Stats {
    fn metrics(&self, matches: u64) -> serde_json::Value {
        let all = &self.streets;
        let decisions = all.iter().map(|s| s.decisions).sum();
        let prices = all.iter().map(|s| s.facing_price).sum();
        let bets: u64 = all.iter().map(|s| s.bets).sum();
        let raises: u64 = all.iter().map(|s| s.raises).sum();
        let post = &all[1..];
        let attacks: u64 = post.iter().map(|s| s.bets + s.raises).sum();
        let aggression_opportunities =
            attacks + post.iter().map(|s| s.calls + s.folds).sum::<u64>();
        serde_json::json!({
            "win_rate": metric(self.wins as f64, matches),
            "vpip": metric(self.vpip_hands as f64, self.hands),
            "pfr": metric(self.pfr_hands as f64, self.hands),
            "call_facing_price": metric(all.iter().map(|s| s.calls as f64).sum(), prices),
            "fold_facing_price": metric(all.iter().map(|s| s.folds as f64).sum(), prices),
            "bets_per_decision": metric(bets as f64, decisions),
            "raises_per_decision": metric(raises as f64, decisions),
            "postflop_aggression_frequency": metric(attacks as f64, aggression_opportunities),
            "mean_size_pot": metric(all.iter().map(|s| s.size_pot_ratio_sum).sum(), bets + raises),
            "own_all_ins_per_decision": metric(all.iter().map(|s| s.own_all_ins as f64).sum(), decisions)
        })
    }
}

struct Pair {
    players: [Opponent; 2],
    stats: [Stats; 2],
    // Distribution of the first character's win count over two swapped matches.
    wins_per_duplicate: [u64; 3],
}

fn play(seed: u64, a_seat: Seat, pair: &mut Pair) -> bool {
    let mut game = Match::new(seed);
    let first_button = game.hand.button;
    while game.phase != Phase::MatchOver {
        if game.phase == Phase::HandOver {
            game.next_hand().unwrap();
            continue;
        }
        let seat = game.hand.to_act.unwrap();
        let i = usize::from(seat != a_seat);
        let view = game.view(seat);
        let action = decide(
            &view,
            Personality::Standard(pair.players[i]),
            game.decision_seed(),
        );
        pair.stats[i].streets[view.street as usize].observe(&view, action);
        game.apply(seat, action)
            .expect("bot action accepted by the engine");
    }
    for (i, seat) in [a_seat, a_seat.other()].into_iter().enumerate() {
        let stats = &mut pair.stats[i];
        match game.stacks[seat.idx()].cmp(&game.stacks[seat.other().idx()]) {
            Ordering::Greater => {
                stats.wins += 1;
                if seat == first_button {
                    stats.first_button_wins += 1;
                } else {
                    stats.first_bb_wins += 1;
                }
            }
            Ordering::Equal => stats.draws += 1,
            Ordering::Less => {}
        }
        for hand in &game.history {
            stats.hands += 1;
            let mut voluntary = false;
            let mut raised = false;
            for a in hand
                .actions
                .iter()
                .filter(|a| a.seat == seat && a.street == Street::Preflop)
            {
                match a.kind {
                    ActionKind::Bet | ActionKind::Raise => {
                        voluntary = true;
                        raised = true;
                    }
                    ActionKind::Call => voluntary = true,
                    _ => {}
                }
            }
            stats.vpip_hands += u64::from(voluntary);
            stats.pfr_hands += u64::from(raised);
        }
    }
    game.stacks[a_seat.idx()] > game.stacks[a_seat.other().idx()]
}

fn simulate(players: [Opponent; 2], matches: u64, seed: u64) -> Pair {
    let mut pair = Pair {
        players,
        stats: Default::default(),
        wins_per_duplicate: [0; 3],
    };
    let mut deals = Rng::new(seed);
    for _ in 0..matches / 2 {
        let deal = deals.next_u64();
        let wins = Seat::BOTH.map(|seat| usize::from(play(deal, seat, &mut pair)));
        pair.wins_per_duplicate[wins[0] + wins[1]] += 1;
    }
    pair
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args().skip(1);
    let matches: u64 = args.next().as_deref().unwrap_or("10000").parse()?;
    let seed: u64 = args.next().as_deref().unwrap_or("20261201").parse()?;
    if matches < 2 || !matches.is_multiple_of(2) || args.next().is_some() {
        return Err("usage: persona_arena [positive even matches per pair] [u64 seed]".into());
    }
    let mut jobs = Vec::new();
    for (i, a) in Opponent::ALL.into_iter().enumerate() {
        for &b in &Opponent::ALL[i + 1..] {
            jobs.push(thread::spawn(move || simulate([a, b], matches, seed)));
        }
    }
    let pairs: Vec<_> = jobs
        .into_iter()
        .map(|job| {
            let pair = job.join().unwrap();
            let metrics = pair.stats.each_ref().map(|s| s.metrics(matches));
            serde_json::json!({ "players": pair.players, "stats": pair.stats, "metrics": metrics,
                            "wins_per_duplicate": pair.wins_per_duplicate })
        })
        .collect();
    let report = serde_json::json!({
        "seed": seed.to_string(), "matches_per_pair": matches, "street_order": ["preflop","flop","turn","river"],
        "pairs": pairs
    });
    println!("{}", serde_json::to_string_pretty(&report)?);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn duplicate_ledger_reconciles_and_replays() {
        let players = [Opponent::Station, Opponent::Aggressor];
        let pair = simulate(players, 16, 97);
        let repeat = simulate(players, 16, 97);
        assert_eq!(
            serde_json::to_value(&pair.stats).unwrap(),
            serde_json::to_value(repeat.stats).unwrap()
        );
        let [a, b] = &pair.stats;
        assert_eq!(a.wins + b.wins + a.draws, 16);
        assert_eq!(a.draws, b.draws);
        assert_eq!(a.hands, b.hands);
        assert_eq!(pair.wins_per_duplicate.iter().sum::<u64>(), 8);
        assert_eq!(
            pair.wins_per_duplicate[1] + 2 * pair.wins_per_duplicate[2],
            a.wins
        );
        for s in &pair.stats {
            assert!(s.first_button_wins <= 8 && s.first_bb_wins <= 8);
            assert_eq!(s.first_button_wins + s.first_bb_wins, s.wins);
            assert!(s.pfr_hands <= s.vpip_hands && s.vpip_hands <= s.hands);
            for street in &s.streets {
                assert_eq!(
                    street.decisions,
                    street.folds + street.calls + street.checks + street.bets + street.raises
                );
                assert!(street.folds + street.calls <= street.facing_price);
            }
        }
        assert!(metric(0.0, 0)["mean"].is_null());
    }
}
