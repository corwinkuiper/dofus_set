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
}

impl Config {
    pub fn characteristics_point(&self) -> i32 {
        (self.max_level - 1) * 5
    }

    /// Penalty for each point a stat is below its minimum. It must outweigh
    /// whatever the missing point could buy elsewhere, so it scales with the weights.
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
