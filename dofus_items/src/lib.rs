//! Item data, loaded at runtime.
//!
//! [`dofusdude`] turns the dofusdu.de API's JSON into [`ItemData`], a compact
//! form that is cheap to store and send around. [`Items::new`] builds the
//! lookup tables the optimiser uses from it.

use std::{collections::HashMap, ops::Index};

pub mod dofusdude;

pub use dofus_characteristics::Restriction;
use dofus_characteristics::{Characteristic, Stat};
use serde::{Deserialize, Serialize};

#[derive(Serialize, Deserialize, Debug, Clone, Default, PartialEq, Eq)]
pub struct LocalisedString {
    pub en: String,
    pub fr: String,
}

/// Which equipment slots an item can go in. Order matters: it indexes
/// [`Items`]' per-type lists.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum ItemType {
    Mount,
    Weapon,
    Hat,
    Cloak,
    Amulet,
    Ring,
    Belt,
    Boot,
    Shield,
    Dofus,
}

impl ItemType {
    pub const ALL: [ItemType; 10] = [
        ItemType::Mount,
        ItemType::Weapon,
        ItemType::Hat,
        ItemType::Cloak,
        ItemType::Amulet,
        ItemType::Ring,
        ItemType::Belt,
        ItemType::Boot,
        ItemType::Shield,
        ItemType::Dofus,
    ];
}

impl From<usize> for ItemType {
    fn from(value: usize) -> Self {
        Self::ALL[value]
    }
}

// ---------------------------------------------------------------------------
// The compact data format: what the browser caches and hands to each worker.

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ItemData {
    /// Game version the data was taken from.
    pub version: String,
    pub items: Vec<ItemRecord>,
    pub sets: Vec<SetRecord>,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ItemRecord {
    /// Ankama's item id: stable across game updates.
    pub id: u32,
    pub name: LocalisedString,
    /// The game's item type, e.g. "Sword" or "Trophy".
    pub type_name: LocalisedString,
    pub kind: ItemType,
    pub level: i32,
    pub image: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub set: Option<u32>,
    /// Each stat at its best roll.
    pub stats: Vec<(Stat, i32)>,
    /// Each stat at its average roll (what crafting gives on average), when that differs.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub average_stats: Option<Vec<(Stat, i32)>>,
    /// `(ingredient id, quantity)`: what crafting it takes, if it can be crafted.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub recipe: Vec<(u32, u32)>,
    #[serde(default, skip_serializing_if = "Restriction::is_none")]
    pub conditions: Restriction,
}

#[derive(Serialize, Deserialize, Debug, Clone, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct SetRecord {
    pub id: u32,
    pub name: LocalisedString,
    /// `(number of items worn, bonus)`, for each count that has a bonus.
    pub bonuses: Vec<(usize, Vec<(Stat, i32)>)>,
}

// ---------------------------------------------------------------------------
// The optimiser's view of the data.

#[derive(Debug, PartialEq, Eq, Clone, Copy, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct ItemIndex(usize);

impl ItemIndex {
    pub fn new_from_id(id: usize) -> Self {
        ItemIndex(id)
    }

    /// Position in [`Items`], for tables indexed by item.
    pub fn position(self) -> usize {
        self.0
    }
}

/// An `Option<ItemIndex>` that fits in a `usize`.
#[derive(Debug, PartialEq, Eq, Clone, Copy, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct NicheItemIndex(ItemIndex);

impl NicheItemIndex {
    #[inline(always)]
    pub const fn get(self) -> Option<ItemIndex> {
        if self.0 .0 == usize::MAX {
            None
        } else {
            Some(self.0)
        }
    }

    #[inline(always)]
    pub const fn new_from_idx(idx: ItemIndex) -> Self {
        NicheItemIndex(idx)
    }

    #[inline(always)]
    pub const fn new(idx: Option<ItemIndex>) -> Self {
        match idx {
            Some(idx) => Self::new_from_idx(idx),
            None => Self::NONE,
        }
    }

    pub const NONE: Self = Self(ItemIndex(usize::MAX));
}

#[derive(Debug, PartialEq, Eq, Clone, Copy, PartialOrd, Ord, Hash, Serialize, Deserialize)]
pub struct SetIndex(usize);

#[derive(Debug)]
pub struct Item {
    pub id: u32,
    pub name: LocalisedString,
    pub item_type: ItemType,
    /// Every stat at its best roll.
    pub stats: Characteristic,
    /// Every stat at its average roll.
    pub average_stats: Characteristic,
    pub level: i32,
    pub set_id: Option<SetIndex>,
    pub restriction: Restriction,
}

#[derive(Debug)]
pub struct Set {
    pub id: u32,
    pub name: LocalisedString,
    start_at: usize,
    bonuses: Vec<Characteristic>,
}

impl Set {
    /// The bonus for wearing `number_of_items` pieces, if there is one.
    pub fn get(&self, number_of_items: usize) -> Option<&Characteristic> {
        let idx = number_of_items.checked_sub(self.start_at)?;
        self.bonuses.get(idx).or_else(|| self.bonuses.last())
    }
}

