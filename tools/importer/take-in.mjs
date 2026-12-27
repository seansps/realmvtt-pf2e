#!/usr/bin/env node
// Adds the converted reference data (out/converted) to data/. Run once, right
// after extract.mjs:
//   node tools/importer/extract.mjs && node tools/importer/take-in.mjs
//
// What we already have is never replaced. A record we have, in any book, is
// skipped and links to it point at ours. What it does:
//   1. New books (REFERENCE_BOOKS): their records.
//   2. Records an existing book lacks, only when something taken in needs them.
//   3. Treasure Vault: fills in what ours lack (stats, modifiers, effects,
//      links in the text). Our wording stays.
//   4. Dark Archive: a record the Remaster reworded takes the Remaster's
//      version; one whose text is the same stays ours.
// out/take-in.json lists every record touched and why.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOOKS, REFERENCE_BOOKS, moduleCategory } from "./books.mjs";
import { loadData } from "./build-module.mjs";
import { loadConverted, nameKey } from "./compare-reference.mjs";
import { linkText } from "./link-text.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const HEX = /(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])/g;
const allBooks = new Map([...BOOKS, ...REFERENCE_BOOKS].map((b) => [b.title, b]));
const NEW = new Set(REFERENCE_BOOKS.map((b) => b.title));
const LEGACY = new Set([...BOOKS, ...REFERENCE_BOOKS].filter((b) => b.group === "Legacy").map((b) => b.title));
const newId = (id) => crypto.createHash("sha1").update(`pf2e|ref|${id}`).digest("hex").slice(0, 24);
const isEmpty = (v) => v == null || v === "" || v === 0 || (Array.isArray(v) ? !v.length : typeof v === "object" && !Object.keys(v).length);
const report = { taken: [], skipped: [], filled: [], numbers: [], reworded: [], unlinked: [] };

// The same item under two names
const SAME = {
  "Treasure Vault|items|Windlass Bola": "Windlass Bolas",
  "Treasure Vault|items|Wyrm's Wingspan": "Wyrm's Wingspan (Wyrm on the Wing)",
  "Treasure Vault|items|Wyrm's Wingspan (Greater)": "Wyrm's Wingspan (Greater Wyrm on the Wing)",
  "Treasure Vault|items|Wyrm's Wingspan (Major)": "Wyrm's Wingspan (Major Wyrm on the Wing)",
  "Dark Archive|feats|Exude Demonic Corruption": "Exude Abyssal Corruption",
  "Dark Archive|npcs|Thalassophobia Pool": "Thalassophobic Pool",
};

const ours = loadData().map((e) => ({ ...e, title: e.book.title }));
const byKey = new Map();
for (const entry of ours) {
  const key = `${entry.type}|${nameKey(entry.record.name)}`;
  byKey.set(key, [...(byKey.get(key) || []), entry]);
}
const converted = loadConverted().map((e) => ({ ...e, title: e.record.category.replace(/ \(First Printing\)$/, ""), first: /First Printing/.test(e.record.category) }));
const byConvertedId = new Map(converted.map((e) => [e.record._id, e]));

// Which of our records each converted one is
const match = new Map();
for (const entry of converted) {
  const alias = SAME[`${entry.title}|${entry.type}|${entry.record.name}`];
  const found = byKey.get(`${entry.type}|${nameKey(alias || entry.record.name)}`) || [];
  // A new Remaster book's creature isn't a duplicate of a Legacy book's
  const usable = NEW.has(entry.title) && !LEGACY.has(entry.title) ? found.filter((f) => !LEGACY.has(f.title)) : found;
  const best = usable.find((f) => f.title === entry.title) || usable[0];
  if (best) match.set(entry.record._id, best);
}

