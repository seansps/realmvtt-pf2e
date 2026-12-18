// Area Fire and Auto-Fire (Starfinder Player Core), global script AreaFire.
//
// Trait-driven, as in the reference data, so Starfinder weapons work in either game:
//   - Area Fire (2 actions): a weapon with the area trait (Area Burst 10,
//     Area Cone, Area Line) can only fire this way; a grenade throws as
//     Area Fire for 1 action, as a 5-foot burst unless its text names one.
//     Expend: the weapon's Expend value.
//   - Auto-Fire (2 actions): a weapon with the automatic trait can also fire
//     in a cone half its range increment long (a multiple of 5, at least 5).
//     Expend: 2 per creature in the area.
// No attack roll, so the multiple attack penalty doesn't change the DC, but it
// has the attack trait: it is logged as an attack (attack-log.js), and a
// Strike after it takes the penalty. Each creature in the area attempts a
// basic Reflex save against the attacker's class DC plus the weapon's
// tracking (its grade's or its Tracking trait's).
// Ammunition: the same as a Strike's (getAmmoSpendValues). Area Fire spends
// its Expend; Auto-Fire 2 per targeted creature, and with less ammo than
// that, only half the ammo spent's worth of creatures save (Paizo's
// clarification on the automatic trait). A grenade spends itself. The card has the save button and a damage button;
// the damage card's Apply by Saves (basic-saves.js) then deals each creature
// none, half, full or double damage by its save. It is area damage. A
// critical failure takes the weapon's critical effects; the card says so,
// and the GM applies critical specialization.
// NPC stat blocks: an attack with data.areaFire ({ action: "area-fire" or
// "auto-fire", type: "burst"|"cone"|"line", value: feet, dc }) has one Area
// Fire button with that DC instead of its Strikes (the reference data's NPC area attack;
// without a dc it is 10 + the attack's bonus).
// Not covered: placing the area on the map. Auto-Fire spends ammo for the
// creatures targeted when it is used, or asks how many are in the cone when
// none are.

function getAreaFireTraits(weapon) {
  return getTraitNameList(weapon?.data?.traits || []).map((t) => String(t).trim().toLowerCase());
}

function isGrenadeWeapon(weapon) {
  // A grenade launcher (grenade group) fires grenades but isn't one
  if (getBaseItemSlug(weapon) === "grenade-launcher" || /\bgrenade launcher\b/i.test(`${weapon?.name || ""}`)) return false;
  if (`${weapon?.data?.group || ""}`.trim().toLowerCase() === "grenade") return true;
  const traits = getAreaFireTraits(weapon);
  return traits.includes("grenade") || getBaseItemSlug(weapon) === "grenade";
}

// A trait's number (Expend 2 -> 2, Area Burst 10 -> 10), 0 without one
function getAreaFireTraitValue(traits, name) {
  for (const trait of traits) {
    const match = trait.match(new RegExp(`^${name}[\\s-]*(\\d+)`));
    if (match) return parseInt(match[1], 10);
  }
  return 0;
}

// An NPC attack's stat-block area attack, or null
function getNpcAreaFire(attack) {
  const area = attack?.data?.areaFire;
  if (!area || !["area-fire", "auto-fire"].includes(area.action)) return null;
  const isAuto = area.action === "auto-fire";
  return {
    action: area.action,
    label: isAuto ? "Auto-Fire" : "Area Fire",
    actions: getAreaFireTraits(attack).includes("consumable") ? 1 : 2,
    shape: area.type || (isAuto ? "cone" : "burst"),
    size: parseInt(area.value, 10) || 5,
    ...(isAuto ? { expendPerTarget: 2 } : { expend: getAreaFireTraitValue(getAreaFireTraits(attack), "expend") || 1 }),
    dc: parseInt(area.dc, 10) || 10 + (parseInt(attack.data?.bonus, 10) || 0),
  };
}

// The NPC attack row's button text ("Area Fire DC 22"), "" for a Strike
function getNpcAreaFireLabel(attack) {
  const area = getNpcAreaFire(attack);
  return area ? `${area.label} DC ${area.dc}` : "";
}

