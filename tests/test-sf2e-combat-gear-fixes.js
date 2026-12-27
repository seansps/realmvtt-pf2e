// Tests for Starfinder 2e combat, gear, armor, language, and Area Fire fixes
// in common.js, armor-traits.js, area-fire.js, PF2e.js, and attack.js.
// Run: node tests/test-sf2e-combat-gear-fixes.js

const fs = require("fs");
const vm = require("vm");
const { createSandbox } = require("./sandbox");
const { assert, assertIncludes, section, summary } = require("./test-helpers");

const ctx = createSandbox();
const state = ctx.__state;

// Resolve dot-paths cleanly just like live Realm VTT api.getValueOnRecord
ctx.api.getValueOnRecord = (rec, pathStr) => {
  if (!rec || !pathStr) return undefined;
  return String(pathStr)
    .split(".")
    .reduce((cur, key) => (cur && cur[key] !== undefined ? cur[key] : undefined), rec);
};

function makeCharacter(overrides = {}) {
  const { data: extraData, ...rest } = overrides;
  return {
    _id: "pc-1",
    recordType: "characters",
    name: "Nova",
    effects: [],
    effectIds: [],
    fields: {},
    data: {
      level: 6,
      str: 3,
      dex: 4,
      con: 2,
      int: 1,
      wis: 1,
      cha: 2,
      classDC: 22,
      curhp: 100,
      hitpoints: 100,
      attackProficiencies: { simple: 2, martial: 2, unarmed: 2 },
      ancestries: [{ name: "Human", data: { speed: "25 feet", hp: 8 } }],
      classes: [{ name: "Soldier", data: { hp: 10, features: [] } }],
      feats: [],
      bonusFeats: [],
      inventory: [],
      ...extraData,
    },
    ...rest,
  };
}

function makeToken(record, id = "tok-1", extra = {}) {
  return {
    _id: id,
    recordType: record.recordType || "characters",
    recordId: record._id,
    name: record.name,
    identified: true,
    record,
    data: record.data,
    effects: record.effects || [],
    effectValues: {},
    ...extra,
  };
}

function runAttack(record, weapon, { targets = [], distance = 15, attackerToken = null } = {}) {
  const saved = {
    getToken: ctx.api.getToken,
    getTargets: ctx.api.getTargets,
    getDistance: ctx.api.getDistance,
    promptRoll: ctx.api.promptRoll,
    setValues: ctx.api.setValues,
    showNotification: ctx.api.showNotification,
  };
  let captured = null;
  const written = {};
  const notices = [];
  const ourTok = attackerToken || makeToken(record, "tok-attacker");
  ctx.api.getToken = () => ourTok;
  ctx.api.getTargets = () => targets;
  ctx.api.getDistance = () => distance;
  ctx.api.promptRoll = (name, dice, modifiers, metadata) => {
    captured = { name, dice, modifiers: modifiers || [], metadata: metadata || {} };
  };
  ctx.api.setValues = (values, cb) => {
    Object.assign(written, values);
    if (cb) cb();
  };
  ctx.api.showNotification = (msg) => notices.push(msg);
  try {
    ctx.performAttackRoll(record, weapon, "data.inventory.0", 1);
  } finally {
    Object.assign(ctx.api, saved);
  }
  return { ...(captured || { modifiers: [], metadata: {} }), rolled: !!captured, written, notices };
}

function applyDealt(target, roll) {
  const startHp = target.data.curhp;
  state.lastSet = null;
  ctx.applyDamage(target, roll, false, null, false);
  const set = state.lastSet || {};
  return startHp - ("data.curhp" in set ? set["data.curhp"] : startHp);
}

// =========================================================================
section("1. Grenades self-consuming like Bombs (common.js, area-fire.js)");
// =========================================================================
{
  const grenade = {
    _id: "gren-1",
    name: "Frag Grenade (Commercial)",
    recordType: "items",
    data: {
      type: "weapon",
      carried: "equipped",
      itemCategory: "martial",
      group: "Grenade",
      count: 3,
      range: 20,
      reload: "-",
      damage: { dice: 1, die: "d8", damageType: "piercing" },
      traits: ["Common", "Consumable", "Grenade", "Tech"],
      description: "<p>Deals 1d8 piercing damage in a 10-foot burst.</p>",
    },
  };
  const bomb = {
    _id: "bomb-1",
    name: "Alchemist's Fire",
    recordType: "items",
    data: {
      type: "weapon",
      carried: "equipped",
      itemCategory: "martial",
      group: "Bomb",
      count: 2,
      range: 20,
      reload: "-",
      damage: { dice: 1, die: "d8", damageType: "fire" },
      traits: ["Alchemical", "Bomb", "Consumable"],
    },
  };
  const rifle = {
    _id: "rifle-1",
    name: "Laser Rifle",
    recordType: "items",
    data: { type: "weapon", group: "Laser", range: 100, traits: ["Tech"] },
  };

  assert("grenade recognized as self-consuming", ctx.isSelfConsumingWeapon(grenade), true);
  assert("grenade recognized by group alone", ctx.isSelfConsumingWeapon({ data: { group: "grenade", traits: [] } }), true);
  assert("bomb recognized as self-consuming", ctx.isSelfConsumingWeapon(bomb), true);
  assert("normal rifle is not self-consuming", ctx.isSelfConsumingWeapon(rifle), false);

  assert("getItemFields hides ammoSelect for grenade", ctx.getItemFields(grenade).ammoSelect.hidden, true);
  const syncVals = {};
  ctx.setItemFields(grenade, "data.inventory.0", syncVals);
  assert("setItemFields syncs grenade ammo from count when unset", syncVals["data.inventory.0.data.ammo"], 3);

  const pc = makeCharacter({ data: { inventory: [grenade] } });
  const strikeRes = runAttack(pc, grenade);
  assert("grenade Strike rolls without false out-of-ammo", strikeRes.rolled, true);
  assert("grenade Strike decrements count from 3 to 2", strikeRes.written["data.inventory.0.data.count"], 2);
  assert("grenade Strike decrements ammo from 3 to 2", strikeRes.written["data.inventory.0.data.ammo"], 2);

  const grenadeArea = ctx.getWeaponAreaFire(grenade);
  const areaSpend = ctx.getAreaFireAmmoValues(pc, grenade, "data.inventory.0", grenadeArea);
  assert("grenade Area Fire succeeds with ammo unset (uses count)", areaSpend.values !== null, true);
  assert("grenade Area Fire decrements count and ammo to 2", [
    areaSpend.values["data.inventory.0.data.count"],
    areaSpend.values["data.inventory.0.data.ammo"],
  ], [2, 2]);

  const emptyGrenade = { ...grenade, data: { ...grenade.data, count: 0, ammo: 0 } };
  assert(
    "empty grenade Area Fire refuses",
    ctx.getAreaFireAmmoValues(makeCharacter({ data: { inventory: [emptyGrenade] } }), emptyGrenade, "data.inventory.0", grenadeArea).values,
    null,
  );

  // PF2e Bomb still self-consumes cleanly
  const bombPc = makeCharacter({ data: { inventory: [bomb] } });
  const bombSpend = ctx.getAmmoSpendValues(bombPc, bomb, "data.inventory.0", { expend: 1, isBomb: true });
  assert("PF2e bomb decrements count and ammo from 2 to 1", [
    bombSpend.values["data.inventory.0.data.count"],
    bombSpend.values["data.inventory.0.data.ammo"],
  ], [1, 1]);
}

