#!/usr/bin/env node
// Fills printed facts our older records lack, then repairs fields the content
// audit finds broken, in data/. A broken field (one
// description, one rules list, one creature ability) takes the version from
// the converted reference data when that one is clean; nothing else in the
// record changes. Run after icons.mjs and a build:
//   node tools/importer/repair.mjs [--dry-run]
// out/repair.json lists every field replaced.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadData } from "./build-module.mjs";
import { loadConverted, nameKey } from "./compare-reference.mjs";

process.env.REFERENCE_GAME = "pf2e";
const here = path.dirname(fileURLToPath(import.meta.url));
const { runAudit } = await import(pathToFileURL(path.join(here, "..", "..", "..", "realmvtt-sf2e", "tools", "importer", "audit.js")).href);
const HEX = /(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])/g;

const BROKEN = new Set([
  "macro-syntax-error", "macro-suspicious-code", "macro-rollSkillCheck-unknown-skill", "macro-replaceWithDamageMacro-on-non-spell",
  "leftover-enricher", "leftover-token-in-text", "act-name-doubling", "empty-record-link", "empty-strong", "link-invalid-id", "link-type-mismatch",
  "effect-rule-unresolved-token", "effect-rule-unsupported-at-token", "effect-choiceSet-invalid-shape", "effect-aura-applies-itself",
  "predicate-unresolved-token", "modifier-unsupported-at-token", "modifier-unresolved-value", "modifier-adjustDegree-dead-selector", "modifier-mapReduction-negative-value",
  "formula-vm-leftover-at", "formula-vm-unevaluated-fn", "formula-vm-evaluated-zero", "choice-unresolved-token",
  "spell-attack-missing-ac-defense", "spell-prose-heightening-unautomated", "ui-stringfield-invalid-type",
  "ritual-unparseable-primary-check", "ritual-unparseable-secondary-check",
]);

const TEXT = new Set(["description", "routine", "reset", "disable", "stealthDetails"]);
const SPELL = new Set(["heightening", "defense", "ritual"]);

// The publisher's words never change here. Labels a link adds ("Effect: ..."),
// doubled words ("Escape (Escapes)") and raw codes don't count.
const words = (html) =>
  String(html || "")
    .replace(/@\w+\[[^\]]*\](?:\{([^}]*)\})?|\[\[[^\]]*\]\](?:\{([^}]*)\})?/g, " $1$2 ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&[a-z#0-9]+;/gi, " ")
    .toLowerCase()
    .replace(/\b(?:spell effect|item effect|effect|stance|aura|light):/g, " ")
    .match(/[a-z]+|\d+/g) || [];
function sameWords(a, b) {
  const count = new Map();
  for (const w of words(a)) count.set(w, (count.get(w) || 0) + 1);
  let off = 0;
  for (const w of words(b)) count.set(w, (count.get(w) || 0) - 1);
  for (const n of count.values()) off += Math.abs(n);
  return off <= Math.max(4, words(a).length * 0.03);
}

// Where an issue is: a record's field, or a field of one of a creature's rows
function place(issue) {
  const parts = issue.path.replace(/^(?:items|spells|npcs|effects|feats|features|actions)\.data\./, "data.").replace(/\[(\d+)\]/g, ".$1").split(".");
  if (parts[0] !== "data") return { field: parts[0] };
  if (issue.type === "npcs" && ["actions", "attacks"].includes(parts[1]) && /^\d+$/.test(parts[2])) return { list: parts[1], index: Number(parts[2]), field: parts[4] };
  return { data: true, field: parts[1] };
}
const slot = (record, at) => (at.list ? record.data?.[at.list]?.[at.index]?.data : at.data ? record.data : record);
const keyOf = (type, id, at, record) => `${type}|${id}|${at.list ? `${at.list}|${record.data[at.list]?.[at.index]?.name}` : at.data ? "data" : ""}|${at.field}`;

