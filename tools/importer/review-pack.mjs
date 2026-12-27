#!/usr/bin/env node
// Writes a book's records as compact text for a reviewer, in
// out/review/<slug>/NN-<type>.md, about 200 KB each:
//   node tools/importer/review-pack.mjs <slug> [...]     (after a build)
// Each record: its fields, its text with links and buttons marked, its
// automation, what the content audit says ("AUDIT") and what the converted
// reference data has that ours lacks ("CONVERTED"). REVIEW.md explains.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadData } from "./build-module.mjs";
import { loadConverted, nameKey } from "./compare-reference.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const slugs = process.argv.slice(2);
const decode = (s) => String(s).replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16))).replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d)).replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&");
const data = loadData();
const nameOf = new Map(data.map((e) => [e.record._id, `${e.type}:${e.record.name}`]));
const icon = (p) => (p || "NONE").split("/").pop();

function text(html) {
  return decode(
    String(html || "")
      .replace(/<record-link\b[^>]*?recordlink="([^"]*)"[^>]*>([\s\S]*?)<\/record-link>/g, (_, attr, label) => {
        try {
          const { value, type } = JSON.parse(decode(attr));
          if (type === "macro" || value?.code) return `[[${label} => ${value.code.length > 160 ? `${value.code.slice(0, 160)}...` : value.code}]]`;
          return `[[${label} -> ${nameOf.get(value?._id) || `DEAD LINK ${value?._id}`}${/ \d+$/.test(value?.name || "") ? ` (${value.name})` : ""}]]`;
        } catch {
          return `[[${label} -> UNREADABLE LINK]]`;
        }
      })
      .replace(/<span[^>]*data-icon-type="([^"]*)"[^>]*>[^<]*<\/span>/g, "<$1>")
      .replace(/<\/(?:p|li|h\d|tr|ul|table)>|<br\s*\/?>|<hr\s*\/?>/g, "\n")
      .replace(/<strong>/g, "**").replace(/<\/strong>/g, "**").replace(/<li>/g, "- ").replace(/<\/t[dh]>/g, " | ")
      .replace(/<(?!(?:free-action|one-action|two-action|three-action|reaction)[^>]*>)[^>]+>/g, ""),
  ).replace(/\n\s*\n+/g, "\n").trim();
}

const DROP = new Set(["traitsList", "publication", "description", "levelLabel", "curhp", "langauges", "languagesList", "bundleSize", "count", "fields", "shownSpells", "strike1", "strike2", "strike3", "critical", "criticalTooltip", "damageTooltip", "setElite", "setWeak", "elite", "weak", "immunitiesLabel", "resistancesLabel", "weaknessesLabel", "actions", "attacks", "spells", "inventory", "features", "providesItems", "effects", "modifiers", "choices", "ui"]);
const empty = (v) => v == null || v === "" || v === false || (typeof v === "object" && !Object.keys(v).length);
const short = (v, n = 600) => {
  const s = typeof v === "string" ? v : JSON.stringify(v, (k, x) => (["_id", "identified", "unidentifiedName", "recordType", "fields", "portrait"].includes(k) && typeof x !== "object" ? undefined : k === "fields" ? undefined : x));
  return s.length > n ? `${s.slice(0, n)}... (cut)` : s;
};
const coins = (p) => ["pp", "gp", "sp", "cp"].filter((k) => p?.value?.[k]).map((k) => `${p.value[k]} ${k}`).join(" ");
// Repeated paragraphs (lesser and greater versions) are shown once a file
let seen = new Map();
const once = (html, name) => text(html).split("\n").map((line) => {
  if (line.length < 140) return line;
  if (seen.has(line)) return `(same as ${seen.get(line)}: "${line.slice(0, 50)}...")`;
  seen.set(line, name);
  return line;
}).join("\n");
const row = (r) => short({ ...(r.name && !/^(?:New Modifier|Modifier|Roll Option|Feature Choice|Proficiency)$/.test(r.name) ? { name: r.name } : {}), ...(r.data || r), active: (r.data || r).active === false ? false : undefined, valueType: undefined }, 900);
const ref = (e) => (typeof e === "string" ? (() => { try { const j = JSON.parse(e); return `${j.name}${nameOf.has(j._id) ? "" : " (DEAD)"}`; } catch { return e; } })() : e?.name);