// =========================================================================
section("2. Analog Magazine N + Projectile Ammo reload and firing (common.js)");
// =========================================================================
{
  const projAmmo = (count) => ({
    _id: "proj-1",
    name: "Projectile Ammo",
    recordType: "items",
    data: {
      type: "consumable",
      itemCategory: "Ammo",
      count,
      uses: { max: 1, value: 1, autoDestroy: true },
    },
  });
  const battery = (value = 20, count = 1) => ({
    _id: "batt-1",
    name: "Battery (Tactical)",
    recordType: "items",
    data: {
      type: "consumable",
      itemCategory: "Ammo",
      count,
      uses: { max: 20, value, autoDestroy: false },
    },
  });
  const magRifle = (extra = {}) => ({
    _id: "mag-rifle",
    name: "Magnetar Rifle",
    recordType: "items",
    data: {
      type: "weapon",
      carried: "equipped",
      itemCategory: "martial",
      group: "Projectile",
      range: 60,
      reload: "1",
      expend: 1,
      ammoSelect: "proj-1",
      ammo: 10,
      loadedAmmo: false,
      loadedCount: 0,
      traits: ["Common", "Analog", "Automatic", "Magazine 20"],
      damage: { dice: 1, die: "d8", damageType: "piercing" },
      ...extra,
    },
  });

  assert("Magazine 20 capacity parsed", ctx.getWeaponMagazineCapacity(magRifle()), 20);
  assert("slug magazine-5 capacity parsed", ctx.getWeaponMagazineCapacity({ data: { traits: ["analog", "magazine-5"] } }), 5);
  assert("PF2e firearm without Magazine returns 0", ctx.getWeaponMagazineCapacity({ data: { traits: ["fatal-d10"] } }), 0);

  // Reloading Magazine 20 from a 10-round Projectile Ammo stack loads all 10 rounds
  const rifleEmpty = magRifle({ loadedCount: 0, loadedAmmo: false, ammo: 10 });
  const pc10 = makeCharacter({ data: { inventory: [rifleEmpty, projAmmo(10)] } });
  const reload10 = ctx.getMagazineReloadValues(pc10, rifleEmpty, "data.inventory.0");
  assert("reload loads Math.min(20 - 0, 10) = 10 rounds", reload10.loaded, 10);
  assert("weapon loadedCount=10, loadedMax=20, loadedAmmo=true", [
    reload10.values["data.inventory.0.data.loadedCount"],
    reload10.values["data.inventory.0.data.loadedMax"],
    reload10.values["data.inventory.0.data.loadedAmmo"],
  ], [10, 20, true]);
  assert("Projectile Ammo stack decremented 10 -> 0", reload10.values["data.inventory.1.data.count"], 0);
  assert("weapon ammo mirror updated to 0", reload10.values["data.inventory.0.data.ammo"], 0);

  // Partial reload tops up only the missing space (20 - 14 = 6 from 10 spare)
  const riflePartial = magRifle({ loadedCount: 14, loadedAmmo: true, ammo: 10 });
  const pcPartial = makeCharacter({ data: { inventory: [riflePartial, projAmmo(10)] } });
  const reloadPartial = ctx.getMagazineReloadValues(pcPartial, riflePartial, "data.inventory.0");
  assert("partial reload loads 6 rounds (14 -> 20)", [reloadPartial.loaded, reloadPartial.loadedCount, reloadPartial.remainingAmmo], [6, 20, 4]);
  assert("Projectile Ammo stack left with 4 spare rounds", reloadPartial.values["data.inventory.1.data.count"], 4);

  // Firing from loaded magazine when spare ammo is 0 succeeds and does NOT force reload until empty
  const rifleLoaded = magRifle({ loadedCount: 10, loadedMax: 20, loadedAmmo: true, ammo: 0 });
  const pcLoaded = makeCharacter({ data: { inventory: [rifleLoaded, projAmmo(0)] } });
  const shot1 = ctx.getAmmoSpendValues(pcLoaded, rifleLoaded, "data.inventory.0", { expend: 1, requiresReload: true });
  assert("shot 1 from 10-round loaded mag succeeds with 0 spare", shot1 !== null, true);
  assert("shot 1 decrements loadedCount to 9 and stays loaded", [
    shot1.values["data.inventory.0.data.loadedCount"],
    shot1.values["data.inventory.0.data.loadedAmmo"],
    shot1.needsReload,
  ], [9, true, false]);

  // Last round in magazine empties it and sets needsReload=true
  const rifleLast = magRifle({ loadedCount: 1, loadedMax: 20, loadedAmmo: true, ammo: 0 });
  const pcLast = makeCharacter({ data: { inventory: [rifleLast, projAmmo(0)] } });
  const shotLast = ctx.getAmmoSpendValues(pcLast, rifleLast, "data.inventory.0", { expend: 1, requiresReload: true });
  assert("last round in mag sets loadedCount=0, loadedAmmo=false, needsReload=true", [
    shotLast.values["data.inventory.0.data.loadedCount"],
    shotLast.values["data.inventory.0.data.loadedAmmo"],
    shotLast.needsReload,
  ], [0, false, true]);

  // Firing directly with loadedCount=0 and 25 spare rounds auto-loads a 20-round mag and spends 1
  const rifleDirect = magRifle({ loadedCount: 0, loadedAmmo: true, ammo: 25 });
  const pcDirect = makeCharacter({ data: { inventory: [rifleDirect, projAmmo(25)] } });
  const shotDirect = ctx.getAmmoSpendValues(pcDirect, rifleDirect, "data.inventory.0", { expend: 1, requiresReload: true });
  assert("direct fire loads 20 into mag (19 left), leaves 5 spare, needsReload=false", [
    shotDirect.values["data.inventory.0.data.loadedCount"],
    shotDirect.values["data.inventory.1.data.count"],
    shotDirect.needsReload,
  ], [19, 5, false]);

  // Auto-Fire sees loadedCount=5 on Magazine 20 weapon even when spare ammo=0
  const rifleAuto = magRifle({ loadedCount: 5, loadedMax: 20, loadedAmmo: true, ammo: 0 });
  const pcAuto = makeCharacter({ data: { inventory: [rifleAuto, projAmmo(0)] } });
  const autoSpend = ctx.getAreaFireAmmoValues(pcAuto, rifleAuto, "data.inventory.0", ctx.getWeaponAreaFire(rifleAuto, "auto-fire"), 3);
  assert("Auto-Fire with 5 loaded rounds vs 3 targets spends 4, leaves 1 loaded", [
    autoSpend.values["data.inventory.0.data.loadedCount"],
    /only 2 of the 3 targets/.test(autoSpend.note),
  ], [1, true]);

  // Battery (uses.max > 1) preserves existing charge-based behavior
  const laser = magRifle({
    _id: "laser-1",
    name: "Laser Pistol",
    ammoSelect: "batt-1",
    ammo: 1,
    loadedAmmo: true,
    loadedCount: 0,
    traits: ["Common", "Tech", "Magazine 20"],
  });
  const pcBatt = makeCharacter({ data: { inventory: [laser, battery(20, 1)] } });
  assert("Battery weapon bypasses single-use magazine reload", ctx.getMagazineReloadValues(pcBatt, laser, "data.inventory.0"), null);
  const battShot = ctx.getAmmoSpendValues(pcBatt, laser, "data.inventory.0", { expend: 1, requiresReload: true });
  assert("Battery deducts uses.value 20 -> 19, keeps count=1, needsReload=false", [
    battShot.values["data.inventory.1.data.uses.value"],
    battShot.values["data.inventory.1.data.count"],
    battShot.needsReload,
  ], [19, 1, false]);

  // PF2e firearm without Magazine N keeps single-shot reload behavior
  const pf2eGun = {
    _id: "gun-1",
    name: "Arquebus",
    recordType: "items",
    data: { type: "weapon", range: 150, reload: "1", ammoSelect: "rounds-1", ammo: 10, loadedAmmo: true, traits: ["Fatal-D12"] },
  };
  const pf2eRounds = { _id: "rounds-1", name: "Rounds", recordType: "items", data: { type: "consumable", itemCategory: "ammo", count: 10 } };
  const pcPf2e = makeCharacter({ data: { inventory: [pf2eGun, pf2eRounds] } });
  assert("PF2e firearm returns null for getMagazineReloadValues", ctx.getMagazineReloadValues(pcPf2e, pf2eGun, "data.inventory.0"), null);
  const pf2eShot = ctx.getAmmoSpendValues(pcPf2e, pf2eGun, "data.inventory.0", { expend: 1, requiresReload: true });
  assert("PF2e firearm deducts 1 round and forces reload", [
    pf2eShot.values["data.inventory.1.data.count"],
    pf2eShot.values["data.inventory.0.data.loadedAmmo"],
    pf2eShot.needsReload,
  ], [9, false, true]);
}

