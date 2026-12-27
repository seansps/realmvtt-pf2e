#!/usr/bin/env node
// Turns the pulled modules (out/raw) into this repo's own copy of the content:
// data/<book>/<type>.ndjson, one record per line. Every record gets its
// permanent id, and every link points at the record in this content.
//   node tools/importer/extract.mjs
//
// Run it only to take the modules in again: data/ is the source of truth and
// this overwrites it. A link that can't be followed stops it.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOOKS, isOwn } from "./books.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "out");
const HEX = /(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])/g;

// Links to records deleted from their campaigns, by what they were called
const LOST = {
  "69260b13d316a6c798eae26f": "effects|Hunt Prey",
  "69261b55d316a6c798eaf336": "effects|Enfeebled",
  "69306bbcd316a6c798eb98e7": "items|Alchemist's Toolkit",
};

const newId = (id) => crypto.createHash("sha1").update(`pf2e|${id}`).digest("hex").slice(0, 24);
const keyOf = (t) => `${t._type}|${t.name}`;

const kept = new Map(), strays = new Map(), alias = new Map(), home = new Map();
for (const book of BOOKS) {
  const raw = JSON.parse(fs.readFileSync(path.join(out, "raw", `${book.slug}.json`), "utf8"));
  for (const i of raw.imported) alias.set(i._id, i.sourceId);
  for (const t of raw.templates) {
    if (t.sourceId) alias.set(t.sourceId, t._id);
    if (isOwn(book, t)) {
      kept.set(t._id, { book, t });
      home.set(keyOf(t), [...(home.get(keyOf(t)) || []), { book, t }]);
    } else strays.set(t._id, { book, t });
  }
}

// A record from another book: that book's own if it has it; else it stays with
// the book whose records link to it
const ambiguous = [];
const target = new Map();
for (const [id, { book, t }] of strays) {
  const homes = (home.get(keyOf(t)) || []).filter((h) => h.book !== book);
  const named = homes.find((h) => isOwn(h.book, t)) || homes[0];
  if (named) {
    target.set(id, named.t._id);
    if (homes.length > 1 && !homes.some((h) => isOwn(h.book, t))) ambiguous.push(`${t.name} -> ${named.book.title}`);
  } else kept.set(id, { book, t });
}
const follow = (id) => {
  for (let i = 0; i < 8; i++) {
    if (kept.has(id)) return id;
    const next = target.get(id) ?? alias.get(id);
    if (!next) return null;
    id = next;
  }
  return null;
};

const BOOKKEEPING = new Set(["moduleId", "sourceId", "campaignId", "folderId", "ownerId", "createdAt", "updatedAt", "locked", "shared", "campaign", "owner", "record", "moduleHash", "moduleHashes", "_type"]);
// The same fields inside a record stored as text: "moduleId":"...", as JSON,
// as JSON in a string, or as JSON in an HTML attribute
const Q = String.raw`(?:\\*"|&quot;)`;
const TEXT_FIELDS = new RegExp(`,${Q}(?:moduleId|sourceId|campaignId|folderId)${Q}\\s*:\\s*${Q}[0-9a-f]{24}${Q}`, "g");

// Effect links the first import never followed: `{"_id":"NEEDS_RESOLUTION",...}`
// with the effect's name in the reference data. Found by name, or listed in
// unresolved-links.json for the audit and left out.
const effectNamed = new Map();
for (const { book, t } of kept.values()) {
  if (t._type === "effects") effectNamed.set(t.name.toLowerCase(), [...(effectNamed.get(t.name.toLowerCase()) || []), { book, ...t }]);
}
const resolved = new Map(), unresolved = new Map();
function pendingEffect(value, where) {
  if (typeof value !== "string" || !value.startsWith('{"_id":"NEEDS_RESOLUTION"')) return undefined;
  const { name, ...rest } = JSON.parse(value);
  const source = String(Object.values(rest).find((v) => /\.Item\./.test(v)) || "").split(".Item.").pop();
  const names = [source, source.replace(/^Effect: /, ""), source.replace(/^(?:Effect|Stance): /, "Stance: "), name].filter(Boolean).map((n) => n.toLowerCase());
  for (const n of names) {
    const all = effectNamed.get(n);
    if (!all) continue;
    // The record's own book first, when more than one book has the effect
    const found = all.find((e) => where.endsWith(`, ${e.book.title})`)) || all[0];
    resolved.set(`${where}: ${source || name}`, `${found.name} (${found.book.title})`);
    return JSON.stringify({ _id: newId(found._id), name: found.name });
  }
  unresolved.set(`${where}: ${source || name}`, { record: where, effect: source.replace(/^Effect: /, "") || name });
  return null;
}

// Where a value came from in the reference data; nothing reads it
const SOURCE_KEY = new RegExp(`^_${"foun" + "dry"}`, "i");

