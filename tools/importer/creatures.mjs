#!/usr/bin/env node
// Brings every creature in data/ in line with the converted reference data
// (out/converted) where the older conversion dropped something: ranged
// Strikes and their range, persistent damage, spell ranks, rituals, Lore
// skills, gear, immunities, abilities and their modifiers. Then gives each
// aura an effect of its own size and lists each creature's switches.
// Text and numbers a reviewer settled (audited/) are left alone.
//   node tools/importer/creatures.mjs [--dry-run]    (writes out/creatures.json)

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadData } from "./build-module.mjs";
import { loadConverted, nameKey } from "./compare-reference.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const id = (...parts) => crypto.createHash("sha1").update(["pf2e", "creatures", ...parts].join("|")).digest("hex").slice(0, 24);
const clone = (value) => JSON.parse(JSON.stringify(value));
const plain = (html) => String(html || "").replace(/<[^>]+>/g, "");
const slugOf = (name) => String(name || "").replace(/['’]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const report = {};
const note = (what, who) => (report[what] ??= []).push(who);

const data = loadData();
const effects = new Map(data.filter((e) => e.type === "effects").map((e) => [e.record._id, e]));
const converted = loadConverted();
// Rows taken from the reference link our records, not theirs
const HEX = /(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])/g;
const theirId = new Map(converted.map((e) => [e.record._id, e]));
const oursBy = new Map();
for (const e of data) for (const key of [`${e.type}|${nameKey(e.record.name)}`]) oursBy.set(key, [...(oursBy.get(key) || []), e]);
const ourId = (hex) => {
  const from = theirId.get(hex);
  const list = from && oursBy.get(`${from.type}|${nameKey(from.record.name)}`);
  return list && (list.find((e) => e.book.title === from.record.category) || list.find((e) => e.book.group !== "Legacy") || list[0]).record._id;
};
function adopt(value) {
  if (typeof value === "string") {
    const html = value.replace(/<record-link\b[^>]*>([\s\S]*?)<\/record-link>/g, (all, label) => ((all.match(HEX) || []).some((h) => theirId.has(h) && !ourId(h)) ? label : all));
    return html.replace(HEX, (h) => (theirId.has(h) && ourId(h)) || h);
  }
  if (Array.isArray(value)) return value.map(adopt).filter((v) => !(typeof v === "string" && /^\{"_id"/.test(v) && theirId.has(JSON.parse(v)._id)));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === "_id" ? v : adopt(v)]));
  return value;
}
const theirs = new Map();
for (const { type, record } of converted) if (type === "npcs") theirs.set(`${record.category}|${nameKey(record.name)}`, record);
const reprints = new Map([...theirs.values()].map((record) => [`${nameKey(record.name)}|${record.data.level}`, record]));

// What reviewers changed, by creature: their paths ("data.actions[Coil]...")
const reviewed = new Map();
for (const book of fs.readdirSync(path.join(here, "audited"))) {
  const dir = path.join(here, "audited", book);
  if (!fs.statSync(dir).isDirectory()) continue;
  for (const file of fs.readdirSync(dir)) {
    for (const fix of JSON.parse(fs.readFileSync(path.join(dir, file), "utf8"))) {
      if (!fix.id) continue;
      const paths = (fix.ops || []).map((op) => op.set ?? op.push ?? op.drop ?? op.remove ?? op.unset ?? op.mend ?? op.unlink ?? op.button ?? Object.values(op).find((v) => typeof v === "string") ?? "");
      reviewed.set(fix.id, [...(reviewed.get(fix.id) || []), ...paths]);
    }
  }
}
const touched = (record, start) => (reviewed.get(record._id) || []).some((p) => String(p).startsWith(start));