// =========================================================================
section("3. Battlement shields (armor-traits.js)");
// =========================================================================
{
  const shield = (name, traits) => ({
    _id: `sh-${name}`,
    name,
    recordType: "items",
    data: { type: "shield", hardness: 5, hp: { value: 20, max: 20 }, traits },
  });

  const doshkalani = ctx.getShieldWeapon(shield("Doshkalani", ["Common", "Analog", "Battlement 1d8 P Unwieldy", "Hefty 3"]));
  assert("Doshkalani (display): 1d8 piercing", doshkalani.data.damage, { dice: 1, die: "d8", damageType: "piercing" });
  assert("Doshkalani extracts Unwieldy and strips Hefty 3", [
    doshkalani.data.traits.includes("Unwieldy"),
    doshkalani.data.traits.some((t) => /hefty/i.test(t)),
  ], [true, false]);

  const slugShield = ctx.getShieldWeapon(shield("Slug Battlement", ["analog", "battlement-1d8-p-unwieldy"]));
  assert("slug battlement-1d8-p-unwieldy: 1d8 piercing + Unwieldy", [
    slugShield.data.damage,
    slugShield.data.traits.includes("Unwieldy"),
  ], [{ dice: 1, die: "d8", damageType: "piercing" }, true]);

  const geneshield = ctx.getShieldWeapon(shield("Spliced Geneshield", ["Common", "Battlement 1d4 Acid Twin", "Tech"]));
  assert("Spliced Geneshield: 1d4 acid + Twin", [
    geneshield.data.damage,
    geneshield.data.traits.includes("Twin"),
  ], [{ dice: 1, die: "d4", damageType: "acid" }, true]);

  const mediblocker = ctx.getShieldWeapon(shield("Mediblocker", ["Common", "Battlement 1d4 P Injection", "Hefty 2"]));
  assert("Mediblocker: 1d4 piercing + Injection", [
    mediblocker.data.damage,
    mediblocker.data.traits.includes("Injection"),
  ], [{ dice: 1, die: "d4", damageType: "piercing" }, true]);

  const versatileBattlement = ctx.getShieldWeapon(shield("Blade Shield", ["Battlement 1d6 S Versatile P"]));
  assert("Battlement Versatile P parsed", [
    versatileBattlement.data.damage,
    versatileBattlement.data.traits.includes("Versatile-P"),
  ], [{ dice: 1, die: "d6", damageType: "slashing" }, true]);

  const bareBattlement = ctx.getShieldWeapon(shield("Lissalan Barrier", ["Common", "Battlement", "Magical"]));
  assert("bare Battlement stays 1d4 bludgeoning and keeps trait", [
    bareBattlement.data.damage,
    bareBattlement.data.traits.includes("Battlement"),
  ], [{ dice: 1, die: "d4", damageType: "bludgeoning" }, true]);

  // PF2e Integrated shield unchanged
  const pf2eIntegrated = ctx.getShieldWeapon(shield("Razor Disc", ["Integrated-1d6-S-Versatile-P"]));
  assert("PF2e Integrated shield unchanged", [
    pf2eIntegrated.data.damage,
    pf2eIntegrated.data.traits.includes("Versatile-P"),
  ], [{ dice: 1, die: "d6", damageType: "slashing" }, true]);
}