const data = loadData();
const converted = loadConverted();
const byId = new Map(data.map((e) => [e.record._id, e]));
const convertedById = new Map(converted.map((e) => [e.record._id, e]));
const ourByKey = new Map(), theirByKey = new Map();
const add = (map, key, value) => map.set(key, [...(map.get(key) || []), value]);
for (const e of data) add(ourByKey, `${e.type}|${nameKey(e.record.name)}`, e);
for (const e of converted) add(theirByKey, `${e.type}|${nameKey(e.record.name)}`, e);

const flawed = new Set();
for (const issue of runAudit(path.join(here, "out", "converted")).issues) {
  const entry = convertedById.get(issue.id);
  if (entry && BROKEN.has(issue.kind)) flawed.add(keyOf(issue.type, issue.id, place(issue), entry.record));
}

const ourId = (id) => {
  const target = convertedById.get(id);
  const list = target && ourByKey.get(`${target.type}|${nameKey(target.record.name)}`);
  return list && (list.find((e) => e.book.title === target.record.category) || list[0]).record._id;
};
function carry(value) {
  if (typeof value === "string") {
    return value
      .replace(/<record-link\b[^>]*?recordlink="([^"]*)"[^>]*>([\s\S]*?)<\/record-link>/g, (all, attr, inner) => {
        const id = attr.match(HEX)?.[0];
        return id && convertedById.has(id) && !ourId(id) ? inner : all;
      })
      .replace(HEX, (id) => ourId(id) || id);
  }
  if (Array.isArray(value)) return value.map(carry);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, carry(v)]));
  return value;
}

// A button's code with its quotes as &#x27;: the rest of the content has '
let quotes = 0;
for (const e of data) {
  const text = JSON.stringify(e.record);
  if (!text.includes("&#x27;")) continue;
  const clean = JSON.parse(text.replace(/&#x27;/g, "'"));
  for (const k of Object.keys(e.record)) e.record[k] = clean[k];
  quotes++;
}

// A condition's value is in its link's name ("Clumsy 2"): the Apply buttons
// and afflictions read it there. Some links have it in their label only.
const CONDITIONS = /^(?:clumsy|doomed|drained|dying|enfeebled|frightened|sickened|slowed|stunned|stupefied|wounded)$/i;
let valued = 0;
const nameValues = (value) => {
  if (Array.isArray(value)) return value.map(nameValues);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, nameValues(v)]));
  if (typeof value !== "string" || !value.includes("<record-link")) return value;
  return value.replace(/(<record-link\b[^>]*?recordlink=")([^"]*)("[^>]*>)([\s\S]*?)(<\/record-link>)/g, (all, open, attr, mid, label, close) => {
    const name = attr.match(/&quot;name&quot;:&quot;([^&]*)&quot;,&quot;recordType&quot;:&quot;effects&quot;/)?.[1];
    const number = label.replace(/<[^>]+>/g, "").match(/\s(\d+)\s*$/)?.[1];
    if (!name || !number || !CONDITIONS.test(name)) return all;
    valued++;
    const next = attr
      .replace(`&quot;name&quot;:&quot;${name}&quot;`, `&quot;name&quot;:&quot;${name} ${number}&quot;`)
      .replace(/&quot;tooltip&quot;:&quot;[^&]*&quot;/, `&quot;tooltip&quot;:&quot;${name} ${number}&quot;`);
    return open + next + mid + label + close;
  });
};
for (const e of data) {
  const next = nameValues(e.record);
  for (const k of Object.keys(e.record)) e.record[k] = next[k];
}

