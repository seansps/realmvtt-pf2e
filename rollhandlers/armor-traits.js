// Armor check penalty exceptions and armor traits (Player Core pg. 272-275;
// ponderous is from Treasure Vault (Remastered) pg. 220), following the reference data's
// character prepareSkills, prepareSaves and createPonderousPenalty.
//
//   - Check penalty: Strength- and Dexterity-based skill checks while the
//     wearer's Strength is below the armor's, never on a check with the attack
//     trait (Grapple, Trip, Shove, Disarm, Reposition, Escape)
//   - Flexible: no check penalty on Acrobatics or Athletics
//   - Noisy: the check penalty applies to Stealth even when the Strength is
//     met
//   - Bulwark: on a Reflex save against a damaging effect, +3 instead of the
//     Dexterity modifier. On by itself for a basic save; offered unticked on
//     other Reflex saves
//   - Ponderous: a -1 untyped penalty to initiative, or the check penalty
//     when the Strength isn't met and that's worse
//   - Hindering (the Speed calculation) and comfort (the Rest prompt) were
//     already in place

// The worn armor's traits, lowercase
function getArmorTraitNames(bestArmor) {
  return getTraitNameList(bestArmor?.armor?.traits || []);
}

function hasArmorTrait(bestArmor, trait) {
  return getArmorTraitNames(bestArmor).includes(trait);
}

// Whether the wearer's Strength modifier meets the armor's requirement (no
// requirement counts as met)
function meetsArmorStrength(record, bestArmor) {
  const required = getArmorStrengthRequirement(bestArmor?.armor?.strength);
  if (required === null) return true;
  const strength = parseInt(record?.data?.str ?? 0, 10) || 0;
  return strength >= required;
}

// Whether a check has the attack trait: a basic skill action marked attack
// (SKILL_ACTIONS), or a source that passed the trait
function isAttackTraitCheck(context = {}) {
  const traits = getTraitNameList(context.origin?.data?.traits || []);
  if (traits.includes("attack")) return true;
  const name = String(context.action?.name || "").trim().toLowerCase();
  if (!name) return false;
  return Object.values(SKILL_ACTIONS)
    .flat()
    .some((action) => action.attack && action.name.toLowerCase() === name);
}

// Whether the armor's check penalty applies to this check (the reference data's
// predicates): never with the attack trait; Acrobatics and Athletics unless
// the Strength is met or the armor is flexible; Stealth unless the Strength
// is met and the armor isn't noisy; any other check unless the Strength is
// met. Without a skill in the context, the plain Strength rule.
function isCheckPenaltyApplied(record, bestArmor, context = {}) {
  if (isAttackTraitCheck(context)) return false;
  const met = meetsArmorStrength(record, bestArmor);
  const skill = String(context.statistic || "").toLowerCase();
  if (skill === "acrobatics" || skill === "athletics") {
    return !met && !hasArmorTrait(bestArmor, "flexible");
  }
  if (skill === "stealth" && hasArmorTrait(bestArmor, "noisy")) return true;
  return !met;
}

// Bulwark: +3 instead of the Dexterity modifier on a Reflex save against a
// damaging effect. A basic save is one; any other Reflex save gets it
// unticked. Null without bulwark armor, or when it changes nothing.
function getBulwarkModifier(record, saveType, basic = false, mighty = false) {
  if (saveType !== "reflex" || record?.recordType !== "characters") return null;
  if (!hasArmorTrait(getBestEquippedArmor(record), "bulwark")) return null;
  const dex = parseInt(record.data?.dex ?? 0, 10) || 0;
  // Mighty Bulwark: +4, on every Reflex save
  const bonus = mighty ? 4 : 3;
  const value = bonus - dex;
  if (value === 0) return null;
  return {
    name: mighty ? "Mighty Bulwark (+4 instead of Dex)" : "Bulwark (+3 instead of Dex, damaging effects)",
    type: "",
    value,
    isPenalty: value < 0,
    valueType: "number",
    active: mighty || !!basic,
  };
}

// Ponderous: a -1 penalty to initiative, untyped (Treasure Vault, the reference data),
// or the check penalty when the Strength isn't met and it's worse. An
// initiativePenalty modifier, so the initiative roll picks it up. Null
// without ponderous armor.
function getPonderousModifier(record, bestArmor) {
  if (record?.recordType !== "characters" || !hasArmorTrait(bestArmor, "ponderous")) return null;
  const checkPenalty = Math.abs(parseInt(bestArmor?.armor?.checkPenalty, 10) || 0);
  const penalty = meetsArmorStrength(record, bestArmor) ? 1 : Math.max(1, checkPenalty);
  return {
    value: -penalty,
    isPenalty: true,
    valueType: "number",
    name: "Ponderous",
    type: "",
    modifierType: "initiativePenalty",
    field: "",
    active: true,
    slug: "ponderous",
  };
}