// =========================================================================
section("4. Armor Specialization predicate & SF2e ceramic / polymer groups");
// =========================================================================
{
  const soldierFeature = {
    name: "Soldier Expertise",
    data: {
      modifiers: [
        { data: { active: true, type: "armorSpecialization", field: "medium", predicate: '["class:soldier"]' } },
        { data: { active: true, type: "armorSpecialization", field: "heavy", predicate: '["class:soldier"]' } },
      ],
    },
  };
  const mediumCeramic = {
    _id: "arm-cer-m",
    name: "Ceramic Defrex Hide",
    recordType: "items",
    data: { type: "armor", carried: "equipped", itemCategory: "medium", group: "ceramic", acBonus: 4, grade: "advanced", traits: ["Tech"] },
  };
  const heavyCeramic = {
    _id: "arm-cer-h",
    name: "Heavy Ceramic Plate",
    recordType: "items",
    data: { type: "armor", carried: "equipped", itemCategory: "heavy", group: "ceramic", acBonus: 6, grade: "superior", traits: ["Tech"] },
  };
  const mediumPolymer = {
    _id: "arm-pol-m",
    name: "Polymer Kasatha Microcord",
    recordType: "items",
    data: { type: "armor", carried: "equipped", itemCategory: "medium", group: "polymer", acBonus: 3, grade: "tactical", traits: ["Tech"] },
  };
  const heavyPolymer = {
    _id: "arm-pol-h",
    name: "Heavy Polymer Carapace",
    recordType: "items",
    data: { type: "armor", carried: "equipped", itemCategory: "heavy", group: "polymer", acBonus: 5, grade: "elite", traits: ["Tech"] },
  };
  const lightArmor = {
    _id: "arm-light",
    name: "Second Skin",
    recordType: "items",
    data: { type: "armor", carried: "equipped", itemCategory: "light", group: "polymer", acBonus: 1, grade: "tactical", traits: ["Tech"] },
  };

  const soldier = makeCharacter({
    data: {
      classes: [{ name: "Soldier", data: { features: [soldierFeature] } }],
      inventory: [mediumCeramic],
    },
  });
  const solarianWithSharedMod = makeCharacter({
    data: {
      classes: [{ name: "Solarian", data: { features: [soldierFeature] } }],
      inventory: [mediumCeramic],
    },
  });

  assert("hasArmorSpecializationEffect true for Soldier in medium armor", ctx.hasArmorSpecializationEffect(soldier, mediumCeramic), true);
  assert("hasArmorSpecializationEffect false for Solarian when predicate requires class:soldier", ctx.hasArmorSpecializationEffect(solarianWithSharedMod, mediumCeramic), false);
  assert("hasArmorSpecializationEffect false for light armor", ctx.hasArmorSpecializationEffect(soldier, lightArmor), false);

  // PF2e unpredicated armorSpecialization still works
  const pf2eChampion = makeCharacter({
    data: {
      classes: [{
        name: "Champion",
        data: {
          features: [{
            name: "Armor Expertise",
            data: { modifiers: [{ data: { active: true, type: "armorSpecialization", field: "plate" } }] },
          }],
        },
      }],
    },
  });
  const plate = { _id: "plate-1", name: "Full Plate", recordType: "items", data: { type: "armor", itemCategory: "heavy", group: "plate", runes: { potency: 1 } } };
  assert("PF2e plate armorSpecialization without predicate works", ctx.hasArmorSpecializationEffect(pf2eChampion, plate), true);

  // Ceramic resistances: medium (advanced -> bonus 1 => 1+1=2), heavy (superior -> bonus 2 => 2+2=4)
  const cerMedIwr = ctx.getIWR(soldier, { group: "ceramic", category: "medium", potency: 1 });
  assert("ceramic medium resists acid/cold/electricity/fire 2", [
    cerMedIwr.resistances.acid?.value,
    cerMedIwr.resistances.cold?.value,
    cerMedIwr.resistances.electricity?.value,
    cerMedIwr.resistances.fire?.value,
    cerMedIwr.resistances.slashing,
  ], [2, 2, 2, 2, undefined]);

  const cerHeavyIwr = ctx.getIWR(soldier, { group: "ceramic", category: "heavy", potency: 2 });
  assert("ceramic heavy resists acid/cold/electricity/fire 4", [
    cerHeavyIwr.resistances.acid?.value,
    cerHeavyIwr.resistances.cold?.value,
    cerHeavyIwr.resistances.electricity?.value,
    cerHeavyIwr.resistances.fire?.value,
  ], [4, 4, 4, 4]);

  // End-to-end applyDamage on Soldier in tactical Polymer medium armor (bonus 1 => area-damage resistance 2)
  const polymerSoldier = makeCharacter({
    data: {
      curhp: 100,
      hitpoints: 100,
      classes: [{ name: "Soldier", data: { features: [soldierFeature] } }],
      inventory: [mediumPolymer],
    },
  });
  const areaRoll = {
    types: [{ die: 6, value: 10, type: "fire" }],
    dice: [{ type: 6, value: 10 }],
    total: 10,
    metadata: { traits: ["fire"], damageCategories: ["area-damage"], damageType: "fire", damageSource: { area: true } },
  };
  const singleRoll = {
    types: [{ die: 6, value: 10, type: "fire" }],
    dice: [{ type: 6, value: 10 }],
    total: 10,
    metadata: { traits: ["fire"], damageCategories: [], damageType: "fire" },
  };
  assert("polymer medium Soldier resists 2 of 10 area damage (takes 8)", applyDealt(polymerSoldier, areaRoll), 8);
  assert("polymer medium Soldier does not resist single-target damage (takes 10)", applyDealt(polymerSoldier, singleRoll), 10);

  const heavyPolymerSoldier = makeCharacter({
    data: {
      curhp: 100,
      hitpoints: 100,
      classes: [{ name: "Soldier", data: { features: [soldierFeature] } }],
      inventory: [heavyPolymer],
    },
  });
  assert("polymer heavy elite Soldier resists 4 of 10 area damage (takes 6)", applyDealt(heavyPolymerSoldier, areaRoll), 6);

  assertIncludes("getArmorSpecializationDetails ceramic", ctx.getArmorSpecializationDetails("ceramic").description, "acid, cold, electricity, and fire");
  assertIncludes("getArmorSpecializationDetails polymer", ctx.getArmorSpecializationDetails("polymer").description, "area damage");
}

