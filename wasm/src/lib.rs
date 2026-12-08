use std::cell::Cell;

use dofus_items::{dofusdude, ItemData, Items};
use dofus_set::dofus_set::{OptimiseError, Run};
use query::OptimiseRequest;
use thiserror::Error;
use wasm_bindgen::prelude::*;

mod benchmark;
mod query;

#[wasm_bindgen]
pub fn setup() {
    console_error_panic_hook::set_once();
}

#[derive(Error, Debug)]
pub enum QueryError {
    #[error("Optimisation failed: {0}")]
    Optimise(#[from] OptimiseError),
    #[error("Invalid request: {0}")]
    Decode(#[from] serde_wasm_bindgen::Error),
    #[error("Item data not loaded")]
    NotLoaded,
    #[error("Invalid item data: {0}")]
    Data(String),
}

impl From<QueryError> for JsValue {
    fn from(value: QueryError) -> Self {
        JsValue::from_str(&value.to_string())
    }
}

thread_local! {
    // Runs borrow the items for as long as they live, so loaded data is
    // leaked rather than freed. It is loaded once per worker, or again only
    // when the game data changes.
    static ITEMS: Cell<Option<&'static Items>> = const { Cell::new(None) };
}

fn items() -> Result<&'static Items, QueryError> {
    ITEMS.with(|items| items.get()).ok_or(QueryError::NotLoaded)
}

/// Converts dofusdu.de API responses into the compact JSON that
/// [`load_items`] takes. Each argument is a response body.
#[wasm_bindgen]
pub fn parse_dofusdude(
    version: &str,
    equipment_en: &str,
    sets_en: &str,
    equipment_fr: Option<String>,
    sets_fr: Option<String>,
) -> Result<String, QueryError> {
    let data = dofusdude::parse(&dofusdude::Sources {
        version,
        equipment_en,
        sets_en,
        equipment_fr: equipment_fr.as_deref(),
        sets_fr: sets_fr.as_deref(),
    })
    .map_err(|e| QueryError::Data(e.to_string()))?;
    serde_json::to_string(&data).map_err(|e| QueryError::Data(e.to_string()))
}

/// Loads item data produced by [`parse_dofusdude`]. Returns the number of items.
#[wasm_bindgen]
pub fn load_items(data: &str) -> Result<usize, QueryError> {
    let data: ItemData = serde_json::from_str(data).map_err(|e| QueryError::Data(e.to_string()))?;
    let items: &'static Items = Box::leak(Box::new(Items::new(&data)));
    ITEMS.with(|cell| cell.set(Some(items)));
    Ok(items.len())
}

#[wasm_bindgen]
pub fn benchmark() -> Result<f64, QueryError> {
    Ok(benchmark::bench(items()?))
}

/// An optimisation that JavaScript advances in small steps, so it can show
/// progress, show the best set found so far, and stop at any point.
#[wasm_bindgen]
pub struct Optimisation {
    run: Run<'static>,
}

#[wasm_bindgen]
impl Optimisation {
    #[wasm_bindgen(constructor)]
    pub fn new(request: JsValue) -> Result<Optimisation, QueryError> {
        let request: OptimiseRequest = serde_wasm_bindgen::from_value(request)?;
        Ok(Optimisation {
            run: query::start(&request, items()?)?,
        })
    }

    /// Runs up to `iterations` more iterations. Returns true once finished.
    pub fn step(&mut self, iterations: u32) -> Result<bool, QueryError> {
        Ok(self.run.step(iterations as i64)?)
    }

    /// From 0 to 1.
    pub fn progress(&self) -> f64 {
        self.run.progress()
    }

    /// Score of the best set so far. Higher is better.
    #[wasm_bindgen(js_name = bestScore)]
    pub fn best_score(&self) -> f64 {
        -self.run.best_energy()
    }

    /// The best set so far, with its stats.
    pub fn result(&self) -> Result<JsValue, QueryError> {
        Ok(serde_wasm_bindgen::to_value(&query::describe(&self.run))?)
    }
}
