use dofus_items::ITEMS;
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

#[wasm_bindgen]
pub fn benchmark() -> f64 {
    benchmark::bench(&ITEMS)
}

#[derive(Error, Debug)]
pub enum QueryError {
    #[error("Optimisation failed: {0}")]
    Optimise(#[from] OptimiseError),
    #[error("Could not read the request: {0}")]
    Decode(#[from] serde_wasm_bindgen::Error),
}

impl From<QueryError> for JsValue {
    fn from(value: QueryError) -> Self {
        JsValue::from_str(&value.to_string())
    }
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
            run: query::start(&request, &ITEMS)?,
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

#[derive(Error, Debug)]
pub enum ItemsSlotError {
    #[error("Requested slot is out of range")]
    SlotOutOfRange,
}

impl From<ItemsSlotError> for JsValue {
    fn from(value: ItemsSlotError) -> Self {
        JsValue::from_str(&value.to_string())
    }
}

#[wasm_bindgen]
pub fn items_in_slot(slot: usize) -> Result<JsValue, ItemsSlotError> {
    let response =
        query::get_item_list_index(slot, &ITEMS).ok_or(ItemsSlotError::SlotOutOfRange)?;

    Ok(serde_wasm_bindgen::to_value(&response).expect("Known format"))
}

#[wasm_bindgen]
pub fn get_all_items() -> JsValue {
    serde_wasm_bindgen::to_value(&query::get_all_items(&ITEMS)).expect("Known format")
}