// The tags choices look for ("sorcerer-bloodline") are traits in our records;
// the converted ones have them in otherTags, and Dark Archive's update lost its own
const tidied = { tags: 0, "spell levels": 0 };
const title = (tag) => tag.replace(/(^|-)([a-z])/g, (_, dash, c) => dash + c.toUpperCase());
const tag = (record, name) => {
  const d = record.data;
  if ((d.traits || []).some((t) => t.toLowerCase() === name.toLowerCase())) return;
  d.traits = [...(d.traits || []), title(name)];
  d.traitsList = [...(d.traitsList || []), { _id: crypto.randomUUID(), name: title(name), identified: true, data: {} }];
  tidied.tags++;
};
const asked = new Set([...JSON.stringify(data.map((e) => e.record)).matchAll(/\^([a-z]+(?:-[a-z]+)+)\$/g)].map((m) => m[1]));
const before = JSON.parse(fs.readFileSync(path.join(here, "out", "raw", "dark-archive.json"), "utf8"));
const lost = new Map(Object.values(before.templates).flat().concat(Object.values(before.own).flat()).filter((r) => r?.data?.traits).map((r) => [`${r.recordType}|${r.name}`, r.data.traits.filter((t) => /^(?:Psychic|Thaumaturge)-|-Multiclass-Archetype$/.test(t))]));
const spellRank = new Map(data.filter((e) => e.type === "spells").map((e) => [e.record._id, Number(e.record.data.level)]));
const spellNamed = new Map(data.filter((e) => e.type === "spells").map((e) => [e.record.name.toLowerCase(), Number(e.record.data.level)]));
for (const { book, type, record } of data) {
  for (const t of record.data?.otherTags || []) if (["features", "feats"].includes(type) && asked.has(t)) tag(record, t);
  if (book.slug === "dark-archive") for (const t of lost.get(`${type}|${record.name}`) || []) tag(record, t);
  // A creature's heightened spell keeps its own rank; its list is the rank it's cast at
  if (type === "npcs") for (const entry of record.data.spells || []) for (const [k, list] of Object.entries(entry.data || {})) {
    if (!/^spells\d+$/.test(k) || !Array.isArray(list)) continue;
    for (const spell of list) {
      const own = spellRank.get(spell._id) || spellNamed.get(spell.name.toLowerCase());
      if (own && own < Number(k.slice(6)) && Number(spell.data?.level) === Number(k.slice(6))) (spell.data.level = own), tidied["spell levels"]++;
    }
  }
}

// Printed facts our older records lack. Only empty fields the ruleset reads;
// what they imply for automation is for the review.
const FACTS = {
  npcs: ["languages", "languagesList", "saveBonus"],
  items: ["baseItem", "hands", "levelLabel", "propertyRunes", "isSpecific", "itemCategory", "spell"],
  feats: ["frequency"], features: ["frequency"], actions: ["frequency"],
};
const blank = (v) => v == null || v === "" || (typeof v === "object" && !Object.keys(v).length);
const added = {};
for (const { book, type, record } of data) {
  if (!FACTS[type]) continue;
  const from = (theirByKey.get(`${type}|${nameKey(record.name)}`) || []).find((c) => c.record.category === book.title);
  for (const field of from ? FACTS[type] : []) {
    if (!blank(record.data[field]) || blank(from.record.data[field])) continue;
    const value = carry(from.record.data[field]);
    if (field === "spell" && value === from.record.data[field]) continue; // a spell we lack
    record.data[field] = value;
    added[`${type}.${field}`] = (added[`${type}.${field}`] || 0) + 1;
  }
}

// Texts our records have blank: a record's own, or a creature's ability or gear
const said = (r) => (r?.data?.description || "").replace(/<[^>]+>/g, "").trim();
for (const { book, type, record } of data) {
  if (type === "effects") continue;
  const from = (theirByKey.get(`${type}|${nameKey(record.name)}`) || []).find((c) => c.record.category === book.title);
  if (!from) continue;
  const pairs = [[record, from.record]];
  if (type === "npcs") for (const list of ["actions", "inventory"]) for (const row of record.data[list] || []) pairs.push([row, (from.record.data[list] || []).find((r) => nameKey(r.name) === nameKey(row.name))]);
  for (const [mine, theirs] of pairs) {
    if (said(mine) || !said(theirs)) continue;
    mine.data.description = carry(theirs.data.description);
    added[`${type} texts`] = (added[`${type} texts`] || 0) + 1;
  }
}