// =========================================================================
section("5. Volley penalty adjustModifier support (common.js)");
// =========================================================================
{
  const sniperRifle = {
    _id: "snip-1",
    name: "Shirren-Eye Rifle",
    recordType: "items",
    data: {
      type: "weapon",
      carried: "equipped",
      itemCategory: "martial",
      group: "Sniper",
      range: 120,
      reload: "1",
      ammo: 10,
      loadedAmmo: true,
      traits: ["Analog", "Fatal-D12", "Volley 30"],
      damage: { dice: 1, die: "d10", damageType: "piercing" },
    },
  };
  const enemy = { _id: "foe-1", recordType: "npcs", name: "Pirate", data: { ac: 20, level: 5 }, effects: [], effectValues: {} };
  const targetWrap = { token: enemy, distance: 15 };

  // Baseline: Volley penalty -2 applies within 30 ft
  const basePc = makeCharacter({ data: { inventory: [sniperRifle] } });
  const baseAttack = runAttack(basePc, sniperRifle, { targets: [targetWrap], distance: 15 });
  const baseVolley = baseAttack.modifiers.find((m) => /^Volley/.test(m.name));
  assert("baseline Volley applies -2 penalty within volley range", baseVolley?.value, -2);

  // Suppress mode suppresses Volley completely
  const suppressPc = makeCharacter({
    data: {
      inventory: [sniperRifle],
      classes: [{
        name: "Operative",
        data: {
          features: [{
            name: "Sniper",
            data: { modifiers: [{ data: { active: true, type: "adjustModifier", targetSlug: "volley", adjustMode: "suppress", value: "0" } }] },
          }],
        },
      }],
    },
  });
  const suppressAttack = runAttack(suppressPc, sniperRifle, { targets: [targetWrap], distance: 15 });
  assert("adjustModifier suppress removes Volley penalty", suppressAttack.modifiers.some((m) => /^Volley/.test(m.name)), false);

  // Override 0 mode suppresses Volley completely (both string and numeric valueType: "number")
  const overridePc = makeCharacter({
    data: {
      inventory: [sniperRifle],
      classes: [{
        name: "Operative",
        data: {
          features: [{
            name: "Sniper",
            data: { modifiers: [{ data: { active: true, type: "adjustModifier", targetSlug: "volley", adjustMode: "override", value: "0", valueType: "number" } }] },
          }],
        },
      }],
    },
  });
  const overrideAttack = runAttack(overridePc, sniperRifle, { targets: [targetWrap], distance: 15 });
  assert("adjustModifier numeric override 0 removes Volley penalty", overrideAttack.modifiers.some((m) => /^Volley/.test(m.name)), false);

  // Add +1 mode reduces Volley penalty from -2 to -1
  const addPc = makeCharacter({
    data: {
      inventory: [sniperRifle],
      feats: [{
        name: "Steady Aim",
        data: { modifiers: [{ data: { active: true, type: "adjustModifier", targetSlug: "volley", adjustMode: "add", value: "1" } }] },
      }],
    },
  });
  const addAttack = runAttack(addPc, sniperRifle, { targets: [targetWrap], distance: 15 });
  assert("adjustModifier add +1 reduces Volley penalty to -1", addAttack.modifiers.find((m) => /^Volley/.test(m.name))?.value, -1);

  // Predicated Volley suppression only applies to Aim-marked target
  const predPc = makeCharacter({
    data: {
      inventory: [sniperRifle],
      classes: [{
        name: "Operative",
        data: {
          features: [{
            name: "Sniper",
            data: {
              modifiers: [{
                data: {
                  active: true,
                  type: "adjustModifier",
                  targetSlug: "volley",
                  adjustMode: "override",
                  value: "0",
                  predicate: '["target:mark:aim"]',
                },
              }],
            },
          }],
        },
      }],
    },
  });
  const markedEnemy = {
    ...enemy,
    effects: [{ _id: "aim-eff", name: "Aim", rules: [{ type: "tokenMark", value: "aim" }] }],
    effectValues: { "aim-eff": { tokenId: "tok-attacker" } },
  };
  const markedAttack = runAttack(predPc, sniperRifle, { targets: [{ token: markedEnemy, distance: 15 }], distance: 15 });
  const unmarkedAttack = runAttack(predPc, sniperRifle, { targets: [targetWrap], distance: 15 });
  assert("predicated Volley suppression removes penalty vs Aim mark", markedAttack.modifiers.some((m) => /^Volley/.test(m.name)), false);
  assert("predicated Volley suppression keeps -2 vs unmarked target", unmarkedAttack.modifiers.find((m) => /^Volley/.test(m.name))?.value, -2);
}