// ---------------------------------------------------------------- Shields

// Shields (Player Core pg. 276-277; hefty is Treasure Vault (Remastered)
// pg. 219; roadmap H24):
//   - Shield Block: the damage card's Apply Damage to Shield button only for a
//     raised shield that isn't broken (a broken item can't be used for its
//     normal function), on a creature with Shield Block (a character's feat,
//     an NPC's ability)
//   - Hefty N: raising it takes 2 actions unless the Strength modifier is at
//     least N; the Raise a Shield card says so
//   - Destroyed at 0 Hit Points: the damage card says so and the shield is
//     lowered (applyDamage)
//   - Shield Strikes: an equipped shield has its own attack row, and the
//     attack code treats it as a weapon (getShieldWeapon); a broken one can't
//     Strike, and a thrown one is dropped (getShieldCarriedValues)

// Whether a creature has Shield Block: a character's feat, or an NPC's
// ability of that name
function hasShieldBlock(creature) {
  if (!creature) return false;
  if (creature.recordType === "npcs") {
    return (creature.data?.actions || []).some((action) => `${action?.name || ""}`.trim().toLowerCase() === "shield block");
  }
  return hasFeatNamed(creature, "Shield Block");
}

// Whether a creature can Shield Block now: its shield raised, not broken, and
// the reaction to use
function canShieldBlock(creature) {
  return (
    creature?.data?.shieldRaised === "true" &&
    creature?.data?.shieldBroken !== true &&
    hasShieldBlock(creature)
  );
}

// Whether a shield's Hit Points ({ value, max }) are at or below its Broken
// Threshold, half its max. A shield with no max filled in isn't broken.
function isShieldBroken(hp) {
  const max = parseInt(hp?.max, 10) || 0;
  return max > 0 && (parseInt(hp.value, 10) || 0) <= Math.floor(max / 2);
}

// The number on a shield's hefty trait ("Hefty-2", "Hefty 2"), or null
function getShieldHefty(traits) {
  const hefty = getTraitNameList(traits || []).find((trait) => /^hefty[\s-]*\d+$/.test(trait));
  return hefty ? parseInt(hefty.replace(/\D+/g, ""), 10) : null;
}

// The Raise a Shield card's note for a hefty shield the creature's Strength
// doesn't meet, or ""
function getRaiseShieldNote(creature) {
  const hefty = getShieldHefty(getBestEquippedArmor(creature)?.shield?.traits);
  if (hefty === null) return "";
  const strength = parseInt(creature?.data?.str, 10) || 0;
  if (strength >= hefty) return "";
  return `Hefty ${hefty}: raising it takes 2 actions (Strength ${strength >= 0 ? "+" : ""}${strength}, under +${hefty}).`;
}

const SHIELD_DAMAGE_TYPES = {
  b: "bludgeoning",
  p: "piercing",
  s: "slashing",
  bludgeoning: "bludgeoning",
  piercing: "piercing",
  slashing: "slashing",
  acid: "acid",
  cold: "cold",
  electricity: "electricity",
  fire: "fire",
  force: "force",
  mental: "mental",
  poison: "poison",
  sonic: "sonic",
  spirit: "spirit",
  vitality: "vitality",
  void: "void",
};

// Parse trailing weapon traits on a Battlement trait ("Battlement 1d8 P
// Unwieldy", "battlement-1d4-acid-twin", "Battlement 1d6 S Versatile P")
function parseBattlementTraits(rawTraits) {
  const tokens = String(rawTraits || "")
    .trim()
    .split(/[-\s]+/)
    .filter(Boolean);
  const out = [];
  const cap = (w) => (w ? w.charAt(0).toUpperCase() + w.slice(1).toLowerCase() : "");
  for (let i = 0; i < tokens.length; i++) {
    const low = tokens[i].toLowerCase();
    const next = (tokens[i + 1] || "").toLowerCase();
    const next2 = (tokens[i + 2] || "").toLowerCase();
    if (low === "versatile" && next) {
      out.push(`Versatile-${next.length === 1 ? next.toUpperCase() : cap(next)}`);
      i++;
    } else if (low === "free" && next === "hand") {
      out.push("Free-Hand");
      i++;
    } else if (low === "two" && next === "hand" && next2) {
      out.push(`Two-Hand-${next2.toLowerCase()}`);
      i += 2;
    } else if (low === "ranged" && (next === "shove" || next === "trip")) {
      out.push(`Ranged ${cap(next)}`);
      i++;
    } else if (
      ["deadly", "fatal", "jousting", "thrown", "volley", "expend", "magazine", "tracking"].includes(low) &&
      next
    ) {
      out.push(`${cap(low)}-${next.toLowerCase()}`);
      i++;
    } else {
      out.push(cap(low));
    }
  }
  return out;
}

