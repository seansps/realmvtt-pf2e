// Area Fire and Auto-Fire (Starfinder Player Core), global script AreaFire.
//
// Trait-driven, like Foundry's, so Starfinder weapons work in either game:
//   - Area Fire (2 actions): a weapon with the area trait (Area Burst 10,
//     Area Cone, Area Line) can only fire this way; a grenade throws as
//     Area Fire for 1 action, as a 5-foot burst unless its text names one.
//     Expend: the weapon's Expend value.
//   - Auto-Fire (2 actions): a weapon with the automatic trait can also fire
//     in a cone half its range increment long (a multiple of 5, at least 5).
//     Expend: 2 per creature in the area.
// No attack roll: each creature in the area attempts a basic Reflex save
// against the attacker's class DC plus the weapon's tracking (its grade's or
// its Tracking trait's). The card has the save button and a damage button;
// the damage card's Apply by Saves (basic-saves.js) then deals each creature
// none, half, full or double damage by its save. It is area damage. A
// critical failure takes the weapon's critical effects; the card says so,
// and the GM applies critical specialization.
// NPC stat blocks: an attack with data.areaFire ({ action: "area-fire" or
// "auto-fire", type: "burst"|"cone"|"line", value: feet, dc }) has one Area
// Fire button with that DC instead of its Strikes (Foundry's NPC area attack;
// without a dc it is 10 + the attack's bonus).
// Not covered: placing the area on the map, and spending Auto-Fire's ammo
// (it depends on how many creatures are in the area; per Paizo, with more
// creatures than half the ammo spent, only that many need to save).

function getAreaFireTraits(weapon) {
  return getTraitNameList(weapon?.data?.traits || []).map((t) => String(t).trim().toLowerCase());
}

function isGrenadeWeapon(weapon) {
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
  // The Expend trait, or the weapon's Expend field
  const expend = getAreaFireTraitValue(traits, "expend") || parseInt(weapon.data?.expend, 10) || 1;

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

// Spend the Area Fire's Expend from the weapon's loaded shots, when it tracks
// them. Returns the values to write and a note for the card.
function getAreaFireAmmoValues(weapon, weaponDataPath, area) {
  if (area.action !== "area-fire" || !weaponDataPath) return { values: {}, note: "" };
  const loaded = parseInt(weapon?.data?.loadedCount, 10);
  if (!Number.isFinite(loaded)) return { values: {}, note: `Expend ${area.expend}.` };
  if (loaded < area.expend) return { values: null, note: `${weapon.name} needs ${area.expend} loaded to Area Fire (${loaded} loaded).` };
  const left = loaded - area.expend;
  return {
    values: {
      [`${weaponDataPath}.data.loadedCount`]: left,
      [`${weaponDataPath}.data.loadedAmmo`]: left > 0,
    },
    note: `Expend ${area.expend} (${left} left).`,
  };
}

// The chat card: area, save button, damage button
function getAreaFireMessage(record, weapon, weaponDataPath, area, dc, ammoNote) {
  const fence = "```";
  // Chat cards draw action icons from :one-action: / :two-actions: (common.js)
  const glyph = area.actions === 1 ? ":one-action:" : ":two-actions:";
  const shape = `${area.size}-foot ${area.shape}`;
  const expend =
    area.action === "auto-fire" ? "Expend 2 per creature in the area." : ammoNote || `Expend ${area.expend}.`;
  const save = getSaveMacro("reflex", dc, false, true, ["attack"], true);
  const damage = `${fence}Roll_Damage\nperformAreaFireDamage('${record._id}', '${record.recordType}', '${weaponDataPath}');\n${fence}`;
  return [
    `**${area.label}** ${glyph} **${weapon.name}**`,
    `Each creature in a ${shape} attempts a basic Reflex save, DC ${dc}. No attack roll. This is area damage; a critical failure takes the weapon's critical effects.`,
    expend,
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
  const ammo = getAreaFireAmmoValues(weapon, weaponDataPath, area);
  if (ammo.values === null) {
    api.showNotification(ammo.note, "yellow", area.label);
    return;
  }
  const send = () => api.sendMessage(getAreaFireMessage(record, weapon, weaponDataPath, area, dc, ammo.note));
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
