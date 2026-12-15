#![deny(clippy::all)]

use dofus_characteristics::Stat;
use dofus_items::{Items, NicheItemIndex};
use dofus_set::{config, dofus_set::Optimiser};

fn main() {
    let items = &load_items();

    let mut weights = [0.0; 51];
    weights[Stat::Power as usize] = 1.0;
    weights[Stat::Strength as usize] = 1.0;
    weights[Stat::AP as usize] = 400.0;
    weights[Stat::MP as usize] = 300.0;
    weights[Stat::Range as usize] = 5.0;

    let config = config::Config {
        max_level: 148,
        weights,
        targets: [None; 51],
        minimums: Vec::new(),
        changable: (1..16).collect(),
        ban_list: Vec::new(),
        exo_ap: false,
        exo_mp: false,
        exo_range: false,
        multi_element: false,
        initial_set: [NicheItemIndex::new(None); 16],
        changed_item_weight: 0.,
        damaging_moves: Vec::new(),
        consider_characteristics: false,
        average_stats: false,
        costs: None,
        budget: None,
        cost_weight: 0.,
    };

    for _ in 0..10 {
        let optimiser = Optimiser::new(config.clone(), 1000., items).unwrap();

        let final_state = optimiser.optimise(1_000_000).unwrap();
        let sets = final_state.sets(items);
        println!("Set Energy: {}", -final_state.energy(&config, items, &sets));
    }
}

fn load_items() -> Items {
    let dir = std::env::var("DOFUS_DATA").unwrap_or_else(|_| "data".into());
    let data = dofus_items::dofusdude::from_dir(std::path::Path::new(&dir)).unwrap_or_else(|e| {
        panic!("could not read item data from {dir}/ ({e}); run `just fetch-data`")
    });
    Items::new(&data)
}

#[cfg(not(target_env = "msvc"))]
use tikv_jemallocator::Jemalloc;

#[cfg(not(target_env = "msvc"))]
#[global_allocator]
static GLOBAL: Jemalloc = Jemalloc;
