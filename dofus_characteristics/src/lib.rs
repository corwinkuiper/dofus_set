use std::{
    fmt::Debug,
    ops::{AddAssign, Index, IndexMut, SubAssign},
};

use serde::{Deserialize, Serialize};

pub const STAT_COUNT: usize = 51;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Characteristic([i32; STAT_COUNT]);

impl Serialize for Characteristic {
    fn serialize<S>(&self, serializer: S) -> Result<S::Ok, S::Error>
    where
        S: serde::Serializer,
    {
        self.0.serialize(serializer)
    }
}

impl Index<Stat> for Characteristic {
    type Output = i32;

    fn index(&self, index: Stat) -> &Self::Output {
        &self.0[index as usize]
    }
}

impl IndexMut<Stat> for Characteristic {
    fn index_mut(&mut self, index: Stat) -> &mut Self::Output {
        &mut self.0[index as usize]
    }
}

/// An item's equip conditions. `accepts` returns how badly the conditions are
/// broken: 0 when they are met, larger the further away the set is.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum Restriction {
    #[default]
    None,
    All {
        of: Vec<Restriction>,
    },
    Any {
        of: Vec<Restriction>,
    },
    Stat {
        stat: Stat,
        op: Operator,
        value: i32,
    },
    /// Compared against the total number of active set bonuses.
    SetBonus {
        op: Operator,
        value: i32,
    },
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum Operator {
    #[serde(rename = ">")]
    GreaterThan,
    #[serde(rename = "<")]
    LessThan,
}

impl Operator {
    /// How far `actual` is from satisfying `actual <op> value`.
    fn shortfall(self, actual: i32, value: i32) -> i32 {
        match self {
            Operator::GreaterThan => ((value + 1) - actual).max(0),
            Operator::LessThan => (actual - (value - 1)).max(0),
        }
    }
}

impl Restriction {
    pub fn is_none(&self) -> bool {
        matches!(self, Restriction::None)
    }

    pub fn accepts(&self, characteristics: &Characteristic, set_bonus: i32) -> i32 {
        match self {
            Restriction::None => 0,
            Restriction::All { of } => of
                .iter()
                .map(|r| r.accepts(characteristics, set_bonus))
                .sum(),
            // Met when any branch is met, so the cost is that of the closest branch.
            Restriction::Any { of } => of
                .iter()
                .map(|r| r.accepts(characteristics, set_bonus))
                .min()
                .unwrap_or(0),
            Restriction::Stat { stat, op, value } => {
                let multiplier = if matches!(stat, Stat::AP | Stat::MP) {
                    100
                } else {
                    1
                };
                op.shortfall(characteristics[*stat], *value) * multiplier
            }
            Restriction::SetBonus { op, value } => op.shortfall(set_bonus, *value) * 100,
        }
    }
}

impl Characteristic {
    pub fn new() -> Self {
        Self([0; STAT_COUNT])
    }

    pub fn iter(&self) -> core::slice::Iter<'_, i32> {
        self.0.iter()
    }

    pub const fn new_from_raw(raw: [i32; STAT_COUNT]) -> Self {
        Self(raw)
    }

    /// Builds a characteristic from `(stat, value)` pairs. Repeated stats add up.
    pub fn from_pairs<'a>(pairs: impl IntoIterator<Item = &'a (Stat, i32)>) -> Self {
        let mut c = Self::new();
        for &(stat, value) in pairs {
            c[stat] += value;
        }
        c
    }

    /// The non-zero stats as `(stat, value)` pairs.
    pub fn to_pairs(&self) -> Vec<(Stat, i32)> {
        self.0
            .iter()
            .enumerate()
            .filter(|(_, &v)| v != 0)
            .map(|(i, &v)| (Stat::from_repr(i).expect("index in range"), v))
            .collect()
    }
}

impl Default for Characteristic {
    fn default() -> Self {
        Self::new()
    }
}

impl AddAssign<&Self> for Characteristic {
    fn add_assign(&mut self, rhs: &Self) {
        for (a, b) in self.0.iter_mut().zip(rhs.0.iter()) {
            *a += *b;
        }
    }
}

impl SubAssign<&Self> for Characteristic {
    fn sub_assign(&mut self, rhs: &Self) {
        for (a, b) in self.0.iter_mut().zip(rhs.0.iter()) {
            *a -= *b;
        }
    }
}

