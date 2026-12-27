#!/usr/bin/env node
// Compares each module's records with its campaign's (out/raw, from pull.mjs)
// and traces every link to the record it names. Writes out/diff.md and out/diff.json.
//   node tools/importer/diff.mjs

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOOKS } from "./books.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, "out");
const HEX = /(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])/g;
const SKIP = new Set(["_id", "_type", "moduleId", "campaignId", "sourceId", "ownerId", "createdAt", "updatedAt", "locked", "shared", "folderId", "moduleHash", "moduleHashes", "campaign", "owner"]);

// Publishing fills in an empty list the campaign's record leaves out
const isEmpty = (v) => v == null || (Array.isArray(v) && !v.length);

// Ids that aren't links: folders, where a copied record came from, and the
// rows of a proficiency list
const NOT_A_LINK = /(?:folderId|moduleId|sourceId)(?:\\*"|&quot;)\s*:\s*(?:\\*"|&quot;)$/;
const isListRow = (row, id) => (row.data?.proficiencies || []).some((p) => p._id === id);

// What differs between two records, as paths. Ids are compared as "an id":
// publishing gives every record a new one.
function changes(a, b, at = "", found = []) {
  if (typeof a === "string" && typeof b === "string") {
    if (a.replace(HEX, "ID") !== b.replace(HEX, "ID")) found.push([at, a, b]);
  } else if (a && b && typeof a === "object" && typeof b === "object" && Array.isArray(a) === Array.isArray(b)) {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!at && SKIP.has(key)) continue;
      changes(a[key], b[key], at ? `${at}.${key}` : key, found);
    }
  } else if (a !== b && !(isEmpty(a) && isEmpty(b))) found.push([at, a, b]);
  return found;
}

const raw = BOOKS.map((book) => JSON.parse(fs.readFileSync(path.join(out, "raw", `${book.slug}.json`), "utf8")));

// id -> where it leads: a template is its own root; the rest point at one
const templates = new Map();
const alias = new Map();
for (const r of raw) {
  for (const t of r.templates) {
    templates.set(t._id, { book: r.book, type: t._type, name: t.name });
    if (t.sourceId) alias.set(t.sourceId, t._id);
  }
  for (const i of r.imported) if (i.sourceId) alias.set(i._id, i.sourceId);
}
const rootOf = (id) => {
  for (let step = 0; step < 6; step++) {
    if (templates.has(id)) return id;
    if (!alias.has(id)) return null;
    id = alias.get(id);
  }
  return null;
};

const report = { books: {}, duplicates: [] };
const lines = ["# Module and campaign differences", ""];
const table = ["| Book | Records | Same | Differ | Module only | Campaign only | Links | To other books | Broken |", "|---|---|---|---|---|---|---|---|---|"];
const details = [];
const short = (v) => {
  const s = (v === undefined ? "(none)" : JSON.stringify(v)).replace(/\|/g, "\\|").replace(/\n/g, " ");
  return s.length > 160 ? `${s.slice(0, 157)}...` : s;
};

for (const r of raw) {
  const own = new Map(r.own.map((row) => [row._id, row]));
  const differ = [], moduleOnly = [], broken = [];
  let same = 0, links = 0, crossBook = 0;
  const matched = new Set();
  for (const t of r.templates) {
    const o = own.get(t.sourceId);
    if (!o) moduleOnly.push({ id: t._id, type: t._type, name: t.name });
    else {
      matched.add(o._id);
      const c = changes(t, o);
      if (c.length) differ.push({ id: t._id, type: t._type, name: t.name, moduleUpdated: t.updatedAt, campaignUpdated: o.updatedAt, changes: c });
      else same++;
    }
    const { _id, sourceId, moduleId, campaignId, ...body } = t;
    const text = JSON.stringify(body);
    for (const m of text.matchAll(HEX)) {
      if (NOT_A_LINK.test(text.slice(Math.max(0, m.index - 40), m.index)) || isListRow(t, m[0])) continue;
      const root = rootOf(m[0]);
      links++;
      if (!root) broken.push({ id: _id, type: t._type, name: t.name, target: m[0], context: text.slice(Math.max(0, m.index - 80), m.index + 60) });
      else if (templates.get(root).book !== r.book) crossBook++;
    }
  }
  const campaignOnly = r.campaignId ? r.own.filter((o) => !matched.has(o._id)).map((o) => ({ id: o._id, type: o._type, name: o.name })) : [];
  report.books[r.book] = { same, differ, moduleOnly, campaignOnly, links, crossBook, broken };
  table.push(`| ${r.book} | ${r.templates.length} | ${same} | ${differ.length} | ${moduleOnly.length} | ${campaignOnly.length} | ${links} | ${crossBook} | ${broken.length} |`);
  if (differ.length || (r.campaignId && moduleOnly.length) || campaignOnly.length) {
    details.push(`## ${r.book}`, "");
    for (const d of differ) {
      details.push(`- **${d.name}** (${d.type})`);
      for (const [at, a, b] of d.changes.slice(0, 6)) details.push(`  - \`${at}\`: module ${short(a)}; campaign ${short(b)}`);
      if (d.changes.length > 6) details.push(`  - and ${d.changes.length - 6} more`);
    }
    if (r.campaignId) for (const m of moduleOnly) details.push(`- Module only: ${m.name} (${m.type})`);
    for (const c of campaignOnly) details.push(`- Campaign only: ${c.name} (${c.type})`);
    details.push("");
  }
  if (broken.length) {
    details.push(`## ${r.book}: links to nothing`, "");
    for (const b of broken) details.push(`- ${b.name} (${b.type}): \`${b.target}\``);
    details.push("");
  }
}

// The same type and name in more than one module
const byName = new Map();
for (const r of raw) for (const t of r.templates) {
  const key = `${t._type}|${t.name}`;
  if (!byName.has(key)) byName.set(key, []);
  byName.get(key).push({ book: r.book, id: t._id, category: t.category, t });
}
for (const [key, list] of byName) {
  if (list.length < 2) continue;
  const identical = list.every((x) => !changes(x.t, list[0].t).filter(([at]) => at !== "category").length);
  report.duplicates.push({ key, identical, in: list.map(({ book, id, category }) => ({ book, id, category })) });
}
const categories = {};
for (const r of raw) for (const t of r.templates) {
  const c = (categories[r.book] ??= {});
  c[t.category || "(none)"] = (c[t.category || "(none)"] || 0) + 1;
}
report.categories = categories;

fs.writeFileSync(path.join(out, "diff.json"), JSON.stringify(report, null, 1));
fs.writeFileSync(path.join(out, "diff.md"), [...lines, ...table, "", ...details].join("\n"));
console.log(table.join("\n"));
console.log(`\nSame name and type more than once: ${report.duplicates.length} (${report.duplicates.filter((d) => d.identical).length} identical)`);