const LISTS = ["cantrips", ...Array.from({ length: 10 }, (_, i) => `spells${i + 1}`)];
const spellKey = (name) => nameKey(name.replace(/\s*\((?:constant|at[ -]will|x\d+|\d+ ?\/ ?day|\d+)[^)]*\)/gi, ""));
const damageText = (rolls) => (rolls || []).map((r) => `${r.data.formula} ${r.data.type}`.replace(/\s+/g, "")).sort().join("+");
// Conditions a roll works out for itself, so they need no switch
const KNOWN = /^(?:target|item|origin|action|check|damage|self:(?:condition|effect|shield|armor|level|hp|trait)|hp-|trigger)/;
const UNSET = /change-shape:|change-formation|dragon-head:/;

const STRIKE_ICONS = JSON.parse(fs.readFileSync(path.join(here, "strike-icons.json"), "utf8"));
const weapons = data
  .filter((e) => e.type === "items" && e.record.data.type === "weapon" && /^[A-Za-z' -]{4,}$/.test(e.record.name) && !/default-icons/.test(e.record.portrait) && !/^(?:claw|fist|horn|spikes?|boomerang wing)$/i.test(e.record.name))
  .map((e) => [e.record.name.toLowerCase(), e.record.portrait])
  .sort((x, y) => y[0].length - x[0].length);

for (const { book, type, record } of data) {
  if (type !== "npcs") continue;
  const d = record.data;
  const who = `${record.name} (${book.slug})`;
  const own = theirs.get(`${book.title}|${nameKey(record.name)}`);
  // A Bestiary 3 creature the reference has in its newer book: what doesn't
  // depend on the printing
  const from = own || reprints.get(`${nameKey(record.name)}|${d.level}`);
  const reprint = !own;
  const other = from?.data;

  if (other) {
    // ---- Strikes
    const pool = [...(other.attacks || [])];
    for (const attack of d.attacks || []) {
      const same = pool.filter((a) => nameKey(a.name) === nameKey(attack.name));
      const match = same.find((a) => a.data.bonus === attack.data.bonus) || same[0];
      if (!match || touched(record, `data.attacks[${attack.name}]`)) continue;
      pool.splice(pool.indexOf(match), 1);
      const mine = attack.data;
      if (match.data.weaponType !== mine.weaponType) {
        mine.weaponType = match.data.weaponType;
        note("Strikes that are ranged", `${who}: ${attack.name}`);
      }
      const range = (match.data.traits || []).filter((t) => /^(?:range|thrown)\b/i.test(t) && !(mine.traits || []).some((x) => nameKey(x) === nameKey(t)) && !(/^range/i.test(t) && (mine.traits || []).some((x) => /^range/i.test(x))));
      if (range.length) {
        mine.traits = [...(mine.traits || []), ...range];
        if (mine.traitsList) mine.traitsList = [...mine.traitsList, ...range.map((name) => ({ _id: id("trait", record._id, attack.name, name), name, identified: true, data: {} }))];
        note("ranges put back", `${who}: ${attack.name} ${range.join(", ")}`);
      }
      // The same dice, with what's persistent or splash; or the 1d6 that
      // stood for "no damage"
      const placeholder = mine.damage === "1d6 bludgeoning" && !match.data.damage;
      if (match.data.damage !== mine.damage && (placeholder || damageText(mine.damageRolls) === damageText(match.data.damageRolls))) {
        for (const k of ["damageRolls", "damage", "damageTooltip", "criticalTooltip"]) mine[k] = clone(match.data[k] ?? (k === "damageRolls" ? [] : ""));
        attack.fields = { ...(attack.fields || {}), critical: clone(match.fields?.critical || { hidden: false }), damage: clone(match.fields?.damage || { hidden: false }) };
        note(placeholder ? "Strikes that deal no damage of their own" : "persistent and splash damage", `${who}: ${attack.name} ${match.data.damage}`);
      }
      if (typeof match.data.bonus === "number" && mine.bonus === 0 && match.data.bonus !== 0) {
        for (const k of ["bonus", "strike1", "strike2", "strike3"]) mine[k] = match.data[k];
        note("attack bonuses", `${who}: ${attack.name}`);
      }
    }

    // ---- Spells at their printed rank, and the rituals and spells left out
    const spots = new Map();
    for (const entry of other.spells || []) for (const list of LISTS) for (const spell of entry.data[list] || []) spots.set(spellKey(spell.name), [...(spots.get(spellKey(spell.name)) || []), { entry, list, spell }]);
    if (!touched(record, "data.spells")) {
      const mine = new Map();
      for (const entry of d.spells || []) for (const list of LISTS) for (const spell of entry.data[list] || []) mine.set(spellKey(spell.name), [...(mine.get(spellKey(spell.name)) || []), { entry, list, spell }]);
      for (const [key, rows] of mine) {
        const right = spots.get(key);
        if (!right || right.length !== rows.length) continue;
        // Paired by entry, then lowest rank first
        const order = (rowsOf) => [...rowsOf].sort((a, b) => a.entry.data.type.localeCompare(b.entry.data.type) || LISTS.indexOf(a.list) - LISTS.indexOf(b.list));
        const [a, b] = [order(rows), order(right)];
        a.forEach((row, i) => {
          if (row.list === b[i].list || (row.list === "cantrips") !== (b[i].list === "cantrips")) return;
          row.entry.data[row.list] = row.entry.data[row.list].filter((s) => s !== row.spell);
          (row.entry.data[b[i].list] ??= []).push(row.spell);
          if (row.spell.data.maxUses === undefined && b[i].spell.data.maxUses !== undefined) Object.assign(row.spell.data, { maxUses: b[i].spell.data.maxUses, uses: b[i].spell.data.uses });
          note("spells at their printed rank", `${who}: ${row.spell.name} ${row.list} -> ${b[i].list}`);
        });
      }
      for (const [key, rows] of spots) {
        if (mine.has(key) || reprint) continue;
        for (const { entry, list, spell } of rows) {
          let home = (d.spells || []).find((e) => nameKey(e.name) === nameKey(entry.name)) || (d.spells || []).find((e) => e.data.type === entry.data.type && e.data.tradition === entry.data.tradition && !/ritual/i.test(entry.name));
          if (!home) {
            home = { ...clone(entry), data: { ...clone(entry.data) } };
            for (const l of LISTS) delete home.data[l];
            d.spells = [...(d.spells || []), home];
          }
          (home.data[list] ??= []).push(adopt(clone(spell)));
          note("spells and rituals added", `${who}: ${spell.name}`);
        }
      }
      for (const entry of d.spells || []) {
        const filled = LISTS.filter((l) => (entry.data[l] || []).length).reverse();
        for (const l of LISTS) if (entry.data[l] && !entry.data[l].length) delete entry.data[l];
        if (Array.isArray(entry.data.shownSpells)) entry.data.shownSpells = [...filled.filter((l) => l !== "cantrips"), ...(filled.includes("cantrips") ? ["cantrips"] : [])];
      }
    }

    // ---- Skills, gear, immunities
    const sameSkills = (d.skills || []).every((x) => (other.skills || []).some((y) => nameKey(y.name) === nameKey(x.name) && y.data.mod === x.data.mod));
    for (const [list, what] of [["skills", "Lore skills"], ["inventory", "gear"]]) {
      if (reprint && !(list === "skills" && sameSkills)) continue;
      const have = new Set((d[list] || []).map((x) => nameKey(x.name)));
      for (const row of other[list] || []) {
        if (have.has(nameKey(row.name)) || touched(record, `data.${list}`)) continue;
        d[list] = [...(d[list] || []), adopt(clone(row))];
        note(`${what} added`, `${who}: ${row.name}`);
      }
      if (list === "skills" && d.skills) d.skills.sort((a, b) => a.name.localeCompare(b.name));
    }
    for (const list of ["immunities", "resistances", "weaknesses"]) {
      if (touched(record, `data.${list}`) || (reprint && list !== "immunities")) continue;
      const kinds = (rows) => new Set((rows || []).map((r) => String(r.data.type).toLowerCase().replace(/-effects$/, "")));
      const have = kinds(d[list]);
      const missing = (other[list] || []).filter((r) => !have.has(String(r.data.type).toLowerCase().replace(/-effects$/, "")));
      // A resistance the older conversion has none of; every immunity
      if (!missing.length || (list !== "immunities" && have.size)) continue;
      d[list] = [...(d[list] || []), ...clone(missing)];
      const label = `${list}Label`;
      if (other[label] !== undefined) d[label] = list === "immunities" ? [...new Set([...String(d[label] || "").split(/,\s*/), ...missing.map((r) => String(r.data.type))].filter(Boolean))].join(", ") : other[label];
      note(`${list} added`, `${who}: ${missing.map((r) => r.data.type).join(", ")}`);
    }
    for (const k of ["fortitudeMod", "reflexMod", "willMod"]) if (!reprint && (d[k] ?? "") === "" && other[k]) (d[k] = other[k]), note("saves added", `${who}: ${k}`);
    // "25 feet, troop movement"
    const extra = String(other.speed?.details || "");
    if (d.speed?.details === "feet" && extra && extra !== "feet" && !/^fly$/i.test(extra)) (d.speed.details = `feet; ${extra}`), note("Speed notes", `${who}: ${extra}`);

    // ---- Abilities left out, and the modifiers of those that lost theirs
    const byName = new Map((other.actions || []).map((a) => [nameKey(a.name), a]));
    const have = new Set((d.actions || []).map((a) => nameKey(a.name)));
    for (const [key, ability] of byName) {
      if (reprint || have.has(key) || touched(record, "data.actions")) continue;
      d.actions = [...(d.actions || []), adopt(clone(ability))];
      note("abilities added", `${who}: ${ability.name}`);
    }
    for (const ability of d.actions || []) {
      const match = byName.get(nameKey(ability.name));
      if (!match || (ability.data.modifiers || []).length || touched(record, `data.actions[${ability.name}]`)) continue;
      const rows = (match.data.modifiers || []).filter(({ data: m }) =>
        !UNSET.test(String(m.predicate || "")) &&
        !/^(?:weaponRune|creatureSize)$/.test(m.type) &&
        // The card reads these from the ability's name
        !(m.type === "fastHealing" && /\d/.test(ability.name)) &&
        !(m.type === "fastHealing" && /regeneration/i.test(ability.name)) &&
        !(m.type === "rollNote" && plain(m.value).length > 400),
      );
      if (!rows.length) continue;
      ability.data.modifiers = adopt(clone(rows));
      note("modifiers put back", `${who}: ${ability.name}`);
    }
  } else note("not in the reference", who);

  // ---- What holds for every creature
  for (const ability of d.actions || []) {
    const a = ability.data;
    for (const { data: m } of a.modifiers || []) {
      // A save is against something magical; "item:" is a weapon's
      if (/^save(?:DC)?(?:Bonus|Penalty)$/.test(m.type) && /item:magical/.test(m.predicate || "")) (m.predicate = m.predicate.replaceAll("item:magical", "magical")), note("saves against magic", `${who}: ${ability.name}`);
    }
    // "+1 Status to All Saves vs. Magic" that still has nothing
    const saves = ability.name.match(/^([+-])(\d+) (?:(status|circumstance) )?to all saves vs\.? (.+)$/i);
    if (saves && !(a.modifiers || []).length) {
      const against = saves[4].toLowerCase().replace(/ (?:effects|magic)$/, "").split(/,? (?:and|or) |, /).map((w) => (w === "magic" ? "magical" : w.trim().replace(/\s+/g, "-")));
      const minus = saves[1] === "-";
      a.modifiers = [{ _id: id("saves", record._id, ability.name), name: "New Modifier", unidentifiedName: "Modifier", recordType: "records", identified: true, data: { active: true, valueType: "number", type: minus ? "savePenalty" : "saveBonus", modifierType: (saves[3] || "none").toLowerCase(), field: "all", value: saves[2], predicate: JSON.stringify(against.length > 1 ? [{ or: against }] : against) } }];
      note("save bonuses from their names", `${who}: ${ability.name} ${a.modifiers[0].data.predicate}`);
    }
    if (nameKey(ability.name) === nameKey("All-Around Vision") && !(a.modifiers || []).length) (a.modifiers = [{ _id: id("vision", record._id), name: "New Modifier", unidentifiedName: "Modifier", recordType: "records", identified: true, data: { active: true, valueType: "number", type: "offGuardPrevention", modifierType: "none", field: "flanking", value: "99" } }]), note("All-Around Vision", who);
  }

  // ---- Afflictions: the creature's level; "as stage 2" does what stage 2
  // does; bleed is persistent
  for (const ability of d.actions || []) {
    const affliction = ability.data.affliction;
    if (!affliction) continue;
    if (!affliction.level && Number(d.level) > 0) (affliction.level = Number(d.level)), note("affliction levels", `${who}: ${ability.name}`);
    for (const stage of affliction.stages || []) {
      const said = (stage.text || "").replace(/ Damage damage\b/g, " damage");
      if (said !== stage.text) (stage.text = said), note("damage said twice in stages", `${who}: ${ability.name}`);
      const like = affliction.stages[(stage.text || "").match(/^as stage (\d)/i)?.[1] - 1];
      if (like && like !== stage) {
        const own = new Set((stage.conditions || []).map((c) => c.name));
        const conditions = [...(stage.conditions || []), ...clone(like.conditions || []).filter((c) => !own.has(c.name))];
        const damage = stage.damage?.length ? stage.damage : clone(like.damage || []);
        if (conditions.length !== own.size || damage.length !== (stage.damage || []).length) (Object.assign(stage, { conditions, damage })), note('"as stage N" stages', `${who}: ${ability.name}`);
      }
      const damage = (stage.damage || []).map((text) => text.replace(/^(\S+) bleed$/, "$1 persistent bleed"));
      if (JSON.stringify(damage) !== JSON.stringify(stage.damage || [])) (stage.damage = damage), note("bleed in stages", `${who}: ${ability.name}`);
    }
  }
  // ---- "Regeneration 15" is read from its name; the same as fast healing
  // too would heal twice
  for (const ability of d.actions || []) {
    const all = ability.data.modifiers || [];
    const kept = /^regeneration \d/i.test(ability.name) ? all.filter((m) => m.data.type !== "fastHealing") : all;
    if (kept.length !== all.length) (ability.data.modifiers = kept), note("regeneration offered twice", `${who}: ${ability.name}`);
    for (const m of kept) {
      if (!/^(?:crit)?damageBonus/i.test(m.data.type || "") || !/^\d*d?\d+(?: ?\+ ?\d+)? bleed$/.test(String(m.data.value))) continue;
      m.data.value += "-persistent";
      note("bleed from abilities", `${who}: ${ability.name}`);
    }
    // The nine spells every coven has lost their names
    if (/ up to 5th: (?:,\s*){8}and \./.test(ability.data.description || "")) {
      const names = ["Augury", "Charm", "Clairaudience", "Clairvoyance", "Dream Message", "Illusory Disguise", "Illusory Scene", "Scouting Eye", "Talking Corpse"];
      const links = names.map((name) => {
        const list = oursBy.get(`spells|${nameKey(name)}`) || [];
        const spell = (list.find((e) => e.book.group !== "Legacy") || list[0])?.record;
        if (!spell) return name;
        const value = { value: { _id: spell._id, name, recordType: "spells", identified: true, unidentifiedName: name, portrait: spell.portrait }, tooltip: name, type: "spells" };
        return `<record-link recordlink="${JSON.stringify(value).replace(/&/g, "&amp;").replace(/"/g, "&quot;")}">${name}</record-link>`;
      });
      ability.data.description = ability.data.description.replace(/ up to 5th: (?:,\s*){8}and \./, () => ` up to 5th: ${links.slice(0, 8).join(", ")}, and ${links[8]}.`);
      note("coven spells", who);
    }
  }

  // ---- A spell's scaling button rolled by the creature's level: by the
  // spell's rank
  if (d.spells?.length) {
    const before = JSON.stringify(d.spells);
    d.spells = JSON.parse(before.replace(/const ourToken = api\.getToken\(\);(?:(?!&quot;,|const ourToken).){0,300}? const level = record\.data\?\.level \|\| 1; const formula = `([^`]*)`(?: \+ '([^']*)')?; api\.promptRoll\('([^']*)', formula,.*?'damage'\); \}/g, (_, formula, kind, label) => {
      const math = formula.replace(/\$\{((?:[^{}])*)\}(d\d+)?/g, (all, sum, die) => `(${sum.replace(/Math\./g, "").replace(/\blevel\b/g, "@item.rank")})${die || ""}`);
      note("creature spells that scaled by its level", who);
      return `replaceWithDamageMacro('${math}${kind || ""}', '${/bleed/.test(kind || "") ? "persistent" : "standard"}', '${label}')`;
    }));
  }

  // ---- Bleed is always persistent
  for (const attack of d.attacks || []) for (const roll of attack.data.damageRolls || []) {
    if (roll.data.type !== "bleed" || roll.data.category) continue;
    roll.data.category = "persistent";
    const said = `${roll.data.formula} bleed`;
    for (const k of ["damage", "damageTooltip", "criticalTooltip"]) if (attack.data[k]) attack.data[k] = attack.data[k].replaceAll(said, `${roll.data.formula} persistent bleed`);
    note("bleed on Strikes", `${who}: ${attack.name}`);
  }

  // ---- A Strike on the default icon: its weapon's, or its kind's
  // (strike-icons.json, picked by eye)
  for (const attack of d.attacks || []) {
    if (!/(?:^|\/)(?:melee|ranged)\.svg$/.test(attack.portrait || "melee.svg")) continue;
    const name = attack.name.toLowerCase();
    const weapon = weapons.find(([word]) => new RegExp(`\\b${word.replace(/[^a-z0-9 -]/g, ".")}\\b`).test(name));
    const kind = STRIKE_ICONS.find(([words]) => new RegExp(`\\b(?:${words})`).test(name));
    const icon = weapon?.[1] || kind?.[1];
    if (icon) (attack.portrait = icon), note("Strike icons", `${who}: ${attack.name}`);
    else note("Strikes still on the default icon", attack.name);
  }

  // ---- Switches. An ability whose modifier waits on its own name was
  // always on without one
  const all = JSON.stringify({ ...d, actions: (d.actions || []).map((x) => ({ ...x, data: { ...x.data, predicateValue: "", toggleOptions: [] } })), toggles: [] });
  const toggles = [];
  for (const ability of d.actions || []) {
    const a = ability.data;
    const words = new Set((a.modifiers || []).flatMap((m) => [...String(m.data.predicate || "").matchAll(/"([^"]+)"/g)].map((x) => x[1])));
    const slug = slugOf(ability.name);
    if (!a.predicateValue && words.has(slug)) (a.toggleable = true), (a.predicateValue = slug), note("switches for abilities that were always on", `${who}: ${ability.name}`);
    const value = String(a.predicateValue || "");
    const used = value && (words.has(value) || all.includes(`\\"${value}\\"`) || all.includes(`"${value}"`));
    if (a.toggleable && value && (KNOWN.test(value) || !used)) (a.toggleable = false), note(KNOWN.test(value) ? "switches the target decides" : "switches nothing reads", `${who}: ${ability.name} ${value}`);
    else if (!a.toggleable && value && words.has(value) && !KNOWN.test(value) && !UNSET.test(value)) (a.toggleable = true), note("switches turned on", `${who}: ${ability.name}`);
    const add = (name, predicateValue, group = "") => toggles.some((t) => t.name === name) || toggles.push({ _id: id("toggle", record._id, name), name, identified: true, data: { predicateValue, group, toggled: false } });
    if (a.toggleable) add(ability.name, value);
    for (const option of a.toggleOptions || []) if (option?.name && option.data?.predicateValue) add(`${ability.name}: ${option.name}`, option.data.predicateValue, option.data.group ? `${ability.name}|${option.data.group}` : "");
  }
  if (toggles.length) (d.toggles = toggles), note("creatures with switches", `${who}: ${toggles.map((t) => t.name).join(", ")}`);
  else delete d.toggles;

  // ---- Auras: an effect of the ability's own name and size
  for (const ability of d.actions || []) {
    const copy = ability.data.auraEffect;
    if (!copy?._id) continue;
    delete ability.data.auraEffect; // nothing reads it
    const linked = effects.get(copy._id);
    if (!linked || !JSON.stringify(ability.data).includes(copy._id)) continue;
    const mine = (linked.record.rules || []).find((r) => r.type === "aura");
    const theirsAura = (copy.rules || []).find((r) => r.type === "aura")?.value;
    const said = plain(ability.data.description).match(/^\s*(\d+) (?:feet|ft)/)?.[1];
    const size = said || theirsAura?.range;
    const generic = linked.record.name === "Aura: Aura";
    if (!mine || !size || (String(mine.value.range) === String(size) && !generic)) continue;
    const name = `Aura: ${ability.name} (${size} ft)`;
    let made = data.find((e) => e.type === "effects" && e.book.slug === book.slug && e.record.name === name)?.record;
    if (!made) {
      const text = copy.description || linked.record.description || "";
      made = { ...clone(linked.record), _id: id("aura", book.slug, name), name, category: data.find((e) => e.book.slug === book.slug).record.category, description: String(text).replace(/(<strong>Aura<\/strong> )\d+ feet/, `$1${size} feet`), rules: [{ ...clone(mine), value: { ...clone(mine.value), ...(theirsAura || {}), range: String(size) } }] };
      const value = made.rules[0].value;
      if (["self", "NEEDS_RESOLUTION"].includes(value.effectId)) value.effectId = "";
      data.push({ book, type: "effects", record: made });
      effects.set(made._id, { book, type: "effects", record: made });
      note("auras of their own size", `${book.slug}: ${name}`);
    }
    const swap = (text) => text.replaceAll(copy._id, made._id).replaceAll(linked.record.name, made.name);
    ability.data = JSON.parse(swap(JSON.stringify(ability.data)));
    note("abilities with their own aura", `${who}: ${ability.name} ${mine.value.range} -> ${size}`);
  }
}

// An aura that names no effect shows its range and applies nothing
for (const { record } of effects.values()) for (const rule of record.rules || []) if (rule.type === "aura" && rule.value?.effectId === "self") (rule.value.effectId = ""), note("auras that only show their range", record.name);
// A plain number is a number
for (const { record } of effects.values()) for (const rule of record.rules || []) if (rule.valueType === "object" && /^-?\d+$/.test(String(rule.value))) (rule.valueType = "number"), (rule.value = String(rule.value)), note("numbers read as numbers", record.name);

fs.writeFileSync(path.join(here, "out", "creatures.json"), JSON.stringify(report, null, 1));
for (const [what, list] of Object.entries(report)) console.log(`${list.length} ${what}: ${[0, 1, 2, 3].map((i) => list[Math.floor((i * list.length) / 4)]).filter((x, i, all) => x && all.indexOf(x) === i).join("; ")}`);
if (!process.argv.includes("--dry-run")) {
  const files = new Map();
  for (const { book, type, record } of data) files.set(`${book.slug}/${type}`, [...(files.get(`${book.slug}/${type}`) || []), JSON.stringify(record)]);
  for (const [file, lines] of files) {
    const target = path.join(here, "data", `${file}.ndjson`);
    const text = lines.join("\n") + "\n";
    if (!fs.existsSync(target) || fs.readFileSync(target, "utf8") !== text) fs.writeFileSync(target, text);
  }
}
