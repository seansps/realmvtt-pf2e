#!/usr/bin/env node
// Matches the converted reference data (out/converted) with data/: what each
// book lacks, what only we have, and which names differ. Reads only.
//   node tools/importer/compare-reference.mjs      (writes out/reference.json)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOOKS } from "./books.mjs";
import { loadData } from "./build-module.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));

// A name's words in any order, without the reference data's "Effect: " prefix:
// "Aged Arbor Wine" and "Arbor Wine (Aged)" are the same item
export const nameKey = (name) =>
  name
    .normalize("NFKD")
    .toLowerCase()
    .replace(/^effect: /, "")
    .replace(/[’']/g, "")
    // "Wand of Mercy (4th-Rank Spell)" and "Wand of Mercy (4th-rank)"
    .replace(/\b(\d)(?:st|nd|rd|th)[ -]rank(?: spell)?\b/g, "rank$1")
    .replace(/[^a-z0-9+]+/g, " ")
    .trim()
    .split(" ")
    .filter((w) => !["the", "of", "a", "an"].includes(w))
    .sort()
    .join(" ");

export function loadConverted(dir = path.join(here, "out", "converted")) {
  const all = [];
  for (const file of ["effects", "npcs", ...fs.readdirSync(path.join(dir, "records")).map((f) => `records/${path.basename(f, ".ndjson")}`)]) {
    for (const line of fs.readFileSync(path.join(dir, `${file}.ndjson`), "utf8").split("\n")) {
      if (line) all.push({ type: path.basename(file), record: JSON.parse(line) });
    }
  }
  return all;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const ours = new Map();
  const add = (map, key, value) => map.set(key, [...(map.get(key) || []), value]);
  for (const { book, type, record } of loadData()) add(ours, `${type}|${nameKey(record.name)}`, { book: book.title, id: record._id, name: record.name });
  const titles = new Set(BOOKS.map((b) => b.title));
  const out = {};
  const seen = new Set();
  for (const { type, record } of loadConverted()) {
    const title = record.category;
    const b = (out[title] ??= { have: {}, gaps: {}, elsewhere: {}, only: {} });
    const key = `${type}|${nameKey(record.name)}`;
    const found = ours.get(key) || [];
    if (found.some((f) => f.book === title)) {
      b.have[type] = (b.have[type] || 0) + 1;
      seen.add(`${title}|${key}`);
    } else if (found.length) (b.elsewhere[type] ??= []).push(`${record.name} [${found.map((f) => f.book).join(", ")}]`);
    else (b.gaps[type] ??= []).push(record.name);
  }
  for (const [key, list] of ours) for (const o of list) {
    if (titles.has(o.book) && !seen.has(`${o.book}|${key}`)) ((out[o.book] ??= { have: {}, gaps: {}, elsewhere: {}, only: {} }).only[key.split("|")[0]] ??= []).push(o.name);
  }
  fs.writeFileSync(path.join(here, "out", "reference.json"), JSON.stringify(out, null, 1));
  const n = (o) => Object.entries(o).map(([t, v]) => `${t} ${Array.isArray(v) ? v.length : v}`).join(", ") || "-";
  for (const [title, b] of Object.entries(out).sort()) console.log(`${title}\n  have ${n(b.have)}\n  new  ${n(b.gaps)}\n  in another book ${n(b.elsewhere)}\n  only ours ${n(b.only)}`);
}