#[derive(Debug)]
pub struct Items {
    version: String,
    items: Vec<Item>,
    sets: Vec<Set>,
    item_types: [Vec<ItemIndex>; 10],
    by_id: HashMap<u32, ItemIndex>,
}

impl Items {
    pub fn new(data: &ItemData) -> Items {
        let mut sets = Vec::with_capacity(data.sets.len());
        let mut set_by_id = HashMap::new();
        for set in &data.sets {
            let (Some(first), Some(last)) = (
                set.bonuses.iter().map(|b| b.0).min(),
                set.bonuses.iter().map(|b| b.0).max(),
            ) else {
                continue;
            };
            let mut bonuses = vec![Characteristic::new(); last - first + 1];
            for (count, bonus) in &set.bonuses {
                bonuses[count - first] = Characteristic::from_pairs(bonus);
            }
            set_by_id.insert(set.id, SetIndex(sets.len()));
            sets.push(Set {
                id: set.id,
                name: set.name.clone(),
                start_at: first,
                bonuses,
            });
        }

        let mut item_types: [Vec<ItemIndex>; 10] = Default::default();
        let mut by_id = HashMap::with_capacity(data.items.len());
        let items = data
            .items
            .iter()
            .enumerate()
            .map(|(idx, record)| {
                item_types[record.kind as usize].push(ItemIndex(idx));
                by_id.insert(record.id, ItemIndex(idx));
                Item {
                    id: record.id,
                    name: record.name.clone(),
                    item_type: record.kind,
                    stats: Characteristic::from_pairs(&record.stats),
                    average_stats: Characteristic::from_pairs(
                        record.average_stats.as_deref().unwrap_or(&record.stats),
                    ),
                    level: record.level,
                    set_id: record.set.and_then(|id| set_by_id.get(&id).copied()),
                    restriction: record.conditions.clone(),
                }
            })
            .collect();

        Items {
            version: data.version.clone(),
            items,
            sets,
            item_types,
            by_id,
        }
    }

    pub fn version(&self) -> &str {
        &self.version
    }

    /// Looks an item up by its Ankama id.
    pub fn find(&self, id: u32) -> Option<ItemIndex> {
        self.by_id.get(&id).copied()
    }

    pub fn len(&self) -> usize {
        self.items.len()
    }

    pub fn is_empty(&self) -> bool {
        self.items.is_empty()
    }

    pub fn iter(&self) -> impl Iterator<Item = (ItemIndex, &Item)> {
        self.items
            .iter()
            .enumerate()
            .map(|(idx, item)| (ItemIndex(idx), item))
    }
}

impl Item {
    /// The item's stats at their average roll, or their best.
    #[inline(always)]
    pub fn stats_for(&self, average: bool) -> &Characteristic {
        if average {
            &self.average_stats
        } else {
            &self.stats
        }
    }
}

impl Index<ItemIndex> for Items {
    type Output = Item;

    fn index(&self, index: ItemIndex) -> &Self::Output {
        &self.items[index.0]
    }
}

impl Index<ItemType> for Items {
    type Output = [ItemIndex];

    fn index(&self, index: ItemType) -> &Self::Output {
        &self.item_types[index as usize]
    }
}

impl Index<SetIndex> for Items {
    type Output = Set;

    fn index(&self, index: SetIndex) -> &Self::Output {
        &self.sets[index.0]
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(id: u32, kind: ItemType, set: Option<u32>) -> ItemRecord {
        ItemRecord {
            id,
            name: LocalisedString {
                en: format!("Item {id}"),
                fr: format!("Objet {id}"),
            },
            type_name: LocalisedString::default(),
            kind,
            level: 10,
            image: String::new(),
            set,
            stats: vec![(Stat::Vitality, 10), (Stat::Vitality, 5)],
            average_stats: None,
            recipe: vec![],
            conditions: Restriction::None,
        }
    }

    #[test]
    fn builds_lookup_tables() {
        let data = ItemData {
            version: "test".into(),
            items: vec![
                record(70, ItemType::Ring, Some(6)),
                record(80, ItemType::Hat, None),
            ],
            sets: vec![SetRecord {
                id: 6,
                name: LocalisedString::default(),
                bonuses: vec![(2, vec![(Stat::AP, 1)]), (4, vec![(Stat::AP, 2)])],
            }],
        };
        let items = Items::new(&data);

        let ring = items.find(70).unwrap();
        assert_eq!(items[ring].stats[Stat::Vitality], 15);
        assert_eq!(items[ItemType::Ring], [ring]);
        assert_eq!(items[ItemType::Hat], [items.find(80).unwrap()]);

        let set = &items[items[ring].set_id.unwrap()];
        assert_eq!(set.get(1), None);
        assert_eq!(set.get(2).unwrap()[Stat::AP], 1);
        // A count with no listed bonus has none, rather than the previous one.
        assert_eq!(set.get(3).unwrap()[Stat::AP], 0);
        assert_eq!(set.get(4).unwrap()[Stat::AP], 2);
        // Past the last listed count, the last bonus applies.
        assert_eq!(set.get(9).unwrap()[Stat::AP], 2);
    }
}
