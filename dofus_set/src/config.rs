use dofus_characteristics::Stat;
use dofus_items::{ItemIndex, NicheItemIndex};

#[derive(Clone, Debug)]
pub struct Config {
    pub max_level: i32,
    pub weights: [f64; 51],
    /// Points above a target add nothing to the score.
    pub targets: [Option<i32>; 51],
    /// Sets that fall short of a minimum are
    /// penalised, and reported as not valid.
    pub minimums: Vec<(Stat, i32)>,
    pub changable: Vec<usize>,
    pub ban_list: Vec<ItemIndex>,
    pub exo_ap: bool,
    pub exo_mp: bool,
    pub exo_range: bool,
    pub multi_element: bool,
    pub initial_set: [NicheItemIndex; 16],
    pub changed_item_weight: f64,
    pub damaging_moves: Vec<DamagingMovesOptimisation>,
    pub consider_characteristics: bool,
    /// Score items at their average roll (what crafting or buying gives) rather than their best.
    pub average_stats: bool,
    /// Kamas per item, by [`ItemIndex::position`]; infinite for items that can't be had.
    /// `None` leaves cost out entirely. Items in `initial_set` are owned, so free.
    pub costs: Option<Vec<f64>>,
    /// Most kamas to spend. Sets over it are penalised and reported as not valid.
    pub budget: Option<f64>,
    /// Score lost per kama spent.
    pub cost_weight: f64,
}

impl Config {
    pub fn characteristics_point(&self) -> i32 {
        (self.max_level - 1) * 5
    }

    /// Penalty for each point a stat is below its minimum. It must outweigh
    /// whatever the missing point could buy elsewhere, so it scales with the weights.
    /// Whether an item can be used at all: owned, or able to be bought or crafted.
    pub fn obtainable(&self, item: ItemIndex) -> bool {
        self.costs
            .as_ref()
            .is_none_or(|c| c[item.position()].is_finite())
            || self
                .initial_set
                .contains(&NicheItemIndex::new_from_idx(item))
    }

    /// Kamas to get the items of `set`: items it already had are free (one each).
    pub fn cost(&self, set: &[NicheItemIndex; 16]) -> f64 {
        let Some(costs) = &self.costs else {
            return 0.;
        };
        let mut owned_used = [false; 16];
        let mut total = 0.;
        for item in set.iter().filter_map(|i| i.get()) {
            let owned =
                (0..16).find(|&k| !owned_used[k] && self.initial_set[k].get() == Some(item));
            match owned {
                Some(k) => owned_used[k] = true,
                None => total += costs[item.position()],
            }
        }
        total
    }

    pub fn minimum_penalty(&self) -> f64 {
        let largest_weight = self.weights.iter().fold(0f64, |a, w| a.max(w.abs()));
        1_000f64.max(largest_weight * 10.)
    }
}

#[derive(Clone, Debug)]
pub struct DamagingMovesOptimisation {
    pub weight: f64,
    pub damage: DamagingMove,
}

#[derive(Clone, Debug)]
pub struct DamagingMove {
    /// (min + max) / 2
    pub elemental_damage: [f64; 5],
    pub crit_elemental_damage: [f64; 5],
    pub base_crit_ratio: i32,
    pub modifyable_crit: bool,
}