// =========================================================================
section("6. origin:condition:* & origin:action:trait:* (Soldier Armor Storm)");
// =========================================================================
{
  const armorStormFeature = {
    name: "Armor Storm",
    data: {
      modifiers: [{
        data: {
          active: true,
          valueType: "string",
          type: "resistance",
          field: "Custom",
          value: "{max(1,floor(@actor.level / 2))}",
          definition: '["origin:condition:suppressed","origin:action:trait:attack"]',
        },
      }],
    },
  };
  const soldier = makeCharacter({
    data: {
      level: 6,
      curhp: 100,
      hitpoints: 100,
      classes: [{ name: "Soldier", data: { features: [armorStormFeature] } }],
    },
  });
  const attackerNpc = { _id: "npc-1", recordType: "npcs", name: "Space Pirate", data: { traits: ["Humanoid"] } };
  const suppressedTok = { _id: "tok-pirate", recordId: "npc-1", effects: [{ name: "Suppressed" }], data: attackerNpc.data };
  const normalTok = { _id: "tok-pirate-2", recordId: "npc-1", effects: [], data: attackerNpc.data };
  const sword = { _id: "w-1", name: "Doshko", recordType: "items", data: { type: "weapon", itemCategory: "martial", range: 0, traits: ["Analog"] } };
  const fireball = { _id: "sp-1", name: "Fireball", recordType: "spells", data: { traits: ["Concentrate", "Fire", "Manipulate"], area: { type: "burst", value: 20 } } };
  const spellAttack = { _id: "sp-2", name: "Telekinetic Projectile", recordType: "spells", data: { traits: ["Attack", "Concentrate", "Manipulate"] } };

  const suppressedStrikeSrc = ctx.getDamageSource(attackerNpc, sword, "", { originToken: suppressedTok, isAttack: true });
  const atoms = ctx.getDamageSourceAtoms({ types: [{ type: "slashing", value: 10 }], metadata: { damageSource: suppressedStrikeSrc } });
  assert("getDamageSourceAtoms includes origin:condition:suppressed", atoms.has("origin:condition:suppressed"), true);
  assert("getDamageSourceAtoms includes origin:action:trait:attack", atoms.has("origin:action:trait:attack"), true);

  const makeDmgRoll = (src, damageType = "slashing", isSpell = false) => ({
    types: [{ die: 8, value: 10, type: damageType }],
    dice: [{ type: 8, value: 10 }],
    total: 10,
    metadata: { traits: src.traits || [], damageCategories: [], damageType, isSpell, damageSource: src },
  });

  // L6 Soldier resists floor(6/2) = 3 damage from Suppressed attacker's Strike
  assert("Armor Storm resists 3 of 10 from Suppressed attacker Strike (takes 7)", applyDealt(soldier, makeDmgRoll(suppressedStrikeSrc)), 7);

  // Unsuppressed attacker's Strike is NOT resisted
  const normalStrikeSrc = ctx.getDamageSource(attackerNpc, sword, "", { originToken: normalTok, isAttack: true });
  assert("Armor Storm does not resist unsuppressed Strike (takes 10)", applyDealt(soldier, makeDmgRoll(normalStrikeSrc)), 10);

  // Suppressed attacker's non-attack save spell (Fireball) is NOT resisted
  const suppressedFireballSrc = ctx.getDamageSource(attackerNpc, fireball, "arcane", { originToken: suppressedTok });
  assert("Armor Storm does not resist Suppressed non-attack Fireball (takes 10)", applyDealt(soldier, makeDmgRoll(suppressedFireballSrc, "fire", true)), 10);

  // Suppressed attacker's attack-trait spell IS resisted
  const suppressedSpellAtkSrc = ctx.getDamageSource(attackerNpc, spellAttack, "occult", { originToken: suppressedTok });
  assert("Armor Storm resists Suppressed spell with attack trait (takes 7)", applyDealt(soldier, makeDmgRoll(suppressedSpellAtkSrc, "bludgeoning", true)), 7);

  // Verify attack.js preserves damageSource + tokenId + tokenName on damage button metadata
  const attackCode = fs.readFileSync(`${__dirname}/../rollhandlers/attack.js`, "utf8");
  state.messages = [];
  ctx.data = {
    roll: {
      dice: [{ type: 20, value: 15 }],
      total: 25,
      metadata: {
        dc: 18,
        attack: "Doshko",
        traits: ["Analog"],
        damage: "1d12 slashing",
        damageType: "slashing",
        tokenId: "tok-pirate",
        tokenName: "Space Pirate",
        damageSource: suppressedStrikeSrc,
      },
    },
  };
  new vm.Script(`(function () {\n${attackCode}\n})();`, { filename: "attack.js" }).runInContext(ctx);
  const atkCard = state.messages.join("\n");
  assert("attack.js forwards originConditions and tokenId in damage button metadata", [
    atkCard.includes('"originConditions":["suppressed"]'),
    atkCard.includes('"originActionTraits":["attack"]'),
    atkCard.includes('"tokenId":"tok-pirate"'),
  ], [true, true, true]);
}