// --- What to take: the new books, then whatever those need ---
const take = new Map();
const want = (entry, why) => {
  if (take.has(entry.record._id) || match.has(entry.record._id)) return;
  take.set(entry.record._id, { entry, why });
};
const names = new Map();
for (const entry of converted) {
  if (!NEW.has(entry.title)) continue;
  if (match.has(entry.record._id)) {
    report.skipped.push({ book: entry.title, type: entry.type, name: entry.record.name, have: match.get(entry.record._id).title });
    continue;
  }
  // Two printings of one thing among the new books: the first one listed stays
  const key = `${entry.type}|${nameKey(entry.record.name)}`;
  const twin = names.get(key);
  if (twin && LEGACY.has(entry.title) === LEGACY.has(twin.title) && twin.title !== entry.title) {
    match.set(entry.record._id, twin);
    report.skipped.push({ book: entry.title, type: entry.type, name: entry.record.name, have: twin.title });
    continue;
  }
  names.set(key, entry);
  want(entry, "new book");
}
for (const entry of converted) {
  if (entry.first) continue;
  if (entry.title === "Treasure Vault" && (entry.type === "effects" || entry.type === "actions")) want(entry, "Treasure Vault's own");
  if (entry.title === "Dark Archive") want(entry, "new in the Remaster");
}
// Our Treasure Vault has one record for each of these; the reference data one per choice
for (const [id, { entry }] of take) if (entry.title === "Treasure Vault" && entry.type === "items") take.delete(id);

const idOf = (id) => {
  const ourMatch = match.get(id);
  if (ourMatch) return ourMatch.first !== undefined && take.has(ourMatch.record._id) ? newId(ourMatch.record._id) : ourMatch.record._id;
  return take.has(id) ? newId(id) : null;
};

// Turns a converted value's ids into this module's. Something a record can't
// do without is taken in too; a link to anything else becomes plain text.
function carry(value, where) {
  if (typeof value === "string") {
    let text = value.replace(/<record-link\b[^>]*?recordlink="([^"]*)"[^>]*>([\s\S]*?)<\/record-link>/g, (all, attr, inner) => {
      const id = attr.match(HEX)?.[0];
      const target = id && byConvertedId.get(id);
      if (!target || idOf(id)) return all;
      if (target.type === "effects" && !target.first) {
        want(target, `needed by ${where}`);
        return all;
      }
      report.unlinked.push(`${where}: ${target.record.name} (${target.type}, ${target.record.category})`);
      return inner;
    });
    return text.replace(HEX, (id) => {
      const target = byConvertedId.get(id);
      if (!target) return id;
      if (!idOf(id)) {
        if (target.first) return id;
        want(target, `needed by ${where}`);
      }
      return idOf(id);
    });
  }
  if (Array.isArray(value)) return value.map((v) => carry(v, where));
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, carry(v, where)]));
  return value;
}
const DROP = new Set(["requires", "locked", "shared"]);
const PRINTED_TITLE = { "Treasure Vault": "Pathfinder Treasure Vault (Remastered)", "Dark Archive": "Pathfinder Dark Archive (Remastered)" };
const LICENSE = { ORC: { license: "ORC", remaster: true }, OGL: { license: "OGL", remaster: false } };
const carryRecord = ({ record, type, title }) => {
  const out = {};
  for (const [k, v] of Object.entries(record)) if (!DROP.has(k)) out[k] = k === "_id" || k === "name" ? v : carry(v, `${record.name} (${type}, ${title})`);
  out._id = idOf(record._id);
  out.category = moduleCategory({ title });
  if (out.data) out.data.publication = { ...LICENSE[LEGACY.has(title) ? "OGL" : "ORC"], title: PRINTED_TITLE[title] || `Pathfinder ${title}` };
  return out;
};

