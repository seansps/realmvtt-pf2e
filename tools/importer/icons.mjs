#!/usr/bin/env node
// Gives records their icons, in data/. Run after take-in.mjs, or on its own:
//   node tools/importer/icons.mjs
//
// icons.json has the icons picked by eye, by book and "<type>|<name>". The
// rest follow what every book here does: a feat has the shared book, an action
// its cost, a creature, hazard, vehicle, heritage, ancestry or background its
// type's symbol. An icon a record already has is left alone.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const picked = JSON.parse(fs.readFileSync(path.join(here, "icons.json"), "utf8"));
const DEFAULTS = "/icons/fantasy/default-icons";
const COST = { oneAction: "OneAction", twoActions: "TwoActions", threeActions: "ThreeActions", reaction: "Reaction", free: "FreeAction", passive: "Passive" };

function shared(type, { data = {} }) {
  if (type === "feats") return "/icons/fantasy/sundries/books/book-red-exclamation.webp";
  if (type === "actions") {
    const kind = data.actionType === "passive" ? "passive" : String(data.actions || "");
    return COST[kind] ? `/icons/fantasy/actions/${COST[kind]}.webp` : null;
  }
  if (type === "npcs") return `${DEFAULTS}/${["hazard", "vehicle"].includes(data.type) ? data.type : "npc"}.svg`;
  if (["heritage", "ancestry"].includes(type)) return `${DEFAULTS}/${type}.svg`;
  if (type === "backgrounds") return `${DEFAULTS}/background.svg`;
  return null;
}
const isGeneric = (icon) => !icon || /\/default-icons\/(?:feats\.webp|action\.svg|npc\.svg)$/.test(icon);

// An effect has its item's icon
const itemIcon = (slug, name) => {
  const icons = picked[slug] || {};
  const base = name.replace(/^(?:Effect|Aura|Light|Item Effect): /, "").replace(/ \((?:In the Aura|Ally|\d+ ft)\)$/, "").replace(/ - (?:Armor|Weapon)$/, "");
  return icons[`items|${base}`] || icons[`items|${base} (Lesser)`] || icons[`items|${base} (Moderate)`] || icons[`items|${base.replace(/ \([^)]*\)$/, "")}`];
};

const used = new Set();
let set = 0;
for (const slug of fs.readdirSync(path.join(here, "data"))) {
  for (const name of fs.readdirSync(path.join(here, "data", slug))) {
    const type = path.basename(name, ".ndjson");
    const file = path.join(here, "data", slug, name);
    let changed = false;
    const lines = fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((line) => {
      const record = JSON.parse(line);
      const key = `${type}|${record.name}`;
      const pick = picked[slug]?.[key];
      if (pick) used.add(`${slug}|${key}`);
      const icon = pick || (type === "effects" && itemIcon(slug, record.name)) || (isGeneric(record.portrait) ? shared(type, record) : null);
      if (!icon || icon === record.portrait) return line;
      record.portrait = icon;
      changed = true;
      set++;
      return JSON.stringify(record);
    });
    if (changed) fs.writeFileSync(file, `${lines.join("\n")}\n`);
  }
}
const stale = Object.entries(picked).flatMap(([slug, icons]) => Object.keys(icons).map((k) => `${slug}|${k}`)).filter((k) => !used.has(k));
console.log(`${set} icons set; ${stale.length} picks match no record${stale.length ? `: ${stale.slice(0, 5).join("; ")}` : ""}`);
