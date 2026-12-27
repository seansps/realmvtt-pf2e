#!/usr/bin/env node
// Builds dist/ (not committed) from data/, for `modules push`.
//   node tools/importer/build-module.mjs
// Then audits it (audit.mjs) and exits 1 on a blocking defect.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ALL_BOOKS, GROUPS, LICENSE_CATEGORY, moduleCategory } from "./books.mjs";
import { LICENSE_JOURNAL_ID, licenseJournal } from "./license.mjs";
import { auditBuild, writeAudit } from "./audit.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const HEX = /(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])/g;
const COLLECTIONS = new Set(["npcs", "effects"]);

// Every record in data/, with its type and book
export function loadData(dir = path.join(here, "data")) {
  const all = [];
  for (const book of ALL_BOOKS) {
    const folder = path.join(dir, book.slug);
    if (!fs.existsSync(folder)) continue;
    for (const file of fs.readdirSync(folder).sort()) {
      const type = path.basename(file, ".ndjson");
      for (const line of fs.readFileSync(path.join(folder, file), "utf8").split("\n")) {
        if (line) all.push({ book, type, record: JSON.parse(line) });
      }
    }
  }
  return all;
}

const idsIn = (value) => JSON.stringify(value).match(HEX) || [];

// What a record can't do without, whatever book it is in: every effect it
// applies or names, and what its data (not its text) points at. The import
// brings these along; other links connect once their book is imported.
function requirements({ type, record }, byId, always) {
  const { _id, ...rest } = record;
  const needs = new Set();
  const add = (id, only) => {
    const target = byId.get(id);
    if (!target || id === _id || always.has(id) || (only && target.type !== only)) return;
    needs.add(id);
  };
  for (const id of idsIn(rest)) add(id, "effects");
  const walk = (value, key) => {
    if (typeof value === "string") {
      if (!/description/i.test(key) && !value.includes("<")) for (const id of value.match(HEX) || []) add(id);
    } else if (value && typeof value === "object") {
      for (const [k, v] of Object.entries(value)) walk(v, Array.isArray(value) ? key : k);
    }
  };
  if (type !== "npcs") walk(rest, "");
  return [...needs].sort();
}

export function build(all = loadData()) {
  const byId = new Map();
  for (const entry of all) {
    if (byId.has(entry.record._id)) throw new Error(`Two records have the id ${entry.record._id}`);
    byId.set(entry.record._id, entry);
  }
  const always = new Set(all.filter((e) => e.record._condition).map((e) => e.record._id));
  const files = new Map([["journals", [licenseJournal()]]]);
  for (const entry of all) {
    // `tabs` (which tabs show) is the sheet's own: it sets them when it opens,
    // and an upload refuses the field
    const { _condition, tabs, ...record } = entry.record;
    const requires = requirements(entry, byId, always);
    const file = COLLECTIONS.has(entry.type) ? entry.type : `records/${entry.type}`;
    if (!files.has(file)) files.set(file, []);
    files.get(file).push({ ...record, category: moduleCategory(entry.book), ...(requires.length ? { requires } : {}) });
  }
  const inGroup = (group) => ALL_BOOKS.filter((b) => b.group === group).map(moduleCategory);
  const manifest = {
    selectiveImport: true,
    groups: [{ label: "License", categories: [LICENSE_CATEGORY] }, ...GROUPS.map((label) => ({ label, categories: inGroup(label) }))],
    presets: [
      { label: "Core Rulebooks", groups: ["Core Rulebooks"] },
      { label: "All Remaster books", groups: GROUPS.filter((g) => g !== "Legacy") },
      { label: "Everything", all: true },
    ],
    alwaysImport: [LICENSE_JOURNAL_ID, ...[...always].sort()],
  };
  return { files, manifest };
}

export function writeBuild({ files, manifest }, dist = path.join(here, "dist")) {
  fs.rmSync(dist, { recursive: true, force: true });
  fs.mkdirSync(path.join(dist, "records"), { recursive: true });
  for (const [file, list] of files) fs.writeFileSync(path.join(dist, `${file}.ndjson`), `${list.map((r) => JSON.stringify(r)).join("\n")}\n`);
  fs.writeFileSync(path.join(dist, "folders.json"), "[]\n");
  fs.writeFileSync(path.join(dist, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const result = build();
  writeBuild(result);
  const audit = auditBuild(result);
  writeAudit(audit, path.join(here, "dist"));
  const counts = [...result.files].map(([file, list]) => `${path.basename(file)} ${list.length}`).join(", ");
  console.log(`dist/: ${counts}`);
  for (const c of audit.classes) if (c.count) console.log(`${c.blocking ? "BLOCKING" : "to do   "} ${c.count} ${c.what}${c.blocking ? `: ${c.examples.slice(0, 3).join("; ")}` : ""}`);
  if (audit.blocking) process.exit(1);
}