// A weapon that can only Area Fire: the area trait (not a grenade, which
// can also be thrown as a Strike)
function isAreaOnlyWeapon(weapon) {
  return weapon?.data?.type === "weapon" && !isGrenadeWeapon(weapon) &&
    getAreaFireTraits(weapon).some((t) => /^area\b/.test(t));
}

// { action, label, actions, shape, size, expend } for a weapon that can Area
// Fire or Auto-Fire, else null. `prefer` picks Auto-Fire or Area Fire when a
// weapon has both kinds.
function getWeaponAreaFire(weapon, prefer = "") {
  const npcArea = getNpcAreaFire(weapon);
  if (npcArea) return npcArea;
  if (!weapon || weapon.data?.type !== "weapon") return null;
  const traits = getAreaFireTraits(weapon);
  const range = parseInt(weapon.data?.range || 0, 10) || 0;
  // The weapon's Expend (its field or its Expend trait, common.js)
  const expend = (typeof getWeaponExpend === "function" ? getWeaponExpend(weapon) : 0) || 1;

  const areaFire = (() => {
    if (isGrenadeWeapon(weapon)) {
      const text = String(weapon.data?.description || "");
      const burst = text.match(/(\d+)[- ]foot burst/i) || text.match(/burst\s*(\d+)/i);
      return { action: "area-fire", label: "Area Fire", actions: 1, shape: "burst", size: burst ? parseInt(burst[1], 10) : 5, expend };
    }
    const area = traits.find((t) => /^area\b/.test(t));
    if (!area) return null;
    const shape = /cone/.test(area) ? "cone" : /line/.test(area) ? "line" : "burst";
    const size = getAreaFireTraitValue([area.replace(/^area[\s-]*(burst|cone|line)?/, "x")], "x") ||
      (shape === "burst" ? 5 : range || 5);
    return { action: "area-fire", label: "Area Fire", actions: 2, shape, size, expend };
  })();

  const autoFire = traits.includes("automatic")
    ? {
        action: "auto-fire",
        label: "Auto-Fire",
        actions: 2,
        shape: "cone",
        size: Math.max(5, Math.floor(range / 2) - (Math.floor(range / 2) % 5)),
        expendPerTarget: 2,
      }
    : null;

  if (prefer === "auto-fire") return autoFire || areaFire;
  if (prefer === "area-fire") return areaFire || autoFire;
  return areaFire || autoFire;
}

// The weapon's tracking: its grade's, or its Tracking trait's value
function getAreaFireTracking(weapon) {
  const grade = getItemGradeData(weapon);
  return Math.max(grade?.tracking || 0, getTrackingTraitValue(weapon));
}

// The save DC: class DC plus tracking (an item bonus)
function getAreaFireDC(record, weapon) {
  const classDC = parseInt(record?.data?.classDC || 0, 10) || 10;
  return classDC + getAreaFireTracking(weapon);
}

