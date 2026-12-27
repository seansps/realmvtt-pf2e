#!/usr/bin/env node
// Fixes the reviewers found again and again, in every book in data/:
//   node tools/importer/patterns.mjs [--dry-run]
// Safe to run again. Run after apply-audited.mjs and a build. The words of a
// description never change, only button labels that repeat the next word
// ("Reflex Save (DC 20) save" -> "DC 20 Reflex save").

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadData } from "./build-module.mjs";
import { loadConverted, nameKey } from "./compare-reference.mjs";
import { linkText } from "./link-text.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const data = loadData();
const done = {};
const note = (what, name) => (done[what] ??= []).push(name);
const id = (...parts) => crypto.createHash("sha1").update(["pf2e", "pattern", ...parts].join("|")).digest("hex").slice(0, 24);
const enc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const plain = (html) => String(html || "").replace(/<[^>]+>/g, "");
const linkTo = (type, record, label = record.name) => `<record-link recordlink="${enc(JSON.stringify({ value: { _id: record._id, name: record.name, recordType: type, identified: true, unidentifiedName: record.name, portrait: record.portrait }, tooltip: record.name, type }))}">${label}</record-link>`;
const HIDDEN = data.flatMap((e) => (e.type === "feats" && e.record.data.modifiers) || []).find((m) => m.fields)?.fields || {};

