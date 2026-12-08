use dofus_characteristics::{Characteristic, Stat};
use dofus_items::{Item, ItemIndex, Items, LocalisedString, NicheItemIndex};
use dofus_set::{
    config::{Config, DamagingMove, DamagingMovesOptimisation},
    dofus_set::{average_base_damage, OptimiseError, Optimiser, Run},
};
use serde::{Deserialize, Serialize};

const STAT_COUNT: usize = 51;
const SLOT_COUNT: usize = 16;

#[derive(Deserialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OptimiseRequest {
    weights: Vec<f64>,
    targets: Vec<Option<i32>>,
    #[serde(default)]
    minimums: Vec<Option<i32>>,
    max_level: i32,
    initial_items: Vec<Option<ItemIndex>>,
    fixed_items: Vec<usize>,
    banned_items: Vec<ItemIndex>,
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
struct OptimiseResponseSetBonus {
    name: &'static LocalisedString,
    number_of_items: i32,
    characteristics: Characteristic,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OptimiseResponseItem {
    dofus_id: ItemIndex,
    characteristics: Characteristic,
    name: &'static LocalisedString,
    item_type: &'static str,
    level: i32,
    image_url: &'static str,
    set_name: Option<&'static LocalisedString>,
}

#[derive(Serialize, Debug)]
#[serde(rename_all = "camelCase")]
pub struct OptimiseResponse {
    /// Higher is better.
    score: f64,
    overall_characteristics: Characteristic,
    items: Vec<Option<OptimiseResponseItem>>,
    set_bonuses: Vec<OptimiseResponseSetBonus>,
    /// False when any item condition, level limit or minimum is not met.
    valid: bool,
    /// Per slot: the item there has a level or condition the set does not meet.
    unmet_conditions: Vec<bool>,
    /// Stat indexes that are below their minimum.
    unmet_minimums: Vec<usize>,
    /// Characteristic points spent: vitality, wisdom, agility, chance, strength, intelligence.
    characteristics: Vec<i32>,
    damaging_move_average_base_damage: Vec<f64>,
}

fn make_item_response(id: ItemIndex, item: &'static Item, items: &'static Items) -> OptimiseResponseItem {
    OptimiseResponseItem {
        dofus_id: id,
        characteristics: item.stats.clone(),
        name: item.name,
        item_type: item.item_type,
        level: item.level,
        image_url: item.image_url,
        set_name: item.set_id.map(|set| items[set].name),
    }
}

pub fn get_item_list_index(slot: usize, items: &'static Items) -> Option<Vec<OptimiseResponseItem>> {
    if slot >= SLOT_COUNT {
        return None;
    }

    let item_type = dofus_set::dofus_set::slot_index_to_item_type(slot);

    Some(
        items[item_type]
            .iter()
            .map(|&x| make_item_response(x, &items[x], items))
            .collect(),
    )
}

pub fn get_all_items(items: &'static Items) -> Vec<OptimiseResponseItem> {
    items
        .iter()
        .map(|(a, b)| make_item_response(a, b, items))
        .collect()
}

fn stat_array<T: Copy + Default>(values: &[T]) -> Result<[T; STAT_COUNT], OptimiseError> {
    match values.len() {
        0 => Ok([T::default(); STAT_COUNT]),
        STAT_COUNT => Ok(values.try_into().expect("length checked")),
        _ => Err(OptimiseError::InvalidState),
    }
}

pub fn start(request: &OptimiseRequest, items: &'static Items) -> Result<Run<'static>, OptimiseError> {
    if request.initial_items.len() != SLOT_COUNT {
        return Err(OptimiseError::InvalidState);
    }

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
        ban_list: request.banned_items.clone(),
        exo_ap: request.ap_exo,
        exo_mp: request.mp_exo,
        exo_range: request.range_exo,
        multi_element: request.multi_element,
        initial_set: std::array::from_fn(|i| NicheItemIndex::new(request.initial_items[i])),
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
        unmet_conditions: state.unmet_conditions(config, &stats, items, &sets).to_vec(),
        unmet_minimums: state.unmet_minimums(config, &stats),
        damaging_move_average_base_damage: config
            .damaging_moves
            .iter()
            .map(|x| average_base_damage(&stats, x))
            .collect(),
        items: state
            .set()
            .map(|idx| idx.map(|idx| make_item_response(idx, &items[idx], items)))
            .collect(),
        set_bonuses: sets
            .iter()
            .map(|set| OptimiseResponseSetBonus {
                name: set.name,
                number_of_items: set.number_of_items,
                characteristics: set.bonus.clone(),
            })
            .collect(),
        characteristics: state.points().to_vec(),
        overall_characteristics: stats,
    }
}
