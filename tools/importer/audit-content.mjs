#!/usr/bin/env node
// The content audit: runs the ruleset's own scripts over every record in
// dist/ and lists what doesn't work, by kind and book, in out/content-audit.json.
//   node tools/importer/audit-content.mjs [kind]      with a kind: its records
// The checks are the Starfinder importer's (audit.js), beside this repo.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

process.env.REFERENCE_GAME = "pf2e";
const here = path.dirname(fileURLToPath(import.meta.url));
const { runAudit } = await import(pathToFileURL(path.join(here, "..", "..", "..", "realmvtt-sf2e", "tools", "importer", "audit.js")).href);

// Starfinder's money, portraits, classes and folders, and what an import
// brings along (ours is decided in build-module.mjs)
const NOT_HERE = new Set([
  "requires-missing-cross-category-ref", "item-has-pf2e-coin-keys", "item-missing-credits-or-upb", "npc-non-empty-portrait",
  "non-catalog-portrait", "heritage-portrait-mismatch", "heritage-feature-portrait-mismatch", "ancestry-portrait-mismatch",
  "category-missing-prefix", "missing-sf2e-class", "missing-blacklight-serum", "missing-required-equip-effect-item",
  "activatable-use-btn-under-verified", "npc-heightened-fireballs-under-verified", "action-missing-actionCategory",
  "missing-core-condition", "trait-slug-mixed-format", "caster-sim-missing-record",
]);

export function contentAudit() {
  const issues = runAudit(path.join(here, "dist")).issues.filter((i) => !NOT_HERE.has(i.kind));
  return issues;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const issues = contentAudit();
  fs.writeFileSync(path.join(here, "out", "content-audit.json"), JSON.stringify(issues, null, 1));
  const kinds = new Map();
  for (const i of issues) kinds.set(i.kind, [...(kinds.get(i.kind) || []), i]);
  const only = process.argv[2];
  for (const [kind, list] of [...kinds].sort((a, b) => b[1].length - a[1].length)) {
    if (only && only !== kind) continue;
    console.log(`${list.length} ${kind}`);
    if (only) for (const i of list) console.log(`  ${JSON.stringify(i).slice(0, 300)}`);
  }
}