// =========================================================================
section("7. hasCriticalSpecializationEffect target token context (Envoy Weapon Expertise)");
// =========================================================================
{
  const weaponExpertise = {
    name: "Weapon Expertise",
    data: {
      modifiers: [{
        data: {
          active: true,
          type: "criticalSpecialization",
          field: "",
          value: "true",
          predicate: '["target:effect:get-em","target:mark:get-em","class:envoy",{"gte":["item:proficiency:rank",2]}]',
        },
      }],
    },
  };
  const pistol = {
    _id: "pis-1",
    name: "Semi-Auto Pistol",
    recordType: "items",
    data: {
      type: "weapon",
      carried: "equipped",
      itemCategory: "simple",
      group: "Projectile",
      range: 60,
      reload: "1",
      ammo: 10,
      loadedAmmo: true,
      traits: ["Analog"],
      damage: { dice: 1, die: "d6", damageType: "piercing" },
    },
  };
  const envoy = makeCharacter({
    _id: "pc-envoy",
    data: {
      level: 5,
      attackProficiencies: { simple: 2, martial: 1, unarmed: 2 },
      classes: [{ name: "Envoy", data: { features: [weaponExpertise] } }],
      inventory: [pistol],
    },
  });
  const getEmTarget = {
    _id: "foe-getem",
    recordType: "npcs",
    name: "Drone",
    data: { ac: 20, level: 5 },
    effects: [{ _id: "eff-getem", name: "Get 'Em!", rules: [{ type: "tokenMark", value: "get-em" }] }],
    effectValues: { "eff-getem": { tokenId: "tok-attacker" } },
  };
  const plainTarget = {
    _id: "foe-plain",
    recordType: "npcs",
    name: "Other Drone",
    data: { ac: 20, level: 5 },
    effects: [],
    effectValues: {},
  };

  const savedGetToken = ctx.api.getToken;
  ctx.api.getToken = () => makeToken(envoy, "tok-attacker");
  try {
    assert(
      "Envoy Weapon Expertise returns true vs Get 'Em! target",
      ctx.hasCriticalSpecializationEffect(envoy, pistol, false, { token: getEmTarget, distance: 20 }),
      true,
    );
    assert(
      "Envoy Weapon Expertise returns true with raw target token",
      ctx.hasCriticalSpecializationEffect(envoy, pistol, false, getEmTarget),
      true,
    );
    assert(
      "Envoy Weapon Expertise returns false vs unmarked target",
      ctx.hasCriticalSpecializationEffect(envoy, pistol, false, { token: plainTarget, distance: 20 }),
      false,
    );
  } finally {
    ctx.api.getToken = savedGetToken;
  }

  // End-to-end performAttackRoll sets metadata.hasCriticalSpecialization based on real target
  const atkMarked = runAttack(envoy, pistol, { targets: [{ token: getEmTarget, distance: 20 }], distance: 20 });
  const atkPlain = runAttack(envoy, pistol, { targets: [{ token: plainTarget, distance: 20 }], distance: 20 });
  assert("performAttackRoll sets hasCriticalSpecialization=true on Get 'Em! target", atkMarked.metadata.hasCriticalSpecialization, true);
  assert("performAttackRoll sets hasCriticalSpecialization=false on unmarked target", atkPlain.metadata.hasCriticalSpecialization, false);

  // Backwards compatibility: Rogue PF2e crit spec with omitted 4th target argument + targetIsOffGuard=true
  const rogue = makeCharacter({
    data: {
      classes: [{
        name: "Rogue",
        data: {
          features: [{
            name: "Weapon Tricks",
            data: {
              modifiers: [{
                data: { active: true, type: "criticalSpecialization", field: "", predicate: '["target:condition:off-guard"]' },
              }],
            },
          }],
        },
      }],
    },
  });
  assert("PF2e 3-arg call with targetIsOffGuard=true still matches off-guard", ctx.hasCriticalSpecializationEffect(rogue, pistol, true), true);
  assert("PF2e 3-arg call with targetIsOffGuard=false returns false", ctx.hasCriticalSpecializationEffect(rogue, pistol, false), false);
}