function body(d, indent = "", name = "") {
  const out = [];
  const plain = Object.entries(d).filter(([k, v]) => !DROP.has(k) && !empty(v)).map(([k, v]) => k === "price" ? (coins(v) ? `price=${coins(v)}` : "") : k === "traits" && Array.isArray(v) ? `traits=${v.filter((t) => t !== "Common").join(", ")}` : k === "bulk" ? `bulk=${v?.value ?? v}` : k === "runes" ? (JSON.stringify(v) === '{"potency":0,"striking":0,"property":[]}' ? "" : `runes=${short(v)}`) : `${k}=${short(typeof v === "string" && /</.test(v) ? text(v) : v, 900)}`).filter(Boolean);
  if (typeof d.actions === "string" && d.actions) plain.push(`actions=${d.actions}`);
  if (plain.length) out.push(plain.join("; "));
  // A creature's lore has no rules in it: the first words tell what it is
  const lore = !indent && d.type !== undefined && Array.isArray(d.attacks) && String(d.description || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  if (lore) out.push(`(lore) ${lore.slice(0, 160)}${/recordlink|\bDC \d|\bpg?\. ?\d/.test(d.description) ? " [the lore has links or numbers: read it in data/ if they matter]" : ""}`);
  else if (d.description) out.push(once(d.description, name));
  (d.modifiers || []).forEach((m, i) => out.push(`modifiers[${i}] ${row(m)}`));
  (d.choices || []).forEach((m, i) => out.push(`choices[${i}] ${row(m)}`));
  if (d.effects?.length) out.push(`effects: ${d.effects.map(ref).join(", ")}`);
  for (const k of ["providesItems", "features"]) if (d[k]?.length) out.push(`${k}: ${d[k].map((x) => `${x.recordType}:${x.name}${x.data?.level != null ? ` L${x.data.level}` : ""}${x.data?.predicate ? ` if ${x.data.predicate}` : ""}`).join(", ")}`);
  return out.map((l) => indent + l.replace(/\n/g, `\n${indent}`)).join("\n");
}

function show(type, r, notes, theirs) {
  const out = [`## ${r._id} ${r.name} [icon ${icon(r.portrait)}]`];
  if (type === "effects") {
    out.push(`duration=${r.duration} ${r.durationUnit}; stackable=${!!r.stackable}; allowsMultiple=${!!r.allowsMultiple}`, once(r.description, r.name));
    (r.rules || []).forEach((x, i) => out.push(`rules[${i}] ${short(x, 900)}`));
  } else out.push(body(r.data, "", r.name));
  if (type === "npcs") {
    for (const a of r.data.attacks || []) out.push(`ATTACK ${a.name} [icon ${icon(a.portrait)}]: ${short({ ...a.data, strike1: undefined, strike2: undefined, strike3: undefined, critical: undefined, criticalTooltip: undefined, damageTooltip: undefined, damageRolls: undefined, traitsList: undefined }, 700)}`);
    for (const a of r.data.actions || []) out.push(`ABILITY ${a.name}\n${body(a.data, "  ", `${r.name}, ${a.name}`)}`);
    for (const s of r.data.spells || []) out.push(`SPELLS ${s.name}: ${s.data.tradition} ${s.data.type} DC ${s.data.dc} attack ${s.data.mod}; ${Object.keys(s.data).filter((k) => /^(?:spells|cantrips)\d*$/.test(k) && Array.isArray(s.data[k])).map((k) => `${k}: ${s.data[k].map((x) => x.name).join(", ")}`).join("; ")}`);
    if (r.data.inventory?.length) out.push(`GEAR ${r.data.inventory.map((x) => x.name).join(", ")}`);
  }
  for (const n of notes || []) out.push(`AUDIT ${n.kind} at ${n.path}: ${String(n.detail).slice(0, 200)}`);
  if (theirs) out.push(`CONVERTED ${theirs}`);
  return out.join("\n");
}

const NOISE = new Set(["traits-list-length-mismatch", "trait-missing-ruleset-tooltip", "class-feature-missing-source", "weapon-invalid-range", "ui-dropdown-not-string"]);
const notes = new Map();
for (const i of JSON.parse(fs.readFileSync(path.join(here, "out", "content-audit.json"), "utf8"))) if (!NOISE.has(i.kind)) notes.set(i.id, [...(notes.get(i.id) || []), i]);
const converted = new Map();
for (const { type, record } of loadConverted()) converted.set(`${type}|${nameKey(record.name)}|${record.category}`, record);

const LIMIT = 200_000;
for (const slug of slugs) {
  const dir = path.join(here, "out", "review", slug);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  let part = 0;
  for (const type of ["class", "features", "feats", "actions", "ancestry", "heritage", "backgrounds", "spells", "items", "npcs", "effects"]) {
    const list = data.filter((e) => e.book.slug === slug && e.type === type);
    let buffer = [], size = 0;
    const flush = () => {
      if (!buffer.length) return;
      const file = `${String(++part).padStart(2, "0")}-${type}.md`;
      fs.writeFileSync(path.join(dir, file), `# ${slug} ${type}: ${buffer.length} records\n\n${buffer.join("\n\n")}\n`);
      console.log(`${slug}/${file} ${buffer.length} records, ${Math.round(size / 1000)} KB`);
      buffer = [];
      seen = new Map();
      size = 0;
    };
    for (const { book, record } of list.sort((a, b) => a.record.name.localeCompare(b.record.name))) {
      const c = converted.get(`${type}|${nameKey(record.name)}|${book.title}`);
      const ours = type === "effects" ? record : record.data, theirs = type === "effects" ? c : c?.data;
      const extra = [];
      for (const k of ["modifiers", "rules", "choices", "effects", "toggleable", "predicateValue", "hasUseBtn", "equipEffect", "proficiencies", "providesItems", "damage", "splashDamage", "heightening", "overlays"]) if (theirs && empty(ours[k]) && !empty(theirs[k])) extra.push(`${k}: ${Array.isArray(theirs[k]) ? theirs[k].map((x) => (typeof x === "string" ? ref(x) : k === "providesItems" ? x.name : row(x))).join(" ;; ") : short(theirs[k])}`.slice(0, 1200));
      if (theirs) for (const k of ["level", "ac", "hitpoints", "actionType", "actions", "type", "usage", "damage", "range", "size", "fortitudeMod", "reflexMod", "willMod", "perceptionMod", "duration", "durationUnit"]) if (typeof theirs[k] !== "object" && !empty(theirs[k]) && !empty(ours[k]) && String(ours[k]).toLowerCase() !== String(theirs[k]).toLowerCase()) extra.push(`${k} is ${theirs[k]} there, ${ours[k]} here`);
      if (size > LIMIT - 6000) flush();
      // What a heritage, ancestry or class grants, and what those rows ask
      if (["heritage", "ancestry", "class", "backgrounds"].includes(type) && theirs) {
        const rows = (list) => (list || []).map((x) => `${x.name}{${["modifiers", "choices", "providesItems", "proficiencies"].filter((k) => x.data?.[k]?.length).map((k) => `${k} ${x.data[k].length}`).join(", ")}}`).join(", ");
        for (const k of ["features", "providesItems"]) if (rows(theirs[k]) !== rows(ours[k])) extra.push(`${k} there: ${rows(theirs[k]).slice(0, 700)}; here: ${rows(ours[k]).slice(0, 700)}`);
      }
      const block = show(type, record, notes.get(record._id), extra.join("\n  "));
      buffer.push(block);
      size += block.length;
    }
    flush();
  }
}