// The ammunition the attack spends, as a Strike spends it: { values, note },
// or { values: null, note } when it can't fire. NPC stat-block attacks track
// no ammunition.
function getAreaFireAmmoValues(record, weapon, weaponDataPath, area, targetCount = 0) {
  // A stat-block attack (its own DC) tracks no ammunition; a weapon carried
  // by a character or an NPC spends it as a Strike does
  if (area.dc || !weaponDataPath) return { values: {}, note: "" };
  const requiresReload = (parseInt(weapon.data?.reload, 10) || 0) > 0;
  if (requiresReload && typeof getLoadedCount === "function" && getLoadedCount(weapon) <= 0) {
    return { values: null, note: "You need to reload first!" };
  }
  const isGrenade = isGrenadeWeapon(weapon);
  const magCap =
    typeof getWeaponMagazineCapacity === "function" ? getWeaponMagazineCapacity(weapon) : 0;
  const loadedMag = magCap > 0 ? Math.max(0, parseInt(weapon.data?.loadedCount, 10) || 0) : 0;
  const rawAmmo = weapon.data?.ammo;
  const fallbackAmmo =
    isGrenade && (rawAmmo === undefined || rawAmmo === null || rawAmmo === "")
      ? parseInt(weapon.data?.count || 0, 10) || 0
      : parseInt(rawAmmo || 0, 10) || 0;
  const ammo = loadedMag > 0 ? loadedMag : fallbackAmmo;
  let expend = area.expend || 1;
  let note = `Expend ${expend}.`;
  if (area.action === "auto-fire") {
    if (targetCount <= 0) {
      return { values: {}, note: "Expend 2 per creature in the area: target them before Auto-Fire to spend the ammo." };
    }
    expend = targetCount * 2;
    note = `Expend ${expend} (2 per creature, ${targetCount} targeted).`;
    if (ammo > 0 && ammo < expend) {
      const savers = Math.floor(ammo / 2);
      expend = Math.max(1, savers * 2);
      note = `Only ${savers || 1} of the ${targetCount} creatures attempt the save: ${ammo} ammo left, 2 each.`;
    }
  }
  const spend = getAmmoSpendValues(record, weapon, weaponDataPath, {
    expend,
    requiresReload,
    isBomb: isGrenade || `${weapon.data?.group || ""}`.toLowerCase() === "bomb",
    isThrown: isGrenade,
  });
  if (!spend) return { values: null, note: "You are out of ammo!" };
  return { values: spend.values, note };
}

