//! Converts data from the dofusdu.de API (https://docs.dofusdu.de/dofus3/v1/)
//! into [`ItemData`].
//!
//! Uses `/{lang}/items/equipment/all` and `/{lang}/sets/all`. Stats, item
//! types and conditions are matched by id, since their names depend on the
//! language.

use std::collections::HashMap;

use dofus_characteristics::{Operator, Restriction, Stat};
use serde::Deserialize;

use crate::{ItemData, ItemRecord, ItemType, LocalisedString, SetRecord};

#[derive(Debug)]
pub enum Error {
    Json(serde_json::Error),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Json(e) => write!(f, "unexpected item data format: {e}"),
        }
    }
}

impl std::error::Error for Error {}

impl From<serde_json::Error> for Error {
    fn from(e: serde_json::Error) -> Self {
        Error::Json(e)
    }
}

/// The raw responses, as JSON text. French is optional: without it, French
/// names fall back to English.
pub struct Sources<'a> {
    pub version: &'a str,
    pub equipment_en: &'a str,
    pub sets_en: &'a str,
    pub equipment_fr: Option<&'a str>,
    pub sets_fr: Option<&'a str>,
}

pub fn parse(sources: &Sources) -> Result<ItemData, Error> {
    let equipment: EquipmentList = serde_json::from_str(sources.equipment_en)?;
    let sets: SetList = serde_json::from_str(sources.sets_en)?;

    let equipment_fr: HashMap<u32, Equipment> = match sources.equipment_fr {
        Some(text) => serde_json::from_str::<EquipmentList>(text)?
            .items
            .into_iter()
            .filter_map(|i| Some((i.ankama_id?, i)))
            .collect(),
        None => HashMap::new(),
    };
    let sets_fr: HashMap<u32, Set> = match sources.sets_fr {
        Some(text) => serde_json::from_str::<SetList>(text)?
            .sets
            .into_iter()
            .filter_map(|s| Some((s.ankama_id?, s)))
            .collect(),
        None => HashMap::new(),
    };

    let items = equipment
        .items
        .iter()
        .filter_map(|item| {
            let id = item.ankama_id?;
            if !obtainable(id, &item.name) {
                return None;
            }
            let kind = item_kind(item.r#type.id?)?;
            let fr = equipment_fr.get(&id);
            let rolls: Vec<_> = item
                .effects
                .iter()
                .flatten()
                .filter_map(stat_roll)
                .collect();
            let stats: Vec<_> = rolls
                .iter()
                .map(|r| (r.0, r.1))
                .filter(|r| r.1 != 0)
                .collect();
            let average: Vec<_> = rolls
                .iter()
                .map(|r| (r.0, r.2))
                .filter(|r| r.1 != 0)
                .collect();
            Some(ItemRecord {
                id,
                name: localised(&item.name, fr.map(|f| f.name.as_str())),
                type_name: localised(&item.r#type.name, fr.map(|f| f.r#type.name.as_str())),
                kind,
                level: item.level,
                image: item.image_urls.icon.clone(),
                set: item.parent_set.as_ref().and_then(|s| s.id),
                average_stats: (average != stats).then_some(average),
                stats,
                recipe: item
                    .recipe
                    .iter()
                    .flatten()
                    .filter_map(|r| Some((r.item_ankama_id?, r.quantity)))
                    .collect(),
                conditions: item
                    .conditions
                    .as_ref()
                    .map(restriction)
                    .unwrap_or_default(),
            })
        })
        .collect();

    let sets = sets
        .sets
        .iter()
        .filter_map(|set| {
            let id = set.ankama_id?;
            let mut bonuses: Vec<(usize, Vec<(Stat, i32)>)> = set
                .effects
                .iter()
                .flatten()
                .filter_map(|(count, effects)| {
                    let count = count.parse().ok()?;
                    let stats: Vec<_> = effects.iter().flatten().filter_map(stat_effect).collect();
                    (!stats.is_empty()).then_some((count, stats))
                })
                .collect();
            bonuses.sort_by_key(|b| b.0);
            Some(SetRecord {
                id,
                name: localised(&set.name, sets_fr.get(&id).map(|s| s.name.as_str())),
                bonuses,
            })
        })
        .collect();

    Ok(ItemData {
        version: sources.version.to_string(),
        items,
        sets,
    })
}

/// Reads responses saved by `just fetch-data`, for native tools and tests.
pub fn from_dir(dir: &std::path::Path) -> Result<ItemData, Box<dyn std::error::Error>> {
    let read = |name: &str| std::fs::read_to_string(dir.join(name));
    let version: serde_json::Value = serde_json::from_str(&read("version.json")?)?;
    let version = version["version"].as_str().unwrap_or("unknown");
    let equipment_fr = read("equipment_fr.json").ok();
    let sets_fr = read("sets_fr.json").ok();
    Ok(parse(&Sources {
        version,
        equipment_en: &read("equipment_en.json")?,
        sets_en: &read("sets_en.json")?,
        equipment_fr: equipment_fr.as_deref(),
        sets_fr: sets_fr.as_deref(),
    })?)
}

fn localised(en: &str, fr: Option<&str>) -> LocalisedString {
    LocalisedString {
        en: en.to_string(),
        fr: fr.unwrap_or(en).to_string(),
    }
}

/// Items no player can get that the API lists like any other. Nothing in the data
/// marks them, and they beat every real item, so they are dropped.
pub const UNOBTAINABLE: &[u32] = &[
    // Only for the player Silaisie, a restriction the API omits.
    2154, // De Sendar's Ring
    2155, // Jiva Necklace
    6894, // Ultra-powerful Combat Bow Meow (GM)
    6895, // Small Combat Bow Meow (GM)
    7913, // Animagi (GM)
    9031, // Gore Master's Ring (Gms Only)
];

/// False for items no player can get: those listed in [`UNOBTAINABLE`], and any
/// whose English name is tagged "(GM)" or "(Gms Only)".
pub fn obtainable(id: u32, name: &str) -> bool {
    let name = name.to_ascii_lowercase();
    !UNOBTAINABLE.contains(&id) && !name.ends_with("(gm)") && !name.ends_with("(gms only)")
}

/// Which slots an item type can go in. Types not listed (sidekicks, perceptor
/// gear and so on) can't be worn by a character and are skipped.
pub fn item_kind(type_id: u32) -> Option<ItemType> {
    Some(match type_id {
        27 => ItemType::Hat,
        43 => ItemType::Cloak,
        33 => ItemType::Amulet,
        17 => ItemType::Ring,
        58 => ItemType::Belt,
        45 => ItemType::Boot,
        87 => ItemType::Shield,
        // Bow, Hammer, Shovel, Wand, Axe, Sword, Dagger, Tool, Lance, Staff,
        // Scythe, Magic weapon, Pickaxe
        39 | 42 | 52 | 65 | 73 | 80 | 93 | 105 | 111 | 125 | 163 | 182 | 199 => ItemType::Weapon,
        // Trophy, Prysmaradite, Dofus
        23 | 124 | 177 => ItemType::Dofus,
        // Pet, Petsmount, Seemyool, Rhineetle, Dragoturkey
        1 | 180 | 242 | 245 | 247 => ItemType::Mount,
        _ => return None,
    })
}

/// The stat an effect type gives. Effects that aren't stats (weapon hits,
/// spell modifiers, emotes and so on) give `None`.
pub fn effect_stat(effect_id: u32) -> Option<Stat> {
    Some(match effect_id {
        12 => Stat::AP,
        8 => Stat::MP,
        31 => Stat::Range,
        9 => Stat::Vitality,
        36 => Stat::Agility,
        22 => Stat::Chance,
        45 => Stat::Strength,
        13 => Stat::Intelligence,
        32 => Stat::Power,
        29 => Stat::Critical,
        10 => Stat::Wisdom,
        64 => Stat::APReduction,
        75 => Stat::APParry,
        50 => Stat::MPReduction,
        39 => Stat::MPParry,
        121 => Stat::Heal,
        26 => Stat::Lock,
        59 => Stat::Dodge,
        24 => Stat::Initiative,
        28 => Stat::Summons,
        25 => Stat::Prospecting,
        220 => Stat::Pods,
        30 => Stat::Damage,
        38 => Stat::DamageCritical,
        49 => Stat::DamageNeutral,
        48 => Stat::DamageEarth,
        61 => Stat::DamageFire,
        27 => Stat::DamageWater,
        47 => Stat::DamageAir,
        249 => Stat::Reflect,
        112 => Stat::DamageTrap,
        106 => Stat::PowerTrap,
        62 => Stat::DamagePushback,
        93 => Stat::DamageSpell,
        41 => Stat::DamageWeapon,
        71 => Stat::DamageRange,
        40 => Stat::DamageMelee,
        33 => Stat::ResistanceNeutralFixed,
        34 => Stat::ResistanceNeutralPercent,
        15 => Stat::ResistanceEarthFixed,
        63 => Stat::ResistanceEarthPercent,
        14 => Stat::ResistanceFireFixed,
        37 => Stat::ResistanceFirePercent,
        82 => Stat::ResistanceWaterFixed,
        17 => Stat::ResistanceWaterPercent,
        60 => Stat::ResistanceAirFixed,
        16 => Stat::ResistanceAirPercent,
        46 => Stat::ResistanceCritical,
        70 => Stat::ResistancePushback,
        108 => Stat::ResistanceRange,
        65 => Stat::ResistanceMelee,
        _ => return None,
    })
}

/// Effect types that are known not to be stats. Anything that is neither a
/// stat nor in this list is new, and probably needs adding to [`effect_stat`].
pub const NON_STAT_EFFECTS: &[u32] = &[
    0,   // Exchangeable
    35,  // Title
    81,  // Linked to the character
    83,  // Cooperative crafting impossible
    84,  // Received on
    92,  // Hunting weapon
    98,  // Emote
    101, // Follower
    117, // Changes appearance
    119, // Changes speech
    123, // Number of victims
    145, // Adds a temporary spell
    163, // Special spell (Dofus effects)
    191, // Weapon charges
    204, 205, 207, 208, 209, 226, 227, 240, 243, 245, 274, 276, 279, // Spell modifiers
    251, // Size
    262, // Fertile
];

fn stat_effect(effect: &Effect) -> Option<(Stat, i32)> {
    stat_roll(effect)
        .map(|(stat, best, _)| (stat, best))
        .filter(|s| s.1 != 0)
}

/// A stat with its best roll and its average roll. Crafted items roll each stat in its
/// range ("7 to 10"); maluses run the other way ("-40 to -11"), and the best roll is
/// always the larger number. Zero rolls are kept here so rolls line up with effects.
fn stat_roll(effect: &Effect) -> Option<(Stat, i32, i32)> {
    if effect.r#type.is_active {
        // Weapon hits, not stats.
        return None;
    }
    let stat = effect_stat(effect.r#type.id?)?;
    if effect.ignore_int_max {
        return (effect.int_minimum != 0).then_some((stat, effect.int_minimum, effect.int_minimum));
    }
    let (low, high) = (
        effect.int_minimum.min(effect.int_maximum),
        effect.int_minimum.max(effect.int_maximum),
    );
    (low != 0 || high != 0).then_some((stat, high, half_to_even(low + high)))
}

/// `sum / 2`, with halves going to the even neighbour so averages aren't biased up or down.
fn half_to_even(sum: i32) -> i32 {
    let floor = sum.div_euclid(2);
    if sum.rem_euclid(2) == 0 || floor % 2 == 0 {
        floor
    } else {
        floor + 1
    }
}

/// The stat a condition element checks. Conditions on things the optimiser
/// doesn't model (level, subscription, alignment, kamas) give `None`.
fn condition_stat(element_id: u32) -> Option<Stat> {
    Some(match element_id {
        12 => Stat::AP,
        8 => Stat::MP,
        9 => Stat::Vitality,
        10 => Stat::Wisdom,
        13 => Stat::Intelligence,
        22 => Stat::Chance,
        36 => Stat::Agility,
        45 => Stat::Strength,
        _ => return None,
    })
}

const SET_BONUS_CONDITION: u32 = 72;

fn restriction(node: &ConditionNode) -> Restriction {
    if let Some(leaf) = &node.condition {
        let op = match leaf.operator.as_str() {
            ">" => Operator::GreaterThan,
            "<" => Operator::LessThan,
            _ => return Restriction::None,
        };
        let Some(element) = leaf.element.id else {
            return Restriction::None;
        };
        if element == SET_BONUS_CONDITION {
            return Restriction::SetBonus {
                op,
                value: leaf.int_value,
            };
        }
        return match condition_stat(element) {
            Some(stat) => Restriction::Stat {
                stat,
                op,
                value: leaf.int_value,
            },
            None => Restriction::None,
        };
    }

    let of: Vec<Restriction> = node
        .children
        .iter()
        .map(restriction)
        .filter(|r| !r.is_none())
        .collect();
    match (node.relation.as_deref(), of.len()) {
        (_, 0) => Restriction::None,
        (_, 1) => of.into_iter().next().unwrap(),
        (Some("or"), _) => Restriction::Any { of },
        _ => Restriction::All { of },
    }
}

// ---------------------------------------------------------------------------
// The parts of the API responses we use.

/// Reads an id, giving `None` for anything that isn't an integer that fits a
/// `u32` (a huge number, a string, null). One odd id then drops one item or
/// effect, rather than failing the whole download.
fn lenient_id<'de, D: serde::Deserializer<'de>>(deserializer: D) -> Result<Option<u32>, D::Error> {
    let value = serde_json::Value::deserialize(deserializer)?;
    Ok(value.as_u64().and_then(|id| u32::try_from(id).ok()))
}

#[derive(Deserialize)]
struct EquipmentList {
    items: Vec<Equipment>,
}

#[derive(Deserialize)]
struct Equipment {
    #[serde(default, deserialize_with = "lenient_id")]
    ankama_id: Option<u32>,
    name: String,
    r#type: Named,
    level: i32,
    image_urls: ImageUrls,
    effects: Option<Vec<Effect>>,
    parent_set: Option<Named>,
    recipe: Option<Vec<Ingredient>>,
    conditions: Option<ConditionNode>,
}

#[derive(Deserialize)]
struct Ingredient {
    #[serde(default, deserialize_with = "lenient_id")]
    item_ankama_id: Option<u32>,
    quantity: u32,
}

#[derive(Deserialize)]
struct Named {
    #[serde(default, deserialize_with = "lenient_id")]
    id: Option<u32>,
    name: String,
}

#[derive(Deserialize)]
struct ImageUrls {
    icon: String,
}

#[derive(Deserialize)]
struct Effect {
    int_minimum: i32,
    int_maximum: i32,
    ignore_int_max: bool,
    r#type: EffectType,
}

#[derive(Deserialize)]
struct EffectType {
    #[serde(default, deserialize_with = "lenient_id")]
    id: Option<u32>,
    #[serde(default)]
    is_active: bool,
}

#[derive(Deserialize)]
struct ConditionNode {
    relation: Option<String>,
    #[serde(default)]
    children: Vec<ConditionNode>,
    condition: Option<ConditionLeaf>,
}

#[derive(Deserialize)]
struct ConditionLeaf {
    operator: String,
    int_value: i32,
    element: ElementRef,
}

#[derive(Deserialize)]
struct ElementRef {
    #[serde(default, deserialize_with = "lenient_id")]
    id: Option<u32>,
}

#[derive(Deserialize)]
struct SetList {
    sets: Vec<Set>,
}

#[derive(Deserialize)]
struct Set {
    #[serde(default, deserialize_with = "lenient_id")]
    ankama_id: Option<u32>,
    name: String,
    effects: Option<HashMap<String, Option<Vec<Effect>>>>,
}

#[cfg(test)]
mod tests {
    use super::*;

    const EQUIPMENT: &str = r#"{"items": [
      {"ankama_id": 2469, "name": "Gelano", "type": {"name": "Ring", "id": 17}, "level": 60,
       "image_urls": {"icon": "https://example/9047-64.png"},
       "effects": [
         {"int_minimum": 1, "int_maximum": 0, "type": {"name": "AP", "id": 12, "is_active": false}, "ignore_int_max": true},
         {"int_minimum": 7, "int_maximum": 10, "type": {"name": "Strength", "id": 45, "is_active": false}, "ignore_int_max": false},
         {"int_minimum": -20, "int_maximum": 0, "type": {"name": "Vitality", "id": 9, "is_active": false}, "ignore_int_max": true},
         {"int_minimum": 5, "int_maximum": 9, "type": {"name": "Neutral damage", "id": 195, "is_active": true}, "ignore_int_max": false},
         {"int_minimum": -40, "int_maximum": -11, "type": {"name": "Chance", "id": 22, "is_active": false}, "ignore_int_max": false},
         {"int_minimum": 0, "int_maximum": -10, "type": {"name": "Dodge", "id": 59, "is_active": false}, "ignore_int_max": false}
       ],
       "parent_set": {"id": 6, "name": "Jellix Set"},
       "recipe": [{"item_ankama_id": 303, "item_subtype": "resources", "quantity": 3}, {"item_ankama_id": 2470, "item_subtype": "equipment", "quantity": 1}],
       "conditions": {"is_operand": false, "relation": "and", "children": [
         {"is_operand": true, "condition": {"operator": "<", "int_value": 12, "element": {"name": "AP", "id": 12}}},
         {"is_operand": false, "relation": "or", "children": [
           {"is_operand": true, "condition": {"operator": ">", "int_value": 99, "element": {"name": "Wisdom", "id": 10}}},
           {"is_operand": true, "condition": {"operator": ">", "int_value": 5, "element": {"name": "Kamas", "id": 237}}}
         ]}
       ]}},
      {"ankama_id": 1, "name": "Perceptor Tunic", "type": {"name": "Perceptor Tunic", "id": 78}, "level": 1,
       "image_urls": {"icon": ""}}
    ]}"#;

    const EQUIPMENT_FR: &str = r#"{"items": [
      {"ankama_id": 2469, "name": "Gelano", "type": {"name": "Anneau", "id": 17}, "level": 60,
       "image_urls": {"icon": ""}}
    ]}"#;

    const SETS: &str = r#"{"sets": [
      {"ankama_id": 6, "name": "Jellix Set", "effects": {
        "1": null,
        "2": [{"int_minimum": 20, "int_maximum": 0, "type": {"name": "Wisdom", "id": 10, "is_active": false}, "ignore_int_max": true}]
      }},
      {"ankama_id": 7, "name": "Cosmetic Set"}
    ]}"#;

    fn parsed() -> ItemData {
        parse(&Sources {
            version: "3.0",
            equipment_en: EQUIPMENT,
            sets_en: SETS,
            equipment_fr: Some(EQUIPMENT_FR),
            sets_fr: None,
        })
        .unwrap()
    }

    #[test]
    fn parses_items() {
        let data = parsed();
        assert_eq!(data.version, "3.0");
        assert_eq!(data.items.len(), 1, "perceptor gear is skipped");

        let gelano = &data.items[0];
        assert_eq!(gelano.id, 2469);
        assert_eq!(gelano.kind, ItemType::Ring);
        assert_eq!(gelano.type_name.fr, "Anneau");
        assert_eq!(gelano.set, Some(6));
        assert_eq!(
            gelano.stats,
            vec![
                (Stat::AP, 1),
                (Stat::Strength, 10),
                (Stat::Vitality, -20),
                (Stat::Chance, -11)
            ],
            "uses the best of ranges, keeps negatives, skips weapon hits"
        );
        assert_eq!(
            gelano.average_stats.as_deref(),
            Some(
                &[
                    (Stat::AP, 1),
                    (Stat::Strength, 8),
                    (Stat::Vitality, -20),
                    (Stat::Chance, -26),
                    (Stat::Dodge, -5)
                ][..]
            ),
            "ranges average to their middle, halves to the even neighbour"
        );
        assert_eq!(gelano.recipe, vec![(303, 3), (2470, 1)]);
    }

    #[test]
    fn halves_go_to_even() {
        assert_eq!(
            [17, 19, -51, -53, 20].map(half_to_even),
            [8, 10, -26, -26, 10]
        );
    }

    #[test]
    fn odd_ids_drop_only_their_item() {
        let equipment = r#"{"items": [
          {"ankama_id": 99999999999999999999999, "name": "Huge", "type": {"name": "Ring", "id": 17}, "level": 1, "image_urls": {"icon": ""}},
          {"ankama_id": "12", "name": "String", "type": {"name": "Ring", "id": 17}, "level": 1, "image_urls": {"icon": ""}},
          {"ankama_id": 4294967296, "name": "Just over u32", "type": {"name": "Ring", "id": 17}, "level": 1, "image_urls": {"icon": ""}},
          {"ankama_id": 5, "name": "Fine", "type": {"name": "Ring", "id": 17}, "level": 1, "image_urls": {"icon": ""},
           "parent_set": {"id": -3, "name": "Odd set"}}
        ]}"#;
        let data = parse(&Sources {
            version: "3.0",
            equipment_en: equipment,
            sets_en: r#"{"sets": [{"ankama_id": 1e30, "name": "Huge"}, {"ankama_id": 4, "name": "Fine"}]}"#,
            equipment_fr: None,
            sets_fr: None,
        })
        .unwrap();
        let names: Vec<_> = data.items.iter().map(|i| i.name.en.as_str()).collect();
        assert_eq!(names, ["Fine"]);
        assert_eq!(data.items[0].set, None);
        assert_eq!(data.sets.iter().map(|s| s.id).collect::<Vec<_>>(), [4]);
    }

    #[test]
    fn drops_staff_items() {
        assert!(!obtainable(9031, "Gore Master's Ring (Gms Only)"));
        assert!(!obtainable(2155, "Jiva Necklace"));
        assert!(!obtainable(1, "New Pet (GM)"));
        assert!(obtainable(2469, "Gelano"));
        assert!(obtainable(1, "Plushy-Ball: Bow Meow"));
    }

    #[test]
    fn parses_conditions() {
        // The kamas condition is dropped, which leaves the "or" with one branch.
        assert_eq!(
            parsed().items[0].conditions,
            Restriction::All {
                of: vec![
                    Restriction::Stat {
                        stat: Stat::AP,
                        op: Operator::LessThan,
                        value: 12
                    },
                    Restriction::Stat {
                        stat: Stat::Wisdom,
                        op: Operator::GreaterThan,
                        value: 99
                    },
                ]
            }
        );
    }

    #[test]
    fn parses_sets() {
        let data = parsed();
        assert_eq!(data.sets[0].bonuses, vec![(2, vec![(Stat::Wisdom, 20)])]);
        assert_eq!(data.sets[0].name.fr, "Jellix Set", "falls back to English");
        assert!(data.sets[1].bonuses.is_empty());
    }

    /// Checks the real data from `just fetch-data`, when it has been fetched.
    /// Fails when the API has effects or item types this file doesn't know,
    /// which usually means a game update added something.
    #[test]
    fn real_data_is_fully_understood() {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../data");
        let Ok(equipment) = std::fs::read_to_string(dir.join("equipment_en.json")) else {
            eprintln!("skipped: no data/ (run `just fetch-data`)");
            return;
        };

        #[derive(Deserialize)]
        struct List {
            items: Vec<serde_json::Value>,
        }
        let list: List = serde_json::from_str(&equipment).unwrap();
        let mut unknown_effects = std::collections::BTreeSet::new();
        let mut unknown_types = std::collections::BTreeSet::new();
        // Types that can't be worn by a character.
        let unworn = [78, 79, 81, 102, 157, 161, 190, 193, 212];
        for item in &list.items {
            let type_id = item["type"]["id"].as_u64().unwrap() as u32;
            if item_kind(type_id).is_none() && !unworn.contains(&type_id) {
                unknown_types.insert((type_id, item["type"]["name"].to_string()));
            }
            for effect in item["effects"].as_array().into_iter().flatten() {
                let id = effect["type"]["id"].as_u64().unwrap() as u32;
                let active = effect["type"]["is_active"].as_bool().unwrap_or(false);
                if !active && effect_stat(id).is_none() && !NON_STAT_EFFECTS.contains(&id) {
                    unknown_effects.insert((id, effect["type"]["name"].to_string()));
                }
            }
        }
        assert!(
            unknown_types.is_empty(),
            "unknown item types: {unknown_types:?}"
        );
        assert!(
            unknown_effects.is_empty(),
            "unknown effects: {unknown_effects:?}"
        );

        // Every id must be a u32: odd ones are skipped when parsing, so check here.
        let bad_ids: Vec<_> = list
            .items
            .iter()
            .filter(|i| {
                i["ankama_id"]
                    .as_u64()
                    .and_then(|id| u32::try_from(id).ok())
                    .is_none()
            })
            .map(|i| i["ankama_id"].to_string())
            .collect();
        assert!(bad_ids.is_empty(), "item ids that aren't u32: {bad_ids:?}");
        let sets: serde_json::Value =
            serde_json::from_str(&std::fs::read_to_string(dir.join("sets_en.json")).unwrap())
                .unwrap();
        let bad_set_ids: Vec<_> = sets["sets"]
            .as_array()
            .unwrap()
            .iter()
            .chain(
                list.items
                    .iter()
                    .filter_map(|i| i.get("parent_set"))
                    .filter(|s| !s.is_null()),
            )
            .map(|s| {
                s.get("ankama_id")
                    .or(s.get("id"))
                    .cloned()
                    .unwrap_or_default()
            })
            .filter(|id| id.as_u64().and_then(|id| u32::try_from(id).ok()).is_none())
            .map(|id| id.to_string())
            .collect();
        assert!(
            bad_set_ids.is_empty(),
            "set ids that aren't u32: {bad_set_ids:?}"
        );

        let data = from_dir(&dir).unwrap();
        // No duplicates, or lookups by id would pick the wrong item.
        let unique: std::collections::HashSet<_> = data.items.iter().map(|i| i.id).collect();
        assert_eq!(unique.len(), data.items.len(), "duplicate item ids");
        let items = crate::Items::new(&data);
        assert!(items.len() > 3000, "only {} items", items.len());
    }
}
