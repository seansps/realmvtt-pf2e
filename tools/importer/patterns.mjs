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
// The saves the reference marks basic, by record: "reflex|20"
const theirBasic = new Map();
for (const { type, record } of converted) {
  const text = JSON.stringify(type === "effects" ? record : record.data);
  const found = [...text.matchAll(/rollSavingThrow\((?:'|&#x27;|&#39;)(\w+)(?:'|&#x27;|&#39;), (\d+|undefined), \{\s*(?:&quot;|\\")?basic(?:&quot;|\\")?:\s*true/g)].map((m) => `${m[1]}|${m[2]}`);
  if (found.length) theirBasic.set(`${type}|${nameKey(record.name)}|${record.category}`, new Set(found));
}
const theirText = new Map();
for (const { type, record } of converted) if (record.data?.description) theirText.set(`${type}|${nameKey(record.name)}|${record.category}`, plain(record.data.description));

// ---- Texts, wherever they are
const LAST = { save: /^(basic )?(fortitude|reflex|will) save(?: \(dc (\d+)\))?$/i, check: /^(.+?) check(?: \(dc (\d+)\))?$/i, damage: /^(.+?) damage$/i };
function tidyText(html, name, theirs, basics) {
  let out = html.replace(/(<record-link\b[^>]*?recordlink=")([^"]*)("[^>]*>)([\s\S]*?)(<\/record-link>)(\s+)(save|check|damage)\b/gi, (all, open, attr, mid, label, close, gap, word) => {
    const m = label.trim().match(LAST[word.toLowerCase()]);
    if (!m || !/&quot;type&quot;:&quot;macro&quot;/.test(attr)) return all;
    const next = /save/i.test(word) ? `${m[3] ? `DC ${m[3]} ` : ""}${m[1] ? "basic " : ""}${m[2]}` : /check/i.test(word) ? `${m[2] ? `DC ${m[2]} ` : ""}${m[1]}` : m[1];
    note("labels that doubled a word", name);
    return open + attr + mid + next + close + gap + word;
  });
  // A button labeled basic rolls a basic save (Apply by Saves reads it)
  out = out.replace(/(basic\s+)?<record-link\b[^>]*?recordlink="([^"]*rollSavingThrow[^"]*)"[^>]*>([\s\S]*?)<\/record-link>/gi, (all, before, attr, label) => {
    const roll = attr.match(/rollSavingThrow\((?:['"]|&#x27;|&#39;)(\w+)(?:['"]|&#x27;|&#39;)(?:,\s*(\d+|undefined))?/);
    const lost = roll && basics?.has(`${roll[1]}|${roll[2] || "undefined"}`);
    if ((!before && !lost && !/\bbasic\b/i.test(label)) || /basic(?:\\?&quot;|')?\s*:\s*true/i.test(attr)) return all;
    const fixed = attr.replace(/rollSavingThrow\((['"]|&#x27;|&#39;)(\w+)\1(?:,\s*(\d+|undefined))?\);?/, (_, q, save, dc) => `rollSavingThrow('${save}', ${dc || "undefined"}, { basic: true });`);
    if (fixed === attr) return all;
    note("basic saves", name);
    return all.replace(attr, fixed);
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
function tidy(value, name, theirs, basics) {
  if (typeof value === "string") return value.includes("<record-link") || / ft\. [A-Z]/.test(value) ? tidyText(value, name, theirs, basics) : value;
  if (Array.isArray(value)) return value.map((v) => tidy(v, name, theirs, basics));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, tidy(v, name, theirs, basics)]));
  return value;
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
  const tidied = tidy(record, record.name, theirs, theirBasic.get(`${type}|${nameKey(record.name)}|${book.title}`));
  for (const k of Object.keys(record)) record[k] = tidied[k];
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

// ---- Two effects that keep their choice in one field overwrite each other
const base = (name) => name.replace(/ \([^)]*\)/g, "").replace(/^(?:Spell Effect|Effect|Aura|Stance): /, "");
const camel = (name) => base(name).replace(/['’]/g, "").replace(/[^A-Za-z0-9]+(.)?/g, (_, c) => (c || "").toUpperCase()).replace(/^./, (c) => c.toLowerCase());
const holders = new Map();
for (const { record } of effects.values()) for (const rule of record.rules || []) if (rule.type === "choiceSet" && /^data\.effects\./.test(rule.field || "")) holders.set(rule.field, new Set([...(holders.get(rule.field) || []), base(record.name)]));
const elsewhere = JSON.stringify(data.filter((e) => e.type !== "effects").map((e) => e.record.data));
for (const { record } of effects.values()) for (const rule of record.rules || []) {
  if (rule.type !== "choiceSet" || !(holders.get(rule.field)?.size > 1)) continue;
  const old = rule.field.slice("data.effects.".length), name = camel(record.name);
  if (old === name || elsewhere.includes(`data.effects.${old}`)) continue;
  const free = !holders.has(`data.effects.${name}`) || [...holders.get(`data.effects.${name}`)].every((n) => n === base(record.name)) ? name : `${name}${old[0].toUpperCase()}${old.slice(1)}`;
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
