//! Offline poker exercises. All poker facts come from the existing evaluator.
pub mod catalog;
pub mod domain;
pub mod evaluator;
pub mod generator;
pub use domain::*;
pub use evaluator::{grade, solution, validate};
pub const CATALOG_VERSION: u32 = 1;

pub fn resolve(id: &str) -> Option<Challenge> {
    if let Some(seed) = id.strip_prefix("generated-hand-") {
        return u64::from_str_radix(seed, 16)
            .ok()
            .map(|s| generator::generate(s, false));
    }
    if let Some(seed) = id.strip_prefix("generated-winner-") {
        return u64::from_str_radix(seed, 16)
            .ok()
            .map(|s| generator::generate(s, true));
    }
    if let Some(seed) = id.strip_prefix("generated-pot-") {
        return u64::from_str_radix(seed, 16)
            .ok()
            .map(generator::generate_math);
    }
    catalog::catalog().into_iter().find(|c| c.id == id)
}

#[cfg(test)]
mod tests;