// A shield as the weapon it Strikes with, as the reference data's
// ShieldPF2e.generateWeapon (Attacking with a Shield, Player Core pg. 277): a
// martial weapon in the shield group doing 1d4 bludgeoning, or its integrated
// or battlement weapon's damage ("Integrated-1d6-S-Versatile-P",
// "Battlement 1d8 P Unwieldy", "Battlement 1d4 Acid Twin"), with Shield Throw N
// as Thrown N. Built when it's used, so nothing is written to the inventory; it
// keeps the shield's _id and data (its versatile choice, thrown toggle and
// count). Null for anything but a shield.
function getShieldWeapon(item) {
  if (item?.data?.type !== "shield") return null;
  let damage = { dice: 1, die: "d4", damageType: "bludgeoning" };
  const traits = [];
  (Array.isArray(item.data.traits) ? item.data.traits : []).forEach((trait) => {
    const name = `${trait}`.trim();
    const lower = name.toLowerCase();
    const integrated = lower.match(/^integrated[-\s](\d+)d(\d+)[-\s]([bps])(?:[-\s]versatile[-\s]([bps]))?$/);
    const battlement = lower.match(/^battlement[-\s](\d+)d(\d+)[-\s]([a-z]+)(?:[-\s](.+))?$/);
    const shieldThrow = lower.match(/^shield[-\s]throw[-\s](\d+)$/);
    if (integrated) {
      damage = {
        dice: parseInt(integrated[1], 10),
        die: `d${integrated[2]}`,
        damageType: SHIELD_DAMAGE_TYPES[integrated[3]],
      };
      if (integrated[4]) traits.push(`Versatile-${integrated[4].toUpperCase()}`);
    } else if (battlement && SHIELD_DAMAGE_TYPES[battlement[3]]) {
      damage = {
        dice: parseInt(battlement[1], 10),
        die: `d${battlement[2]}`,
        damageType: SHIELD_DAMAGE_TYPES[battlement[3]],
      };
      if (battlement[4]) {
        traits.push(...parseBattlementTraits(battlement[4]));
      }
    } else if (shieldThrow) {
      traits.push(`Thrown-${shieldThrow[1]}`);
    } else if (!/^hefty[-\s]*\d+$/.test(lower)) {
      traits.push(name);
    }
  });
  // Built-in spikes, a boss or a klar with runes, as its text prints them:
  // "The lion's head functions as +1 striking shield boss"
  const text = String(item.data.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  const built = text.match(/\+(\d) (?:(greater|major) )?striking (?:\w+ )?(shield spikes|shield boss|(?:\w+ )?klar)/i);
  const potency = parseInt(item.data.runes?.potency, 10) || (built ? parseInt(built[1], 10) : 0);
  const striking = parseInt(item.data.runes?.striking, 10) || (built ? { greater: 2, major: 3 }[(built[2] || "").toLowerCase()] || 1 : 0);
  if (built && /spikes|boss/i.test(built[3])) damage = { dice: 1, die: "d6", damageType: /spikes/i.test(built[3]) ? "piercing" : "bludgeoning" };
  return {
    ...item,
    data: {
      ...item.data,
      type: "weapon",
      itemCategory: "Martial",
      group: "Shield",
      damage,
      traits,
      range: null,
      usage: "held-in-one-hand",
      runes: { potency, striking, property: item.data.runes?.property || [] },
    },
  };
}

// The values that move a shield from the hand (thrown, stowed or dropped): its
// carried state, its hand freed (weapon-traits.js), and lowered if raised.
// The caller recalculates after writing them (onAddEditFeature), as the
// inventory's carried dropdown does, so its AC goes with it.
function getShieldCarriedValues(record, shield, shieldDataPath, carried) {
  const values = {
    [`${shieldDataPath}.data.carried`]: carried,
    ...getHandsValues(record, { [shield?._id]: { carried } }),
  };
  if (record?.data?.shieldRaised === "true") values["data.shieldRaised"] = "false";
  return values;
}
