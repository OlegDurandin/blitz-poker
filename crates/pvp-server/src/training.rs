//! Private learning snapshots. Revision checks prevent one device overwriting
//! another device's work. These records are never read by the reward system.
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;
use serde_json::{Value, json};

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
pub struct Update {
    pub revision: i64,
    pub progress: Value,
}

impl Update {
    pub fn valid(&self) -> bool {
        let p = &self.progress;
        self.revision >= 0
            && p["v"] == 1
            && p["catalog_version"] == poker_core::challenges::CATALOG_VERSION
            && p["attempts"].is_object()
            && p["daily"].is_object()
            && p["active_days"].is_array()
            && p.get("current")
                .is_some_and(|s| s.is_null() || s.is_object())
    }
}

pub fn snapshot(c: &Connection, id: &str, update: Option<&Update>) -> rusqlite::Result<Value> {
    let stored = c
        .query_row(
            "SELECT revision, data FROM training_progress WHERE player_id=?1",
            [id],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, String>(1)?)),
        )
        .optional()?;
    let revision = stored.as_ref().map_or(0, |row| row.0);
    if let Some(update) = update
        && update.revision == revision
    {
        c.execute(
            "INSERT INTO training_progress VALUES (?1,?2,?3)
            ON CONFLICT(player_id) DO UPDATE SET revision=excluded.revision,data=excluded.data",
            params![id, revision + 1, update.progress.to_string()],
        )?;
        return Ok(json!({"revision":revision+1, "progress":update.progress}));
    }
    let progress = stored
        .map(|(_, data)| serde_json::from_str::<Value>(&data))
        .transpose()
        .map_err(|_| rusqlite::Error::InvalidQuery)?;
    Ok(json!({"revision": revision, "progress":progress}))
}
