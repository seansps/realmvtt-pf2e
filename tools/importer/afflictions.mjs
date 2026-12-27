#!/usr/bin/env node
// Fills data.affliction, and adds its effect, on every record in data/ whose
// text has stages and no affliction yet, and corrects the stored ones, with the ruleset's own parser
// (tools/afflictions/parse.js). Descriptions don't change.
//   node tools/importer/afflictions.mjs [--dry-run]

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { loadData } from "./build-module.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const { getRecordAfflictions, isWritableAffliction, getAfflictionEffect, getAfflictionEffectDescription, getAfflictionEffectName } = createRequire(import.meta.url)("../afflictions/parse.js");

const data = loadData();
const effects = new Map();
for (const { book, type, record } of data) if (type === "effects") effects.set(`${book.slug}|${record.name}`, record).has(record.name) || effects.set(record.name, record);

const touched = new Set(), byHand = [];
let filled = 0, made = 0, corrected = 0;
for (const { book, type, record } of [...data]) {
  if (!["items", "actions", "spells", "npcs"].includes(type)) continue;
  for (const found of getRecordAfflictions({ ...record, recordType: type })) {
    const home = found.index === null ? record : record.data.actions[found.index];
    if (home.data.affliction) {
      // Already filled: the conditions and persistent damage its text gives
      let changed = false;
      found.affliction?.stages.forEach((stage, i) => {
        const mine = home.data.affliction.stages?.[i];
        if (!mine) return;
        const kept = (mine.conditions || []).filter((c) => !stage.conditions.some((n) => n.name.toLowerCase() === c.name.toLowerCase()));
        const next = { conditions: [...stage.conditions, ...kept], damage: /persistent/.test(stage.damage.join()) ? stage.damage : mine.damage };
        for (const k of ["conditions", "damage"]) if (JSON.stringify(mine[k]) !== JSON.stringify(next[k])) (mine[k] = next[k]), (changed = true);
      });
      if (changed) corrected++, touched.add(`${book.slug}/${type}`);
      continue;
    }
    if (!isWritableAffliction(found)) {
      byHand.push(`${book.title}: ${record.name}${found.index === null ? "" : ` (${found.name})`}: ${found.problems.join("; ")}`);
      continue;
    }
    const name = getAfflictionEffectName(found.affliction.name);
    let effect = effects.get(`${book.slug}|${name}`) || effects.get(name);
    if (!effect) {
      const made1 = getAfflictionEffect(found.affliction, { portrait: record.portrait || "", category: record.category, description: getAfflictionEffectDescription(home.data.description || "", found.affliction) });
      delete made1.campaignId;
      effect = { _id: crypto.createHash("sha1").update(`pf2e|affliction|${book.slug}|${name}`).digest("hex").slice(0, 24), ...made1 };
      if (type === "npcs" || /default-icons/.test(effect.portrait)) effect.portrait = "/icons/fantasy/default-icons/affliction.svg";
      effects.set(`${book.slug}|${name}`, effect);
      effects.set(name, effect);
      data.push({ book, type: "effects", record: effect });
      touched.add(`${book.slug}/effects`);
      made++;
    }
    home.data.affliction = { ...found.affliction, effectId: effect._id };
    touched.add(`${book.slug}/${type}`);
    filled++;
  }
}
if (!process.argv.includes("--dry-run")) {
  for (const key of touched) {
    const [slug, type] = key.split("/");
    const list = data.filter((e) => e.book.slug === slug && e.type === type).map((e) => JSON.stringify(e.record));
    fs.writeFileSync(path.join(here, "data", slug, `${type}.ndjson`), `${list.join("\n")}\n`);
  }
}
console.log(`${corrected} corrected, ${filled} afflictions filled, ${made} effects added; ${byHand.length} to do by hand${byHand.length ? `:\n  ${byHand.join("\n  ")}` : ""}`);