// Roll notes from features/effects matching Area Fire or Auto-Fire
// (e.g. Soldier Suppressing Fire, Bombard)
function getAreaFireRollNotes(record, weapon, area, targets = []) {
  if (!record || typeof getRollNotes !== "function") return [];
  const fields =
    area?.action === "auto-fire"
      ? ["auto-fire-damage", "auto-fire", "ranged", "attack-roll"]
      : ["area-fire-damage", "area-fire", "ranged", "attack-roll"];
  const context = { weapon, item: weapon, ...(targets.length ? { targets } : {}) };
  const seen = new Set();
  return getRollNotes(record, fields, weapon?._id, context).filter((note) => {
    const key = `${note.name}|${note.text}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

// The weapon's animation at each targeted creature, 3 times over (a volley):
// its own animation if it has one, else the detected one (getAnimationFor)
function getAreaFireAnimation(weapon) {
  const own = weapon?.data?.animation;
  if (own?.animationName) return { ...own, count: 3 };
  const types = [
    weapon?.data?.damage?.damageType,
    ...(Array.isArray(weapon?.data?.damageRolls) ? weapon.data.damageRolls.map((roll) => roll?.data?.type) : []),
  ].filter(Boolean);
  const detected =
    typeof getAnimationFor === "function"
      ? getAnimationFor({
          abilityName: weapon?.name || "",
          damage: types.join(" ") || "untyped",
          isRanged: true,
          group: weapon?.data?.group || "",
        })
      : null;
  return detected?.animationName ? { ...detected, count: 3 } : null;
}

function playAreaFireAnimation(token, weapon, targets = []) {
  const animation = getAreaFireAnimation(weapon);
  if (!animation || !token?._id || typeof api.playAnimation !== "function") return;
  targets
    .map((target) => target?.token || target)
    .filter((target) => target?._id)
    .forEach((target) => api.playAnimation(animation, token._id, target._id));
}

// The chat card: area, save button, damage button
function getAreaFireMessage(record, weapon, weaponDataPath, area, dc, ammoNote, notes = null) {
  const fence = "```";
  // Chat cards draw action icons from :one-action: / :two-actions: (common.js)
  const glyph = area.actions === 1 ? ":one-action:" : ":two-actions:";
  const shape = `${area.size}-foot ${area.shape}`;
  const expend =
    ammoNote || (area.action === "auto-fire" ? "Expend 2 per creature in the area." : `Expend ${area.expend}.`);
  const save = getSaveMacro("reflex", dc, false, true, ["attack"], true);
  const damage = `${fence}Roll_Damage\nperformAreaFireDamage('${record._id}', '${record.recordType}', '${weaponDataPath}');\n${fence}`;
  const resolvedNotes = Array.isArray(notes) ? notes : getAreaFireRollNotes(record, weapon, area);
  const noteLines = resolvedNotes.map((n) => `**${n.name}:** ${n.text}`);
  return [
    `**${area.label}** ${glyph} **${weapon.name}**`,
    `Each creature in a ${shape} attempts a basic Reflex save, DC ${dc}. No attack roll. This is area damage; a critical failure takes the weapon's critical effects.`,
    expend,
    ...noteLines,
    save,
    damage,
  ].join("\n");
}

// The weapon row's Area Fire / Auto-Fire button
function performAreaFire(record, weapon, weaponDataPath, prefer = "") {
  const area = getWeaponAreaFire(weapon, prefer);
  if (!area) {
    api.showNotification(`${weapon?.name || "This weapon"} can't Area Fire or Auto-Fire.`, "yellow", "Area Fire");
    return;
  }
  const dc = area.dc || getAreaFireDC(record, weapon);
  const targets = (typeof api.getTargets === "function" && api.getTargets()) || [];
  // Auto-Fire spends 2 per creature in the cone: always ask how many there
  // are, as targets can be stale (any carried weapon; stat-block attacks
  // track no ammunition)
  if (area.action === "auto-fire" && !area.dc) {
    const targeted = targets.length ? ` You have ${targets.length} targeted.` : "";
    api.showPrompt(
      "Auto-Fire",
      `How many creatures are in the ${area.size}-foot cone? Auto-Fire expends 2 per creature.${targeted}`,
      "Select...",
      getAutoFireCountOptions(),
      null,
      (choice) => {
        const count = parseInt(Array.isArray(choice) ? choice[0] : choice, 10);
        if (count > 0) fireArea(record, weapon, weaponDataPath, area, dc, targets, count);
      },
      "Fire",
      "Cancel",
    );
    return;
  }
  fireArea(record, weapon, weaponDataPath, area, dc, targets, targets.length);
}

// The creature counts the Auto-Fire prompt offers
function getAutoFireCountOptions(max = 20) {
  return Array.from({ length: max }, (_, i) => ({ label: `${i + 1}`, value: `${i + 1}` }));
}

// Spend the ammunition and post the card. targetCount: the creatures in the
// area (the targets, or the number given for Auto-Fire)
function fireArea(record, weapon, weaponDataPath, area, dc, targets, targetCount) {
  const ammo = getAreaFireAmmoValues(record, weapon, weaponDataPath, area, targetCount);
  if (ammo.values === null) {
    api.showNotification(ammo.note, "red", "Out of Ammo");
    return;
  }
  // It has the attack trait: log it, so a later Strike takes the penalty
  const token = record.recordId ? record : api.getToken();
  const turnAttack =
    typeof getTurnAttackMetadata === "function"
      ? getTurnAttackMetadata(token, record, {
          kind: area.action,
          name: area.label,
          weaponId: weapon._id || null,
          baseItem: typeof getBaseItemSlug === "function" ? getBaseItemSlug(weapon) : null,
        })
      : null;
  const notes = getAreaFireRollNotes(record, weapon, area, targets);
  const send = () => {
    api.sendMessage(getAreaFireMessage(record, weapon, weaponDataPath, area, dc, ammo.note, notes));
    if (turnAttack) logTurnAttack(turnAttack);
    playAreaFireAnimation(token, weapon, targets);
  };
  if (Object.keys(ammo.values).length > 0) api.setValues(ammo.values, send);
  else send();
}

// The card's damage button: the weapon's damage with Apply by Saves
function performAreaFireDamage(recordId, recordType, weaponDataPath) {
  api.getRecord(recordType, recordId, (updatedRecord) => {
    const weapon = api.getValueOnRecord(updatedRecord, weaponDataPath);
    if (!weapon) return;
    performDamageRoll(updatedRecord, weapon, weaponDataPath, false, { basicSave: "reflex", area: true });
  });
}
