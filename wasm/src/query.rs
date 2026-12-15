use dofus_characteristics::{Characteristic, Stat};
use dofus_items::{Items, NicheItemIndex};
use dofus_set::{
    config::{Config, DamagingMove, DamagingMovesOptimisation},
    dofus_set::{average_base_damage, OptimiseError, Optimiser, Run},
};
use serde::{Deserialize, Serialize};

const STAT_COUNT: usize = 51;
const SLOT_COUNT: usize = 16;

/// Items are referred to by Ankama id throughout.
#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OptimiseRequest {
    weights: Vec<f64>,
    targets: Vec<Option<i32>>,
    #[serde(default)]
    minimums: Vec<Option<i32>>,
    max_level: i32,
    initial_items: Vec<Option<u32>>,
    fixed_items: Vec<usize>,
    banned_items: Vec<u32>,
    ap_exo: bool,
    mp_exo: bool,
    range_exo: bool,
    multi_element: bool,
    #[serde(default)]
    changed_item_weight: f64,
    damaging_moves_weights: Vec<DamagingMovesWeight>,
    pub iterations: i64,
    initial_temperature: f64,
    consider_characteristics: bool,
    /// Score items at their average roll rather than their best.
    #[serde(default)]
    average_stats: bool,
    /// `(item id, kamas)` for every item that can be bought or crafted. When given, items
    /// left out can't be had (unless already in the set, which makes them free).
    #[serde(default)]
    item_costs: Option<Vec<(u32, f64)>>,
    #[serde(default)]
    budget: Option<f64>,
    /// Score lost per kama spent.
    #[serde(default)]
    cost_weight: f64,
}

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
struct DamagingMovesWeight {
    weight: f64,
    base_damage: [f64; 5],
    base_crit_damage: [f64; 5],
    base_crit_percent: i32,
    crit_modifyable: bool,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
struct SetBonusResponse {
    /// Ankama set id.
    id: u32,
    number_of_items: i32,
    characteristics: Characteristic,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OptimiseResponse {
    /// Higher is better.
    score: f64,
    overall_characteristics: Characteristic,
    /// Ankama item id per slot.
    items: Vec<Option<u32>>,
    set_bonuses: Vec<SetBonusResponse>,
    /// False when any item condition, level limit or minimum is not met.
    valid: bool,
    /// Per slot: the item there has a level or condition the set does not meet.
    unmet_conditions: Vec<bool>,
    /// Stat indexes that are below their minimum.
    unmet_minimums: Vec<usize>,
    /// Kamas to buy or craft the items not in the starting set (0 without prices).
    cost: f64,
    /// The cost is over the budget (which also makes the set not valid).
    over_budget: bool,
    /// Characteristic points spent: vitality, wisdom, agility, chance, strength, intelligence.
    characteristics: Vec<i32>,
    damaging_move_average_base_damage: Vec<f64>,
}

fn stat_array<T: Copy + Default>(values: &[T]) -> Result<[T; STAT_COUNT], OptimiseError> {
    match values.len() {
        0 => Ok([T::default(); STAT_COUNT]),
        STAT_COUNT => Ok(values.try_into().expect("length checked")),
        _ => Err(OptimiseError::InvalidState),
    }
}

pub fn start(
    request: &OptimiseRequest,
    items: &'static Items,
) -> Result<Run<'static>, OptimiseError> {
    if request.initial_items.len() != SLOT_COUNT {
        return Err(OptimiseError::InvalidState);
    }
    // Ids the data doesn't have (say, an item removed from the game) are dropped.
    let initial_items: Vec<_> = request
        .initial_items
        .iter()
        .map(|id| id.and_then(|id| items.find(id)))
        .collect();

    let config = Config {
        max_level: request.max_level,
        weights: stat_array(&request.weights)?,
        targets: stat_array(&request.targets)?,
        minimums: stat_array(&request.minimums)?
            .iter()
            .enumerate()
            .filter_map(|(stat, minimum)| Some((Stat::from_repr(stat)?, (*minimum)?)))
            .collect(),
        changable: (0..SLOT_COUNT)
            .filter(|x| !request.fixed_items.contains(x))
            .collect(),
        ban_list: request
            .banned_items
            .iter()
            .filter_map(|&id| items.find(id))
            .collect(),
        exo_ap: request.ap_exo,
        exo_mp: request.mp_exo,
        exo_range: request.range_exo,
        multi_element: request.multi_element,
        initial_set: std::array::from_fn(|i| NicheItemIndex::new(initial_items[i])),
        changed_item_weight: request.changed_item_weight,
        damaging_moves: request
            .damaging_moves_weights
            .iter()
            .map(|x| DamagingMovesOptimisation {
                weight: x.weight,
                damage: DamagingMove {
                    elemental_damage: x.base_damage,
                    crit_elemental_damage: x.base_crit_damage,
                    base_crit_ratio: x.base_crit_percent,
                    modifyable_crit: x.crit_modifyable,
                },
            })
            .collect(),
        consider_characteristics: request.consider_characteristics,
        average_stats: request.average_stats,
        costs: request.item_costs.as_ref().map(|known| {
            let mut costs = vec![f64::INFINITY; items.len()];
            for &(id, kamas) in known {
                if let Some(idx) = items.find(id) {
                    if kamas.is_finite() && kamas >= 0. {
                        costs[idx.position()] = kamas;
                    }
                }
            }
            costs
        }),
        budget: request.budget.filter(|b| b.is_finite() && *b >= 0.),
        cost_weight: if request.cost_weight.is_finite() {
            request.cost_weight.max(0.)
        } else {
            0.
        },
    };

    let optimiser = Optimiser::new(config, request.initial_temperature, items)?;
    Ok(optimiser.start(request.iterations))
}

pub fn describe(run: &Run<'static>) -> OptimiseResponse {
    let items = run.items();
    let config = run.config();
    let state = run.best();
    let sets = state.sets(items);
    let stats = state.stats(config, &sets);

    OptimiseResponse {
        score: -run.best_energy(),
        valid: state.is_valid(config, &stats, items, &sets),
        unmet_conditions: state
            .unmet_conditions(config, &stats, items, &sets)
            .to_vec(),
        unmet_minimums: state.unmet_minimums(config, &stats),
        cost: state.cost(config),
        over_budget: state.over_budget(config),
        damaging_move_average_base_damage: config
            .damaging_moves
            .iter()
            .map(|x| average_base_damage(&stats, x))
            .collect(),
        items: state
            .set()
            .map(|idx| idx.map(|idx| items[idx].id))
            .collect(),
        set_bonuses: sets
            .iter()
            .map(|set| SetBonusResponse {
                id: set.id,
                number_of_items: set.number_of_items,
                characteristics: set.bonus.clone(),
            })
            .collect(),
        characteristics: state.points().to_vec(),
        overall_characteristics: stats,
    }
}