// --- Treasure Vault: fill in what ours lack ---
const FIELDS_BY_TYPE = new Map();
for (const e of ours) if (e.type === "items" && e.title === "GM Core" && e.record.fields && !FIELDS_BY_TYPE.has(e.record.data.type)) FIELDS_BY_TYPE.set(e.record.data.type, e.record.fields);
const STATS = ["level", "price", "bulk", "usage", "damage", "splashDamage", "range", "reload", "expend", "hands", "group", "acBonus", "dexCap", "checkPenalty", "speedPenalty", "strength", "hardness", "hp", "runes", "potency", "striking", "resilient", "reinforcing", "propertyRunes", "spellLevel", "apexAttribute", "handwraps", "baseItem", "isSpecific", "stowing"];
const AUTOMATION = ["modifiers", "equipEffect", "affliction", "auraEffect", "choices", "flags", "toggleable", "toggleOptions", "predicateValue", "providesItems", "conditionalGrants", "proficiencies", "hasUseBtn", "otherTags"];
// Key order and "4" against 4 don't matter
const canon = (v) => (Array.isArray(v) ? v.map(canon) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, canon(v[k])])) : String(v));
const same = (a, b) => JSON.stringify(canon(a)) === JSON.stringify(canon(b));
const covers = (a, b) => a && b && typeof a === "object" && !Array.isArray(a) && Object.entries(b).every(([k, v]) => k in a && same(a[k], v));
function fill(entry, from) {
  const { record } = entry;
  const where = `${record.name} (${entry.type}, ${entry.title})`;
  const data = record.data, theirs = carry(from.record.data, where), did = [];
  if (entry.type === "items" && theirs.type !== data.type && ["weapon", "armor", "shield", "backpack", "consumable"].includes(theirs.type)) {
    report.numbers.push({ record: record.name, field: "type", was: data.type, now: theirs.type });
    data.type = theirs.type;
    if (["weapon", "armor", "consumable"].includes(theirs.type)) data.itemCategory = theirs.itemCategory;
    if (FIELDS_BY_TYPE.has(theirs.type)) record.fields = { ...FIELDS_BY_TYPE.get(theirs.type) };
    if (theirs.type === "consumable") Object.assign(data, { uses: theirs.uses, count: theirs.count });
  }
  for (const field of STATS) {
    if (isEmpty(theirs[field]) || same(data[field], theirs[field])) continue;
    // Ours says as much and more
    if (covers(data[field], theirs[field])) continue;
    if (field === "bulk" && !theirs.bulk.value && !theirs.bulk.capacity) continue;
    // How an item is worn or held matters for gear with statistics; elsewhere
    // our own wording stays unless it ran on into the description
    if (field === "usage" && data.usage && data.usage.length < 80 && !["weapon", "armor", "shield"].includes(data.type) && data.usage !== "worn") continue;
    const zeroPrice = field === "price" && !Object.values(data.price?.value || {}).some(Boolean);
    if (isEmpty(data[field]) || zeroPrice) did.push(field);
    else if (typeof data[field] === "object" && !Array.isArray(data[field]) && Object.entries(data[field]).every(([k, v]) => same(v, theirs[field][k]))) did.push(field);
    else report.numbers.push({ record: record.name, field, was: data[field], now: theirs[field] });
    data[field] = theirs[field];
  }
  const missing = (theirs.traits || []).filter((t) => !(data.traits || []).includes(t));
  if (missing.length) {
    did.push(`traits ${missing.join(", ")}`);
    data.traits = [...(data.traits || []), ...missing];
    data.traitsList = [...(data.traitsList || []), ...theirs.traitsList.filter((t) => missing.includes(t.name))];
  }
  for (const field of AUTOMATION) if (isEmpty(data[field]) && !isEmpty(theirs[field])) {
    data[field] = theirs[field];
    did.push(field);
  }
  const linked = linkText(data.description || "", theirs.description || "");
  if (linked.added) {
    data.description = linked.html;
    did.push(`${linked.added} links`);
  }
  if (did.length) report.filled.push({ record: record.name, type: entry.type, did, notFound: linked.missed });
}