const STAT_NAMES: &[&str] = &[
    "AP",
    "MP",
    "Range",
    "Vitality",
    "Agility",
    "Chance",
    "Strength",
    "Intelligence",
    "Power",
    "Critical",
    "Wisdom",
    "AP Reduction",
    "AP Parry",
    "MP Reduction",
    "MP Parry",
    "Heals",
    "Lock",
    "Dodge",
    "Initiative",
    "Summons",
    "Prospecting",
    "pods",
    "Damage",
    "Critical Damage",
    "Neutral Damage",
    "Earth Damage",
    "Fire Damage",
    "Water Damage",
    "Air Damage",
    "Reflect",
    "Trap Damage",
    "Power (traps)",
    "Pushback Damage",
    "% Spell Damage",
    "% Weapon Damage",
    "% Ranged Damage",
    "% Melee Damage",
    "Neutral Resistance",
    "% Neutral Resistance",
    "Earth Resistance",
    "% Earth Resistance",
    "Fire Resistance",
    "% Fire Resistance",
    "Water Resistance",
    "% Water Resistance",
    "Air Resistance",
    "% Air Resistance",
    "Critical Resistance",
    "Pushback Resistance",
    "% Ranged Resistance",
    "% Melee Resistance",
];

// every possible stat an item could have
#[derive(Copy, Clone, Debug, PartialEq, Eq, strum::FromRepr)]
#[allow(dead_code)]
pub enum Stat {
    AP,
    MP,
    Range,
    Vitality,
    Agility,
    Chance,
    Strength,
    Intelligence,
    Power,
    Critical,
    Wisdom,

    APReduction,
    APParry,
    MPReduction,
    MPParry,
    Heal,
    Lock,
    Dodge,
    Initiative,
    Summons,
    Prospecting,
    Pods,

    Damage,
    DamageCritical,
    DamageNeutral,
    DamageEarth,
    DamageFire,
    DamageWater,
    DamageAir,
    Reflect,
    DamageTrap,
    PowerTrap,
    DamagePushback,
    DamageSpell,
    DamageWeapon,
    DamageRange,
    DamageMelee,

    ResistanceNeutralFixed,
    ResistanceNeutralPercent,
    ResistanceEarthFixed,
    ResistanceEarthPercent,
    ResistanceFireFixed,
    ResistanceFirePercent,
    ResistanceWaterFixed,
    ResistanceWaterPercent,
    ResistanceAirFixed,
    ResistanceAirPercent,
    ResistanceCritical,
    ResistancePushback,
    ResistanceRange,
    ResistanceMelee,
}

/// Stats are stored and sent as their index.
impl Serialize for Stat {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_u8(*self as u8)
    }
}

impl<'de> Deserialize<'de> for Stat {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let index = u8::deserialize(deserializer)?;
        Stat::from_repr(index as usize)
            .ok_or_else(|| serde::de::Error::custom(format!("unknown stat {index}")))
    }
}

impl std::fmt::Display for Stat {
    fn fmt(&self, f: &mut std::fmt::Formatter) -> std::fmt::Result {
        let s = STAT_NAMES[*self as usize];
        write!(f, "{s}")
    }
}

pub fn stat_is_element(n: usize) -> bool {
    n >= Stat::Agility as usize && n <= Stat::Intelligence as usize
}

pub const STAT_ELEMENT: [Stat; 4] = [
    Stat::Agility,
    Stat::Chance,
    Stat::Strength,
    Stat::Intelligence,
];

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stat_convert_to_str() {
        assert_eq!(Stat::Vitality.to_string(), "Vitality");
        assert_eq!(Stat::ResistanceAirFixed.to_string(), "Air Resistance");
    }

    #[test]
    fn less_than_set_restriction_is_correct() {
        let restriction = Restriction::SetBonus {
            op: Operator::LessThan,
            value: 3,
        };

        assert_eq!(restriction.accepts(&Characteristic::new(), 2), 0);
        assert_eq!(restriction.accepts(&Characteristic::new(), 3), 100);
    }

    #[test]
    fn any_is_met_when_one_branch_is_met() {
        let mut stats = Characteristic::new();
        stats[Stat::Strength] = 50;
        let any = Restriction::Any {
            of: vec![
                Restriction::Stat {
                    stat: Stat::Strength,
                    op: Operator::GreaterThan,
                    value: 40,
                },
                Restriction::Stat {
                    stat: Stat::Agility,
                    op: Operator::GreaterThan,
                    value: 40,
                },
            ],
        };
        assert_eq!(any.accepts(&stats, 0), 0);

        let all = Restriction::All {
            of: match any {
                Restriction::Any { of } => of,
                _ => unreachable!(),
            },
        };
        assert_eq!(all.accepts(&stats, 0), 41);
    }

    #[test]
    fn restriction_round_trips_through_json() {
        let r = Restriction::All {
            of: vec![
                Restriction::Stat {
                    stat: Stat::AP,
                    op: Operator::LessThan,
                    value: 12,
                },
                Restriction::SetBonus {
                    op: Operator::LessThan,
                    value: 3,
                },
            ],
        };
        let json = serde_json::to_string(&r).unwrap();
        assert_eq!(serde_json::from_str::<Restriction>(&json).unwrap(), r);
    }
}