// Paragraphs these records lost: put back where they were printed.
// What we have stays as it is.
const paragraphs = (html) => String(html || "").match(/<(?:p|ul|ol|table|h\d)\b[\s\S]*?<\/(?:p|ul|ol|table|h\d)>|<hr\s*\/?>/g) || [];
const wordsOf = (html) => String(html || "").replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").toLowerCase().match(/[a-z]{3,}/g) || [];
const restored = [];
const TEXT_LOST = /^(?:Reinforced Chassis|Bootstrap Respirator|Bravery Baldric .*|Celestial Staff|Colorful Coating \(Yellow\)|Corrosive Engravings|Dragon Rune Bracelet|Fortress Shield|Harrow Spellcards|Magnetic Shield|Maw of Hungry Shadows|Pactmaster's Grace|Powered Full Plate|Spectacles of Piercing Sight|Standard of the Primeval Howl|Storage|Tactician's Helm|Vaccine .*|Arboreal Staff|Whispering Staff|Zealot Staff|Purloining Cloak|Kindled Tome)$/;
for (const { book, type, record } of data) {
  if (type !== "items" && type !== "features" && type !== "feats") continue;
  if (!["treasure-vault", "guns-and-gears"].includes(book.slug) || !TEXT_LOST.test(record.name)) continue;
  const from = (theirByKey.get(`${type}|${nameKey(record.name)}`) || []).find((c) => c.record.category === book.title);
  if (!from) continue;
  // These lost pieces throughout
  if (/^(?:Purloining Cloak|Kindled Tome)$/.test(record.name)) {
    if (wordsOf(record.data.description).length < wordsOf(from.record.data.description).length * 0.8) {
      record.data.description = carry(from.record.data.description);
      restored.push(`${record.name}: whole`);
    }
    continue;
  }
  const mine = new Set(wordsOf(record.data.description));
  let at = 0, html = record.data.description || "";
  for (const part of paragraphs(carry(from.record.data.description))) {
    const w = wordsOf(part);
    if (w.length < 10 || w.filter((x) => mine.has(x)).length / w.length > 0.62) {
      // Ours has it: the next lost one goes after it
      const same = paragraphs(html).map((p) => [p, wordsOf(p).filter((x) => w.includes(x)).length / Math.max(1, wordsOf(p).length)]).sort((x, y) => y[1] - x[1])[0];
      if (w.length >= 3 && same?.[1] > 0.7) at = Math.max(at, html.indexOf(same[0]) + same[0].length);
      continue;
    }
    // After the Usage line that opens an item
    if (!at) at = html.match(/^\s*<p><strong>(?:Usage|Access)<\/strong>[\s\S]*?<\/p>/)?.[0].length || 0;
    html = html.slice(0, at) + part + html.slice(at);
    at += part.length;
    restored.push(`${record.name}: ${part.replace(/<[^>]+>/g, "").slice(0, 90)}`);
  }
  record.data.description = html;
}
if (restored.length) added["lost paragraphs"] = restored.length;
fs.writeFileSync(path.join(here, "out", "restored-text.json"), JSON.stringify(restored, null, 1));

// Granted copies that differ from the record they copy
const COPIED = ["description", "modifiers", "choices", "effects", "actions", "actionType", "toggleable", "predicateValue", "toggleOptions", "frequency", "traits", "traitsList"];
const same = (x, y) => JSON.stringify(x ?? null) === JSON.stringify(y ?? null);
for (const issue of runAudit(path.join(here, "dist")).issues.filter((i) => i.kind === "provided-stale-copy")) {
  const row = byId.get(issue.id)?.record.data.providesItems?.[Number(issue.path.split(".")[2])];
  const source = row && ourByKey.get(`${row.recordType}|${nameKey(row.name)}`)?.sort((a, b) => (a.book.group === "Legacy") - (b.book.group === "Legacy"))[0]?.record;
  for (const k of source ? COPIED : []) if (!same(row.data[k], source.data[k])) {
    if (source.data[k] === undefined) delete row.data[k];
    else row.data[k] = JSON.parse(JSON.stringify(source.data[k]));
    added["granted copies' fields"] = (added["granted copies' fields"] || 0) + 1;
  }
}