// --- Dark Archive: the Remaster's wording where it changed ---
// The text and the printed statistics become the Remaster's. Our automation
// was checked by hand against the first printing, so it stays, and the content
// audit goes over each of these again.
const PRINTED = ["description", "level", "levelLabel", "traits", "traitsList", "prerequisites", "actionType", "actions", "frequency", "trigger", "requirements", "price", "bulk", "usage", "castingTime", "time", "range", "area", "target", "duration", "defense", "defenses", "rarity", "heightening", "overlays", "damage"];
const remastered = new Map();
function remaster(entry, next) {
  const now = {};
  // A stat block's actions are a list, not a cost
  for (const k of PRINTED) if (next.data?.[k] !== undefined && !(k === "actions" && (entry.type === "npcs" || Array.isArray(entry.record.data.actions)))) now[k] = next.data[k];
  if (entry.type === "class" || entry.type === "npcs") for (const k of Object.keys(now)) if (k !== "description") delete now[k];
  // Our tags are traits too ("Psychic-Conscious-Mind"): the choices look for them
  if (now.traits) {
    const tags = (entry.record.data.traits || []).filter((t) => /^(?:Psychic|Thaumaturge)-|-Multiclass-Archetype$/.test(t));
    now.traits = [...now.traits, ...tags];
    now.traitsList = [...now.traitsList, ...(entry.record.data.traitsList || []).filter((t) => tags.includes(t.name))];
  }
  Object.assign(entry.record.data, now, { publication: next.data.publication });
  remastered.set(`${entry.type}|${entry.record.name}`, now);
}
// Copies of those records inside others (a class's features, granted feats)
function refreshCopies(value, top) {
  if (Array.isArray(value)) for (const v of value) refreshCopies(v, false);
  else if (value && typeof value === "object") {
    // Other books have abilities with the same names ("Dragon Breath")
    const fromBook = /Dark Archive/.test(`${value.category || ""}${value.data?.publication?.title || ""}`);
    const now = !top && fromBook && value.data && remastered.get(`${value.recordType}|${value.name}`);
    // A class gives a feature its own level
    if (now) for (const [k, v] of Object.entries(now)) if (k !== "level" && k !== "levelLabel") value.data[k] = v;
    for (const v of Object.values(value)) refreshCopies(v, false);
  }
}
const words = (html) => String(html || "").replace(/<[^>]+>/g, " ").replace(/&[a-z#0-9]+;/gi, " ").toLowerCase().replace(/[^a-z0-9]+/g, "");
const textOf = (r) => words(r.description ?? r.data?.description);
const changed = [];
for (const [id, entry] of match) {
  const from = byConvertedId.get(id);
  if (entry.title === "Treasure Vault" && from.title === "Treasure Vault" && entry.record.data) changed.push([entry, from, "fill"]);
  if (entry.title === "Dark Archive" && from.title === "Dark Archive" && !from.first && entry.type !== "effects") changed.push([entry, from, "remaster"]);
}
for (const [entry, from, how] of changed) {
  if (how === "fill") fill(entry, from);
  else if (textOf(entry.record) === textOf(from.record)) {
    if (entry.record.data?.publication) entry.record.data.publication = { ...LICENSE.ORC, title: PRINTED_TITLE["Dark Archive"] };
  } else {
    report.reworded.push({ type: entry.type, name: entry.record.name, was: textOf(entry.record).length, now: textOf(from.record).length });
    if (process.argv.includes("--no-remaster")) continue;
    remaster(entry, carryRecord(from));
  }
}

for (const entry of ours) if (entry.title === "Dark Archive") refreshCopies(entry.record, true);

// Carrying a record may ask for more, so go until nothing new turns up
const records = new Map();
for (let size = -1; size !== take.size; ) {
  size = take.size;
  for (const [id, { entry, why }] of take) {
    if (records.has(id)) continue;
    records.set(id, { type: entry.type, title: entry.title, record: carryRecord(entry) });
    report.taken.push({ book: entry.title, type: entry.type, name: entry.record.name, why });
  }
}

const dataDir = path.join(here, "data");
const files = new Map();
const push = (title, type, record) => {
  const file = path.join(allBooks.get(title).slug, `${type}.ndjson`);
  if (!files.has(file)) files.set(file, []);
  files.get(file).push(record);
};
for (const e of ours) push(e.title, e.type, e.record);
for (const r of records.values()) push(r.title, r.type, r.record);
if (!process.argv.includes("--dry-run")) {
  for (const [file, list] of files) {
    fs.mkdirSync(path.dirname(path.join(dataDir, file)), { recursive: true });
    list.sort((a, b) => a.name.localeCompare(b.name) || a._id.localeCompare(b._id));
    fs.writeFileSync(path.join(dataDir, file), `${list.map((r) => JSON.stringify(r)).join("\n")}\n`);
  }
}
fs.writeFileSync(path.join(here, "out", "take-in.json"), JSON.stringify(report, null, 1));
const tally = (list, key) => Object.entries(list.reduce((o, x) => ({ ...o, [x[key]]: (o[x[key]] || 0) + 1 }), {})).map(([k, n]) => `${k} ${n}`).join(", ");
console.log(`Taken in ${report.taken.length}: ${tally(report.taken, "book")}`);
console.log(`Skipped, we have it: ${report.skipped.length}: ${tally(report.skipped, "book")}`);
console.log(`Treasure Vault: ${report.filled.length} filled in; ${report.numbers.length} values corrected (${tally(report.numbers, "field")})`);
console.log(`Dark Archive: ${report.reworded.length} reworded by the Remaster (${tally(report.reworded, "type")})`);
console.log(`Links left as text: ${report.unlinked.length}`);
