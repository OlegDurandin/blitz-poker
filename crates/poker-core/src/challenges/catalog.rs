use super::*;

/// Data-only catalog; new exercises require no evaluator changes.
pub fn catalog() -> Vec<Challenge> {
    let mut all = classic();
    let rivals: Vec<Challenge> =
        serde_json::from_str(include_str!("rivals.json")).expect("validated rival catalog");
    all.extend(rivals);
    all
}

fn classic() -> Vec<Challenge> {
    serde_json::from_str(include_str!("catalog.json")).expect("validated embedded catalog")
}

/// UTC YYYY-MM-DD. A versioned seed gives everyone the same five exercises.
pub fn daily(day: &str) -> Result<Vec<Challenge>, &'static str> {
    let b = day.as_bytes();
    if b.len() != 10
        || b[4] != b'-'
        || b[7] != b'-'
        || b.iter()
            .enumerate()
            .any(|(i, c)| i != 4 && i != 7 && !c.is_ascii_digit())
    {
        return Err("date");
    }
    let year: u32 = day[..4].parse().map_err(|_| "date")?;
    let month: usize = day[5..7].parse().map_err(|_| "date")?;
    let d: u32 = day[8..].parse().map_err(|_| "date")?;
    let leap = year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400));
    let days = [
        31,
        if leap { 29 } else { 28 },
        31,
        30,
        31,
        30,
        31,
        31,
        30,
        31,
        30,
        31,
    ];
    if year == 0 || !(1..=12).contains(&month) || d == 0 || d > days[month - 1] {
        return Err("date");
    }
    let seed = day.bytes().fold(u64::from(CATALOG_VERSION), |s, b| {
        s.wrapping_mul(1099511628211) ^ u64::from(b)
    });
    let mut rng = crate::rng::Rng::new(seed);
    // Daily v1 keeps the original pool and shuffle, including sessions already started.
    let mut all = classic();
    rng.shuffle(&mut all);
    let mut result = Vec::new();
    use ChallengeCategory::*;
    for (category, difficulty) in [
        (HandRecognition, Difficulty::Beginner),
        (WinnerPrediction, Difficulty::Beginner),
        (Outs, Difficulty::Intermediate),
        (PotOdds, Difficulty::Intermediate),
    ] {
        result.push(
            all.iter()
                .find(|c| c.category == category && c.difficulty == difficulty)
                .ok_or("catalog")?
                .clone(),
        );
    }
    result.push(
        all.into_iter()
            .find(|c| c.difficulty == Difficulty::Advanced)
            .ok_or("catalog")?,
    );
    Ok(result)
}