const fixed = [], left = [], done = new Set();
for (const issue of runAudit(path.join(here, "dist")).issues) {
  if (!BROKEN.has(issue.kind)) continue;
  const entry = byId.get(issue.id);
  if (!entry) continue;
  const at = place(issue);
  const key = keyOf(issue.type, issue.id, at, entry.record);
  if (done.has(key)) continue;
  done.add(key);
  const ours = slot(entry.record, at);
  const row = at.list && entry.record.data[at.list][at.index];
  const note = { book: entry.book.title, type: issue.type, name: entry.record.name, row: row?.name, field: at.field, kind: issue.kind, detail: issue.detail };
  const candidates = theirByKey.get(`${entry.type}|${nameKey(entry.record.name)}`) || [];
  const from = candidates.find((c) => c.record.category === entry.book.title) || candidates.find((c) => c.record.category.startsWith(entry.book.title)) || (candidates.length === 1 ? candidates[0] : null);
  let theirs = null, theirAt = at;
  if (from && at.list) {
    const index = (from.record.data[at.list] || []).findIndex((r) => nameKey(r.name) === nameKey(row.name));
    theirAt = { ...at, index };
    if (index >= 0) theirs = slot(from.record, theirAt);
  } else if (from) theirs = slot(from.record, at);
  const value = theirs?.[at.field];
  // Only a field, never the record, and only a clean one
  if (value == null || (typeof value === "string" && !value) || flawed.has(keyOf(issue.type, from.record._id, theirAt, from.record))) {
    left.push({ ...note, why: !from ? "not in the reference data" : value == null || value === "" ? "nothing there" : "broken there too" });
    continue;
  }
  // Rules, modifiers and choices may hold fixes made by hand: those go to the
  // review, one by one
  if (!TEXT.has(at.field) && !(issue.type === "spells" && SPELL.has(at.field))) {
    left.push({ ...note, why: "automation, for the review" });
    continue;
  }
  const next = carry(value);
  if (typeof next === "string" && !sameWords(ours[at.field], next)) {
    left.push({ ...note, why: "worded differently" });
    continue;
  }
  if (/NEEDS_RESOLUTION/.test(JSON.stringify(next))) {
    left.push({ ...note, why: "broken there too" });
    continue;
  }
  ours[at.field] = next;
  fixed.push(note);
}

if (!process.argv.includes("--dry-run")) {
  const files = new Map();
  for (const { book, type, record } of data) add(files, path.join(book.slug, `${type}.ndjson`), record);
  for (const [file, list] of files) fs.writeFileSync(path.join(here, "data", file), `${list.map((r) => JSON.stringify(r)).join("\n")}\n`);
}
fs.writeFileSync(path.join(here, "out", "repair.json"), JSON.stringify({ fixed, left }, null, 1));
const tally = (list, k) => Object.entries(list.reduce((o, x) => ({ ...o, [x[k]]: (o[x[k]] || 0) + 1 }), {})).sort((a, b) => b[1] - a[1]).map(([n, c]) => `${c} ${n}`).join(", ");
console.log(`${Object.entries(tidied).map(([k, n]) => `${n} ${k}`).join(", ")}\n${valued} condition links given their value\nFilled ${Object.entries(added).map(([k, n]) => `${n} ${k}`).join(", ") || "nothing"}\nQuotes in ${quotes} records\nRepaired ${fixed.length}: ${tally(fixed, "kind")}\nLeft ${left.length}: ${tally(left, "kind")}\n  why: ${tally(left, "why")}`);