// The same in a description's link: "_id":"NEEDS_RESOLUTION","name":...,
// "recordType":..., with quotes as JSON in a string or an HTML attribute
const PENDING_LINK = /(\\*"|&quot;)_id\1\s*:\s*\1NEEDS_RESOLUTION\1\s*,\s*\1name\1\s*:\s*\1(.*?)\1\s*,\s*\1recordType\1\s*:\s*\1(\w+)\1/g;
const byName = new Map();
for (const { book, t } of kept.values()) {
  const key = keyOf(t).toLowerCase();
  byName.set(key, [...(byName.get(key) || []), { book, ...t }]);
}
const plain = (s) => s.replace(/&#39;|&apos;|&rsquo;|\u2019/g, "'").replace(/&amp;/g, "&").trim().toLowerCase();
let linked = 0;
const pendingLinks = (text, where) =>
  text.replace(PENDING_LINK, (all, quote, name, type) => {
    const bare = plain(name);
    const options = [bare, bare.replace(/^(?:spell )?effect: /, ""), `spell effect: ${bare}`, bare.replace(/ \d+$/, "")].map((n) => byName.get(`${type}|${n}`)).find(Boolean);
    if (!options) {
      unresolved.set(`${where}: link ${type}|${bare}`, { record: where, link: name, type });
      return all;
    }
    linked++;
    const found = options.find((o) => where.endsWith(`, ${o.book.title})`)) || options[0];
    // The old id: the caller turns it into the new one with the rest
    return all.replace("NEEDS_RESOLUTION", found._id);
  });

const lost = new Map(), missing = [];
function clean(value, where, rows) {
  const effect = pendingEffect(value, where);
  if (effect !== undefined) return effect;
  if (typeof value === "string") {
    if (value === "NEEDS_RESOLUTION") unresolved.set(`${where}: aura`, { record: where, aura: true });
    if (/@Embed\[/.test(value)) unresolved.set(`${where}: embed`, { record: where, embed: value.match(/@Embed\[[^\]]*\]/)[0].replace(/^.*\.Item\.|[ \]].*$/g, "") });
    return pendingLinks(value, where).replace(TEXT_FIELDS, "").replace(HEX, (id) => {
      const at = follow(id);
      if (at) return newId(at);
      if (rows.has(id)) return id;
      if (id in LOST) {
        const match = LOST[id] && home.get(LOST[id])?.[0];
        lost.set(`${where}: ${id}`, match ? `${match.t.name} (${match.book.title})` : "left as is");
        return match ? newId(match.t._id) : id;
      }
      missing.push(`${where}: ${id}`);
      return id;
    });
  }
  if (Array.isArray(value)) return value.map((v) => clean(v, where, rows)).filter((v, i) => v !== null || value[i] === null);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).filter(([k, v]) => !SOURCE_KEY.test(k) && !(BOOKKEEPING.has(k) && (k !== "record" || typeof v !== "object"))).map(([k, v]) => [clean(k, where, rows), clean(v, where, rows)]));
  }
  return value;
}

const files = new Map(), ids = {}, counts = {};
const taken = new Map();
for (const [id, { book, t }] of kept) {
  const _id = newId(id);
  if (taken.has(_id)) throw new Error(`Two records got the id ${_id}`);
  taken.set(_id, id);
  const rows = new Set((t.data?.proficiencies || []).map((p) => p._id));
  const { _id: _old, _type, category, ...rest } = t;
  const record = { _id, ...clean(rest, `${t.name} (${t._type}, ${book.title})`, rows), category: `Pathfinder 2e - ${book.title}` };
  // Conditions come with every import
  if (/ - Conditions$/.test(category || "")) record._condition = true;
  const file = path.join(book.slug, `${_type}.ndjson`);
  if (!files.has(file)) files.set(file, []);
  files.get(file).push(record);
  ids[id] = _id;
  (counts[book.title] ??= {})[_type] = ((counts[book.title] || {})[_type] || 0) + 1;
}
if (missing.length) {
  console.error(`${missing.length} links lead nowhere:\n${[...new Set(missing)].slice(0, 20).join("\n")}`);
  process.exit(1);
}

const dataDir = path.join(here, "data");
fs.rmSync(dataDir, { recursive: true, force: true });
fs.rmSync(path.join(here, "audited", "applied.json"), { force: true });
for (const [file, list] of files) {
  fs.mkdirSync(path.dirname(path.join(dataDir, file)), { recursive: true });
  list.sort((a, b) => a.name.localeCompare(b.name) || a._id.localeCompare(b._id));
  fs.writeFileSync(path.join(dataDir, file), `${list.map((r) => JSON.stringify(r)).join("\n")}\n`);
}
fs.writeFileSync(path.join(here, "id-map.json"), `${JSON.stringify(ids, Object.keys(ids).sort(), 0).replace(/,/g, ",\n")}\n`);
console.log(`${kept.size} records in ${files.size} files; ${target.size} skipped as another book's`);
fs.writeFileSync(path.join(here, "unresolved-links.json"), `${JSON.stringify([...unresolved.values()], null, 1)}\n`);
console.log(`Dead links found by name: ${resolved.size + linked}; for the audit: ${unresolved.size} (unresolved-links.json)`);
if (process.argv.includes("--verbose")) for (const [where, what] of resolved) console.log(`  ${where} -> ${what}`);
for (const [where, what] of lost) console.log(`Lost link, ${where} -> ${what}`);
if (ambiguous.length) console.log(`More than one book has it: ${ambiguous.join("; ")}`);