const converted = loadConverted();
// The saves of each text in the reference, in order: whether each is basic
const SAVE = /(basic\s+)?<record-link\b[^>]*?recordlink="([^"]*rollSavingThrow[^"]*)"[^>]*>([\s\S]*?)<\/record-link>/gi;
const savesOf = (html) => [...String(html || "").matchAll(SAVE)].map((m) => ({
  save: (m[2].match(/rollSavingThrow\((?:['"]|&#x27;|&#39;)(\w+)/) || [])[1],
  basic: /basic(?:\\?&quot;|')?\s*:\s*true/i.test(m[2]),
}));
const textsOf = (type, record) => [["", record.data || {}], ...(type === "npcs" ? (record.data.actions || []).map((a) => [nameKey(a.name), a.data]) : [])];
const theirSaves = new Map();
for (const { type, record } of converted) for (const [part, d] of textsOf(type, record)) {
  const found = savesOf(d.description);
  if (found.length) theirSaves.set(`${type}|${nameKey(record.name)}|${record.category}|${part}`, found);
}
const theirText = new Map();
// An ability's text by its name, from any creature: shared ones (Swallow
// Whole, Change Shape) lose the same words everywhere
const abilityTexts = new Map();
for (const { type, record } of converted) if (type === "npcs") for (const a of record.data.actions || []) {
  const text = plain(a.data?.description).replace(/\s+/g, " ").trim();
  if (text) abilityTexts.set(nameKey(a.name), (abilityTexts.get(nameKey(a.name)) || new Set()).add(text));
}
for (const { type, record } of converted) if (record.data?.description) theirText.set(`${type}|${nameKey(record.name)}|${record.category}`, plain(record.data.description));

// ---- Texts, wherever they are
const LAST = { save: /^(basic )?(fortitude|reflex|will) save(?: \(dc (\d+)\))?$/i, check: /^(.+?) check(?: \(dc (\d+)\))?$/i, damage: /^(.+?) damage$/i };
function tidyText(html, name, theirs, basics, where) {
  let out = html.replace(/(<record-link\b[^>]*?recordlink=")([^"]*)("[^>]*>)([\s\S]*?)(<\/record-link>)(\s+)(save|check|damage)\b/gi, (all, open, attr, mid, label, close, gap, word) => {
    const m = label.trim().match(LAST[word.toLowerCase()]);
    if (!m || !/&quot;type&quot;:&quot;macro&quot;/.test(attr)) return all;
    const next = /save/i.test(word) ? `${m[3] ? `DC ${m[3]} ` : ""}${m[1] ? "basic " : ""}${m[2]}` : /check/i.test(word) ? `${m[2] ? `DC ${m[2]} ` : ""}${m[1]}` : m[1];
    note("labels that doubled a word", name);
    return open + attr + mid + next + close + gap + word;
  });
  // A button labeled basic rolls a basic save (Apply by Saves reads it)
  const saves = basics ? savesOf(out) : [];
  let saveIndex = 0;
  out = out.replace(/(basic\s+)?<record-link\b[^>]*?recordlink="([^"]*rollSavingThrow[^"]*)"[^>]*>([\s\S]*?)<\/record-link>/gi, (all, before, attr, label) => {
    const roll = attr.match(/rollSavingThrow\((?:['"]|&#x27;|&#39;)(\w+)(?:['"]|&#x27;|&#39;)(?:,\s*(\d+|undefined))?/);
    // Theirs is basic: the same button when both texts have the same saves,
    // or every save of the kind
    const at = saveIndex++;
    const same = basics?.length === saves.length && basics.every((b, i) => b.save === saves[i].save);
    const kind = (basics || []).filter((b) => b.save === roll?.[1]);
    const lost = same ? basics[at].basic : kind.length > 0 && kind.every((b) => b.basic);
    if ((!before && !lost && !/\bbasic\b/i.test(label)) || /basic(?:\\?&quot;|')?\s*:\s*true/i.test(attr)) return all;
    const fixed = attr.replace(/rollSavingThrow\((['"]|&#x27;|&#39;)(\w+)\1(?:,\s*(\d+|undefined))?\);?/, (_, q, save, dc) => `rollSavingThrow('${save}', ${dc || "undefined"}, { basic: true });`);
    if (fixed === attr) return all;
    note("basic saves", name);
    return all.replace(attr, fixed);
  });
  // Scaled by the level of the creature it's dropped on: the user's instead
  out = out.replace(/const record = records\?\.\[0\](?: \|\| ourToken)?;(?= if \(record\) \{ const (?:level|str|dex|con|int|wis|cha) )/g, () => {
    note("buttons that read the target's level", name);
    return "const record = [ourToken, records?.[0]].filter(Boolean).map((own) => ({ ...own, data: own.data || own.record?.data || {} }))[0];";
  });
  // A temporary Hit Points button that only showed a number: a healing roll
  // of "temp", with its Apply button
  out = out.replace(/api\.promptRoll\(((?:\\*(?:&quot;|"))|')Temporary Hit Points\1, *\1([\dd+ -]+)\1, \[\], \{\}, \1\1\);/g, (_, q, dice) => {
    note("temporary Hit Points buttons", name);
    return `executeDamageMacro('${dice} temp', 'healing', 'Temporary Hit Points');`;
  });
  // Letters the scan lost ("efect", "Refex")
  out = out.replace(/\b(ef)(ect)|\b(af)(ect)|\b(dif)(erent)|\b(dif)(cult)|\b(modif)(er)\b|\b(Re)(f)(ex)\b/gi, (all) => {
    const whole = { efect: "effect", afect: "affect", diferent: "different", difcult: "difficult", refex: "reflex" }[all.toLowerCase()];
    if (!whole) return all;
    note("lost letters", name);
    return all[0] === all[0].toUpperCase() ? whole[0].toUpperCase() + whole.slice(1) : whole;
  }).replace(/\bdiffcult/g, () => (note("lost letters", name), "difficult")).replace(/\bmodifer/g, () => (note("lost letters", name), "modifier"));
  // "2d6[piercing],2d6 fire" in a button
  out = out.replace(/(DamageMacro\((['"]|&#x27;|&#39;))([^'"&]*\[[a-z]+\][^'"&]*)(\2)/g, (all, open, q, formula, close) => {
    const fixed = formula.replace(/\[splash\]/g, "").replace(/\[([a-z]+)\],/g, " $1 + ").replace(/\[([a-z]+)\]/g, " $1");
    note("raw types in damage buttons", name);
    return open + fixed + close;
  });
  out = out.replace(/(\d)\[splash\] (\w+) Damage\b/g, (_, dice, kind) => (note("raw types in damage buttons", name), `${dice} ${kind} splash damage`));
  // "Sickened{Sickened 1}"
  out = out.replace(/\b([A-Z][a-z-]+)\{(\1(?: \d)?)\}/g, (all, _, said) => (note("double labels", name), said));
  // "[Fortitude Save] saving throw"
  out = out.replace(/(<record-link\b[^>]*>(?:Basic |basic )?(?:Fortitude|Reflex|Will)) (?:Save|save)(<\/record-link>\s*sav(?:e|ing throw))/g, (_, open, rest) => {
    note("labels that doubled a word", name);
    return open + rest;
  });
  // "regains [2d4 Hit Points]" that rolled damage
  out = out.replace(/executeDamageMacro\('([\dd+ -]+) Hit Points', 'standard', '([^']*)'\)/g, (_, dice, label) => {
    note("healing rolled as damage", name);
    return `executeDamageMacro('${dice}', 'healing', '${label}')`;
  });
  // "1d4 poison Damage damage", "1d6 fire Persistent Damage"
  out = out.replace(/(<record-link\b[^>]*>)([^<]*?) (\w+) Persistent Damage(<\/record-link>)(\s*damage\b)?/g, (_, open, dice, kind, close, after) => {
    note("damage said twice", name);
    return `${open}${dice} persistent ${kind}${after ? "" : " damage"}${close}${after || ""}`;
  });
  out = out.replace(/(<record-link\b[^>]*>[^<]*?) [Dd]amage(<\/record-link>\s*(?:damage|Damage)\b)/g, (_, before, after) => {
    note("damage said twice", name);
    return before + after;
  });
  // The same in an affliction's plain texts
  if (!/</.test(out)) out = out.replace(/ (?:[Dd]amage) damage\b/g, () => (note("damage said twice", name), " damage"));
  // An old button that rolls "(@item.level)d6 fire" as it stands: the level
  // of the item, spell or creature it's on
  out = out.replace(/const ourToken = api\.getToken\(\); api\.promptRoll\('((?:[^'\\]|\\.)*)', '([^']*@item\.(?:level|rank)[^']*)', \[\], \{[^}]*\}, '(damage|healing)'\);/g, (all, label, formula, kind) => {
    note("buttons that never read the level", name);
    if (kind === "damage") return where === "spells" ? `replaceWithDamageMacro('${formula}', 'standard', '${label}')` : `executeDamageMacro('${formula.replace(/@item\.(?:level|rank)/g, where === "npcs" ? "@actor.level" : "@item.level")}', 'standard', '${label}')`;
    const js = formula.replace(/@item\.(?:level|rank)/g, "level").replace(/\b(floor|ceil|max|min)\(/g, "Math.$1(").replace(/^\((.*)\)(d\d+)?( healing)?$/, (_, sum, die) => "${" + sum + "}" + (die || "") + " healing");
    return `const level = parseInt((api.getToken()?.data || {}).level, 10) || 1; api.promptRoll('${label}', \`${js}\`, [], { rollName: '${label}', damageType: 'healing' }, 'healing');`;
  });
  // A bleed button deals persistent damage
  out = out.replace(/executeDamageMacro\((['"]|&#x27;|&#39;)([^'"&]*\bbleed)\1, \1standard\1/g, (all, q, formula) => {
    if (/,/.test(formula)) return all;
    note("bleed buttons made persistent", name);
    return `executeDamageMacro(${q}${formula}${q}, ${q}persistent${q}`;
  });
  // "30 ft. Emanation": as the reference prints it
  if (theirs && /\d+ ft\. (?:Emanation|Cone|Burst|Line|Radius)/.test(out)) {
    out = out.replace(/(\d+) ft\. (Emanation|Cone|Burst|Line|Radius)/g, (all, n, shape) => {
      const printed = [`${n}-foot ${shape.toLowerCase()}`, `${n}-foot-radius`, `${n} feet`].find((p) => theirs.toLowerCase().includes(p));
      if (!printed) return all;
      note("areas", name);
      return printed;
    });
  }
  return out;
}
function tidy(value, name, theirs, basics, where) {
  if (typeof value === "string") return value.includes("<record-link") || / ft\. [A-Z]/.test(value) ? tidyText(value, name, theirs, basics.get(value), where) : value;
  if (Array.isArray(value)) return value.map((v) => tidy(v, name, theirs, basics, where));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, tidy(v, name, theirs, basics, where)]));
  return value;
}

// ---- Words that vanished with their link ("You gain the ."): put back from
// the reference, when the words on both sides of the gap agree
const rx = (t) => t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function fillGaps(html, name, theirs) {
  if (!theirs || !html) return html;
  const source = theirs.replace(/&nbsp;/g, " ").replace(/&[a-z#0-9]+;/gi, " ").replace(/\s+/g, " ");
  return html.replace(/([A-Za-z0-9’',()]+(?: [A-Za-z0-9’',()]+){0,3})(?: {2,}| (?=[.,;]))([A-Za-z0-9’'()]+(?: [A-Za-z0-9’'()]+){0,2}|[.,;])/g, (all, before, after, at) => {
    // Not inside a tag, and not where a link or tag simply follows
    if (/<[^>]*$/.test(html.slice(Math.max(0, at - 2000), at)) || /<[^>]*$/.test(html.slice(0, at).split(">").pop())) return all;
    const found = source.match(new RegExp(`${rx(before)} ((?:[^.;]){1,70}?) ?${rx(after)}`));
    if (!found || !found[1].trim() || found[1].split(" ").length > 8) return all;
    // "greater [Greater Astral]": the link's own name repeats the word
    const last = before.split(" ").pop().toLowerCase();
    if (found[1].trim().toLowerCase().startsWith(`${last} `)) found[1] = found[1].trim().slice(last.length + 1);
    note("lost words put back", `${name}: ${before} [${found[1].trim()}] ${after}`);
    return `${before} ${found[1].trim()}${/^[.,;]/.test(after) ? "" : " "}${after}`;
  });
}

// ---- Links the reference has and our words lack: on the same words
const HEX = /(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])/g;
const theirs24 = new Map(converted.map((e) => [e.record._id, e]));
const byName = new Map();
for (const e of data) byName.set(`${e.type}|${nameKey(e.record.name)}`, [...(byName.get(`${e.type}|${nameKey(e.record.name)}`) || []), e]);
const ourId = (hex) => {
  const t = theirs24.get(hex);
  const list = t && byName.get(`${t.type}|${nameKey(t.record.name)}`);
  return list && (list.find((e) => e.book.title === t.record.category) || list.find((e) => e.book.group !== "Legacy") || list[0]).record._id;
};
const theirRecord = new Map(converted.map((e) => [`${e.type}|${nameKey(e.record.name)}|${e.record.category}`, e.record]));
function addLinks(mine, from, name) {
  if (!mine?.data?.description || !from?.data?.description) return;
  // Only links that lead to one of our records, or roll something
  const source = [...from.data.description.matchAll(/<record-link\b[\s\S]*?<\/record-link>/g)].map((m) => {
    const hex = m[0].match(HEX)?.[0];
    return hex ? (ourId(hex) ? m[0].replace(HEX, (h) => ourId(h) || h) : "") : m[0];
  }).join(" ");
  const { html } = linkText(mine.data.description, source);
  // An effect with no words of its own is the reviewers' to offer
  const next = html.startsWith(mine.data.description) ? mine.data.description : html.replace(/(?:\n<p><record-link\b[^>]*>[\s\S]*?<\/record-link><\/p>)+$/, (tail) => (mine.data.description.endsWith(tail) ? tail : ""));
  if (plain(next) !== plain(mine.data.description)) return;
  const n = (next.match(/<record-link/g) || []).length - (mine.data.description.match(/<record-link/g) || []).length;
  if (n <= 0) return;
  mine.data.description = next;
  for (let i = 0; i < n; i++) note("links on our words", name);
}

const spells = new Map();
for (const e of data) if (e.type === "spells") {
  const key = e.record.name.toLowerCase();
  if (!spells.has(key) || spells.get(key).book.group === "Legacy") spells.set(key, e);
}
const own = new Map();
for (const e of data) if (e.type === "effects") {
  const m = e.record.name.match(/^(?:(Spell Effect|Effect|Item Effect|Stance|Aura): )?(.*)$/);
  const key = `${e.book.slug}|${m[2].toLowerCase()}`;
  own.set(key, [...(own.get(key) || []), e.record]);
}

for (const e of data) {
  const { book, type, record } = e;
  const theirs = theirText.get(`${type}|${nameKey(record.name)}|${book.title}`);
  const saves = new Map(type === "effects" ? [] : textsOf(type, record).map(([part, d]) => [d.description, theirSaves.get(`${type}|${nameKey(record.name)}|${book.title}|${part}`)]));
  const tidied = tidy(record, record.name, theirs, saves, type);
  for (const k of Object.keys(record)) record[k] = tidied[k];
  if (record.data?.description) record.data.description = fillGaps(record.data.description, record.name, theirs);
  if (type === "npcs") for (const a of record.data.actions || []) {
    const own = (theirRecord.get(`${type}|${nameKey(record.name)}|${book.title}`)?.data.actions || []).find((x) => nameKey(x.name) === nameKey(a.name));
    const texts = [plain(own?.data?.description), ...(abilityTexts.get(nameKey(a.name)) || [])].filter(Boolean);
    for (const text of texts) {
      const next = a.data?.description && fillGaps(a.data.description, `${record.name}, ${a.name}`, text);
      if (next && next !== a.data.description) { a.data.description = next; break; }
    }
  }
  if (type !== "effects") {
    const from = theirRecord.get(`${type}|${nameKey(record.name)}|${book.title}`);
    addLinks(record, from, record.name);
    if (type === "npcs" && from) for (const a of record.data.actions || []) addLinks(a, (from.data.actions || []).find((x) => nameKey(x.name) === nameKey(a.name)), `${record.name}, ${a.name}`);
  }
  const d = record.data;

  // Persistent damage is written "1d6 bleed-persistent"
  const rows = type === "effects" ? record.rules || [] : (d.modifiers || []).map((m) => m.data).filter(Boolean);
  for (const row of rows) if (row.type?.startsWith("damageBonus") && typeof row.value === "string" && /\d bleed$/.test(row.value)) {
    row.value += "-persistent";
    note("bleed made persistent", record.name);
  }
  if (type === "effects") continue;

  // Traits there twice
  if (Array.isArray(d.traits)) {
    const seen = new Set();
    const kept = d.traits.filter((t) => { const k = String(t).toLowerCase().replace(/[-\s]+/g, " "); return !seen.has(k) && seen.add(k); });
    if (kept.length < d.traits.length) {
      d.traits = kept;
      d.traitsList = kept.map((t) => (d.traitsList || []).find((r) => r.name === t) || { _id: id("trait", record._id, t), name: t, identified: true, data: {} });
      note("doubled traits", record.name);
    }
  }

  if (type === "items") {
    // A bomb's printed item bonus to attack
    const bonus = plain(d.description).match(/\+(\d) item bonus to (?:the )?attack rolls?/)?.[1];
    if (bonus && (d.group === "Bomb" || (d.traits || []).includes("Bomb")) && !(d.modifiers || []).some((m) => m.data?.type === "attackBonus")) {
      d.modifiers = [...(d.modifiers || []), { _id: id("bomb", record._id), name: "New Modifier", unidentifiedName: "Modifier", recordType: "records", identified: true, data: { active: true, valueType: "number", type: "attackBonus", field: "all", modifierType: "item", value: bonus, itemOnly: true }, fields: JSON.parse(JSON.stringify(HIDDEN)) }];
      note("bomb attack bonuses", record.name);
    }
    // Equipment with an activation has a Use button. Staves and wands cast
    // from theirs, runes and spellhearts are part of what they're on.
    if (["equipment", "weapon", "armor", "shield", "backpack"].includes(d.type) && !d.hasUseBtn && /<strong>\s*Activate/.test(d.description || "") && !(d.traits || []).some((t) => /^(?:staff|wand|spellheart|coda|grimoire)$/i.test(t)) && !/etched|affixed/i.test(d.usage || "") && !/Activate<\/strong>\s*(?:—|-)?\s*Cast a Spell/.test(d.description)) {
      d.hasUseBtn = true;
      note("Use buttons", record.name);
    }
    // A staff casts the spells its list links
    if (/\bstaff\b|coda/i.test(`${record.name} ${(d.traits || []).join(" ")}`)) {
      d.description = d.description.replace(/<li>([\s\S]*?)<\/li>/g, (all, line) => {
        if (!/^\s*(?:<p>)?\s*<strong>\s*(?:Cantrips?|\d+(?:st|nd|rd|th))/.test(line)) return all;
        const parts = line.split(/(<[^>]+>|<record-link[\s\S]*?<\/record-link>)/);
        let inLink = 0;
        const next = parts.map((part) => {
          if (/^<record-link/.test(part)) { inLink = /<\/record-link>$/.test(part) ? 0 : 1; return part; }
          if (/^<\/record-link/.test(part)) { inLink = 0; return part; }
          if (inLink || /^</.test(part)) return part;
          return part.split(/(,)/).map((piece) => {
            const name = piece.trim().replace(/\s*(?:SoM|PC2|LOWG|GMG|APG|DA)$/, "");
            const spell = name && spells.get(name.toLowerCase());
            if (!spell) return piece;
            note("staff spells", `${record.name}: ${name}`);
            return piece.replace(name, linkTo("spells", spell.record, name));
          }).join("");
        }).join("");
        return `<li>${next}</li>`;
      });
    }
  }

  // Basic saves by the outcomes printed: none, half, full, double
  if (type === "spells" && d.defense?.save?.statistic && String(d.defense.save.basic) !== "true") {
    const text = plain(d.description).replace(/\s+/g, " ");
    if (/Critical Success.{0,40}(?:unaffected|no damage|takes no)/.test(text) && /[^l] Success.{0,60}half damage/.test(text) && /[^l] Failure.{0,60}full damage/.test(text) && /Critical Failure.{0,60}double damage/.test(text)) {
      d.defense.save.basic = true;
      note("spells with basic saves", record.name);
    }
  }

  // A record's own effect is offered
  const all = JSON.stringify(d);
  for (const effect of own.get(`${book.slug}|${record.name.toLowerCase()}`) || []) {
    if (all.includes(effect._id)) continue;
    // Reviewed: these have the name of an aura that isn't theirs
    if (["Kinetic Aura", "Magnetic Field"].includes(record.name) && book.slug === "rage-of-elements") continue;
    const aura = /^Aura: /.test(effect.name);
    if (!aura && own.get(`${book.slug}|${record.name.toLowerCase()}`).some((x) => /^Aura: /.test(x.name) && (all.includes(x._id) || JSON.stringify(x.rules || []).includes(effect._id)))) continue;
    if (type === "spells") d.description += `<p>${linkTo("effects", effect)}</p>`;
    else if (["feats", "actions", "features"].includes(type)) d.effects = [...(d.effects || []), JSON.stringify({ _id: effect._id, name: effect.name })];
    else if (type === "items") (d.useEffects = [...(d.useEffects || []), JSON.stringify({ _id: effect._id, name: effect.name })]), d.type === "consumable" || (d.hasUseBtn = true);
    else continue;
    note("effects offered", `${record.name} (${type})`);
  }
}

// ---- Durations. start_turn counts the turns of the creature with the effect;
// "until the start of your next turn" on someone else is the applier's
// (start_applier_turn, which is the same on yourself). Read from the texts
// that name the effect.
const effects = new Map(data.filter((e) => e.type === "effects").map((e) => [e.record._id, e]));
const sources = new Map();
const cite = (effectId, text, cost) => effects.has(effectId) && sources.set(effectId, [...(sources.get(effectId) || []), { text, cost }]);
for (const { type, record } of data) {
  if (type === "effects") continue;
  const parts = [record, ...(type === "npcs" ? record.data.actions || [] : [])];
  parts.forEach((part, i) => {
    const d = i || type !== "npcs" ? part.data : { ...part.data, actions: undefined };
    const text = `${plain(d.description).replace(/\s+/g, " ")} ${type === "spells" ? `Duration ${d.duration}` : ""}`;
    for (const found of new Set(JSON.stringify(d).match(/(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])/g) || [])) cite(found, text, d.actions);
  });
}
for (const { record } of effects.values()) {
  const from = sources.get(record._id) || [];
  const text = `${from.map((s) => s.text).join(" ")} ${plain(record.description)}`;
  if (record.durationUnit === "start_turn" && Number(record.duration) >= 1) {
    if (/start of (?:its|their|his|her|the target's|the creature's|that creature's) next turn/i.test(text) && !/start of (?:your|the [a-z' ]+(?<!target)(?<!creature)'s) next turn/i.test(text)) continue;
    record.durationUnit = "start_applier_turn";
    note("durations by the applier's turn", record.name);
  } else if (record.durationUnit === "end_turn" && Number(record.duration) === 1 && from.length && from.every((s) => /end of your next turn/i.test(s.text) && s.cost !== "reaction") && !/end of (?:your|this|the current) turn/i.test(text)) {
    record.durationUnit = "end_applier_turn";
    record.duration = 2;
    note("durations to the end of the next turn", record.name);
  }
}

// ---- Senses. An effect's darkvision needs two rules: "senses" lights the map,
// "sense" writes it on the sheet. The map reads the first word only, so greater
// darkvision is "Darkvision (Greater)". Any other sense is "sense" alone.
const held = new Set((process.argv.find((arg) => arg.startsWith("--hold=")) || "").slice(7).split(","));
const greater = (text) => String(text).replace(/greater[ -]darkvision/gi, "Darkvision (Greater)");
for (const { book, type, record } of data) {
  if (type === "npcs" && greater(record.data.senses || "") !== String(record.data.senses || "")) {
    record.data.senses = greater(record.data.senses);
    note("greater darkvision the map can read", record.name);
  }
  // What a Strike adds by its ability's own name: "Improved-grab" is Improved
  // Grab, "Fools-feast" is Fool's Feast
  if (type === "npcs") {
    const key = (text) => text.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
    const own = (record.data.actions || []).map((action) => action.name);
    for (const attack of record.data.attacks || []) {
      const old = attack.data.attackEffects;
      if (!Array.isArray(old) || !old.length) continue;
      const names = old.map((effect) => {
        const slug = key(String(effect));
        const same = own.find((n) => key(n) === slug) || own.find((n) => key(n).length > 5 && slug.endsWith(`-${key(n.replace(/^\([^)]*\) /, ""))}`));
        return same || String(effect).replace(/-/g, " ").replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/\b(Of|The|And|To|In)\b/g, (w) => w.toLowerCase());
      });
      const label = names.length === 1 ? `(plus ${names[0]})` : names.length === 2 ? `(plus ${names[0]} and ${names[1]})` : `(plus ${names.slice(0, -1).join(", ")}, and ${names[names.length - 1]})`;
      if (JSON.stringify(names) === JSON.stringify(old) && attack.data.attackEffectsLabel === label) continue;
      attack.data.attackEffects = names;
      attack.data.attackEffectsLabel = label;
      note("Strikes name their abilities", `${record.name}: ${names.join(", ")}`);
    }
  }
  if (type !== "effects" || held.has(book.slug)) continue;
  const rules = record.rules || [];
  const lights = (rule) => /^(?:darkvision|truesight)/i.test(String(rule.value));
  for (const rule of rules.filter((r) => r.type === "senses" || r.type === "sense")) {
    if (typeof rule.value === "string") rule.value = greater(rule.value);
    const twin = rule.type === "sense" ? "senses" : "sense";
    const has = rules.some((r) => r.type === twin && r.value === rule.value);
    if (rule.type === "senses" && !lights(rule) && !String(rule.value).startsWith("@")) {
      if (has) rules.splice(rules.indexOf(rule), 1);
      else rule.type = "sense";
      note("senses on the sheet", record.name);
    } else if (!has && lights(rule) && !(rule.data?.predicate || []).length) {
      rules.push({ ...rule, _id: `${rule._id}s`.slice(-24), type: twin });
      note("senses on the map and the sheet", record.name);
    }
  }

  // ---- Speeds. An override does arithmetic on the text "25 feet", and
  // allPenalty lowers every roll: both are speedBonus or speedPenalty
  for (const rule of rules) {
    const sum = rule.type === "override" && Object.keys(rule.value || {}).length === 1 && String(rule.value.speed || "").match(/^@record\.data\.speed ([+-]) ([^ ]+)(?: (\w+))?$/);
    if (sum) {
      const text = plain(record.description);
      const kind = (text.match(/\b(status|circumstance|item)\b (?:bonus|penalty) to (?:its|your|their|all|his|her)? ?(?:\w+ )?speeds?/i) || [])[1] || "";
      if (sum[3] === "fly" || sum[3] === "swim") continue;
      Object.assign(rule, { type: `speed${sum[1] === "+" ? "Bonus" : "Penalty"}${kind ? `-${kind.toLowerCase()}` : ""}`, field: /speeds\b/i.test(text) ? "all-speeds" : "", value: sum[2] });
      note("Speeds changed as Speeds", record.name);
    } else if (/^allPenalty/.test(rule.type) && /^(?:5|10|15|20)$/.test(String(rule.value)) && /speed/i.test(plain(record.description))) {
      Object.assign(rule, { type: rule.type.replace("allPenalty", "speedPenalty"), field: "all-speeds" });
      note("Speeds changed as Speeds", record.name);
    }
  }
}

// ---- Two effects that keep their choice in one field overwrite each other
const base = (name) => name.replace(/ \([^)]*\)/g, "").replace(/^(?:Spell Effect|Effect|Aura|Stance): /, "");
const camel = (name) => base(name).replace(/['’]/g, "").replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c || "").toUpperCase()).replace(/^./, (c) => c.toLowerCase());
const holders = new Map();
for (const { record } of effects.values()) for (const rule of record.rules || []) if (rule.type === "choiceSet" && /^data\.effects\./.test(rule.field || "")) holders.set(rule.field, new Set([...(holders.get(rule.field) || []), base(record.name)]));
const elsewhere = JSON.stringify(data.filter((e) => e.type !== "effects").map((e) => e.record.data));
for (const { record } of effects.values()) for (const rule of record.rules || []) {
  if (rule.type !== "choiceSet" || !(holders.get(rule.field)?.size > 1)) continue;
  const old = rule.field.slice("data.effects.".length), name = camel(record.name);
  // An effect with several choices keeps them apart from each other too
  const taken = new Set(record.rules.filter((r) => r !== rule && r.type === "choiceSet").map((r) => r.field));
  if (old === name || elsewhere.includes(`data.effects.${old}`)) continue;
  const free = (!holders.has(`data.effects.${name}`) || [...holders.get(`data.effects.${name}`)].every((n) => n === base(record.name))) && !taken.has(`data.effects.${name}`) ? name : `${name}${old[0].toUpperCase()}${old.slice(1)}`;
  record.rules = JSON.parse(JSON.stringify(record.rules).replace(new RegExp(`data\\.effects\\.${old}(?![A-Za-z0-9])`, "g"), `data.effects.${free}`));
  note("choices kept apart", `${record.name}: ${old}`);
}

// ---- A Strike's damage field is "claw-damage"; "claw" reaches nothing
for (const { type, record } of data) for (const row of type === "effects" ? record.rules || [] : (record.data?.modifiers || []).map((m) => m.data).filter(Boolean)) {
  if (!/^damage(?:Bonus|Penalty)/.test(row.type || "")) continue;
  const field = { claw: "claw-damage", jaws: "jaws-damage", "melee-strike": "melee", "ranged-strike": "ranged" }[row.field];
  if (field) (row.field = field), note("Strike damage fields", record.name);
}

if (!process.argv.includes("--dry-run")) {
  const files = new Map();
  for (const { book, type, record } of data) files.set(`${book.slug}/${type}`, [...(files.get(`${book.slug}/${type}`) || []), JSON.stringify(record)]);
  for (const [key, list] of files) fs.writeFileSync(path.join(here, "data", `${key}.ndjson`), `${list.join("\n")}\n`);
}
fs.writeFileSync(path.join(here, "out", "patterns.json"), JSON.stringify(done, null, 1));
console.log(Object.entries(done).map(([k, v]) => `${v.length} ${k}: ${v.filter((_, i) => i % Math.ceil(v.length / 4) === 0).slice(0, 4).join("; ")}`).join("\n") || "nothing to fix");