// =========================================================================
section("8. Elindrian language (PF2e.js) & Area Fire roll notes (area-fire.js)");
// =========================================================================
{
  const sfLangs = ctx.getStarfinderLanguageOptions();
  assert("Pact Common stays first in Starfinder languages", sfLangs[0].value, "Pact Common");
  const elindrian = sfLangs.find((l) => l.value === "Elindrian");
  assert("Elindrian present in getStarfinderLanguageOptions", elindrian, { value: "Elindrian", label: "Elindrian (Uncommon)" });
  const dwIdx = sfLangs.findIndex((l) => l.value === "Dwarven");
  const elIdx = sfLangs.findIndex((l) => l.value === "Elindrian");
  const evIdx = sfLangs.findIndex((l) => l.value === "Elven");
  assert("Elindrian sorted alphabetically between Dwarven and Elven", dwIdx < elIdx && elIdx < evIdx, true);
  assert("no duplicate Starfinder languages", new Set(sfLangs.map((l) => l.value)).size, sfLangs.length);
  assert("PF2e language list does not include Elindrian", ctx.getLanguageOptions().some((l) => l.value === "Elindrian"), false);

  // Area Fire & Auto-Fire roll notes for Soldier Suppressing Fire & Bombard
  const suppressingFire = {
    name: "Suppressing Fire",
    data: {
      modifiers: [
        { data: { active: true, type: "rollNote", field: "area-fire-damage", value: "Enemies who fail their save become Suppressed." } },
        { data: { active: true, type: "rollNote", field: "auto-fire-damage", value: "Enemies who fail their save become Suppressed." } },
      ],
    },
  };
  const bombard = {
    name: "Bombard",
    data: {
      modifiers: [
        { data: { active: true, type: "rollNote", field: "area-fire-damage", value: "Exclude allies equal to half your Con modifier." } },
        { data: { active: true, type: "rollNote", field: "auto-fire-damage", value: "Exclude allies equal to half your Con modifier." } },
      ],
    },
  };
  const cannon = {
    _id: "can-1",
    name: "Stellar Cannon",
    recordType: "items",
    data: { type: "weapon", range: 60, ammo: 8, traits: ["Analog", "Area Burst 10", "Automatic", "Expend 2"] },
  };
  const soldierWithNotes = makeCharacter({
    data: {
      classes: [{ name: "Soldier", data: { features: [suppressingFire, bombard] } }],
      inventory: [cannon],
    },
  });
  const areaCard = ctx.getAreaFireMessage(
    soldierWithNotes,
    cannon,
    "data.inventory.0",
    ctx.getWeaponAreaFire(cannon, "area-fire"),
    22,
    "Expend 2.",
  );
  assertIncludes("Area Fire card includes Suppressing Fire note", areaCard, "**Suppressing Fire:** Enemies who fail their save become Suppressed.");
  assertIncludes("Area Fire card includes Bombard note", areaCard, "**Bombard:** Exclude allies equal to half your Con modifier.");

  const autoCard = ctx.getAreaFireMessage(
    soldierWithNotes,
    cannon,
    "data.inventory.0",
    ctx.getWeaponAreaFire(cannon, "auto-fire"),
    22,
    "Expend 2.",
  );
  assertIncludes("Auto-Fire card includes Suppressing Fire note", autoCard, "**Suppressing Fire:** Enemies who fail their save become Suppressed.");
  assertIncludes("Auto-Fire card includes Bombard note", autoCard, "**Bombard:** Exclude allies equal to half your Con modifier.");

  // Plain character without Area Fire roll notes gets clean card with no extra note lines
  const plainChar = makeCharacter({ data: { inventory: [cannon] } });
  const plainCard = ctx.getAreaFireMessage(plainChar, cannon, "data.inventory.0", ctx.getWeaponAreaFire(cannon, "area-fire"), 22, "Expend 2.");
  assert("plain character Area Fire card omits Suppressing Fire", plainCard.includes("Suppressing Fire"), false);
}

section("a shield's built-in spikes, boss or klar");
{
  const strike = (description, traits = []) => {
    const { damage, runes } = ctx.getShieldWeapon({ _id: "s", data: { type: "shield", traits, description } }).data;
    return `${damage.dice}${damage.die} ${damage.damageType} +${runes.potency} ${runes.striking}`;
  };
  assert("a boss with runes", strike("<p>The lion's head functions as +1 striking shield boss that can't be removed.</p>"), "1d6 bludgeoning +1 1");
  assert("a klar keeps its own damage", strike("is a +2 greater striking wounding klar", ["Integrated 1d6 S Versatile P"]), "1d6 slashing +2 2");
  assert("any other shield", strike("A steel shield."), "1d4 bludgeoning +0 0");
}

process.exitCode = summary() > 0 ? 1 : 0;
