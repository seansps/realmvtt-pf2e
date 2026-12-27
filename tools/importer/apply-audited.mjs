#!/usr/bin/env node
// Applies the reviewers' fixes (audited/<slug>/*.json, format in REVIEW.md)
// to data/. Each fix is checked first; a bad one is refused and listed.
//   node tools/importer/apply-audited.mjs [--dry-run] [audited/<slug>/<file>.json ...]

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadData } from "./build-module.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const dry = args.includes("--dry-run");
const all = () => fs.readdirSync(path.join(here, "audited"), { withFileTypes: true }).filter((d) => d.isDirectory()).flatMap((d) => fs.readdirSync(path.join(here, "audited", d.name)).filter((f) => f.endsWith(".json")).map((f) => path.join(here, "audited", d.name, f)));
const files = args.filter((a) => !a.startsWith("--")).map((f) => path.resolve(f));
const icons = new Set(JSON.parse(fs.readFileSync(path.join(here, "..", "..", "..", "tools", "icon-indexer", "icon-index.json"), "utf8")).icons.map((i) => i.p));
const id = (...parts) => crypto.createHash("sha1").update(["pf2e", ...parts].join("|")).digest("hex").slice(0, 24);
const enc = (s) => String(s).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const plain = (html) => String(html || "").replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const clone = (v) => JSON.parse(JSON.stringify(v));

const data = loadData();
const byId = new Map(data.map((e) => [e.record._id, e]));
const HIDDEN = data.flatMap((e) => (e.type === "feats" && e.record.data.modifiers) || []).find((m) => m.fields)?.fields || {};
const find = (type, name, slug) => {
  const hits = data.filter((e) => e.type === type && e.record.name.toLowerCase() === String(name).toLowerCase());
  const hit = hits.find((e) => e.book.slug === slug) || hits.find((e) => e.book.group !== "Legacy") || hits[0];
  if (!hit) throw new Error(`no ${type} named "${name}"`);
  return hit;
};

// Rows as the sheets keep them
function wrap(list, row, key, slug) {
  const base = (name, unidentifiedName, d) => ({ _id: id("row", key), name, unidentifiedName, recordType: "records", identified: true, data: d });
  if (list === "modifiers") {
    if (!row.type) throw new Error("a modifier needs a type");
    const d = { active: true, valueType: typeof row.value === "number" ? "number" : "string", ...row };
    if (d.value !== undefined) d.value = String(d.value);
    if (d.predicate && typeof d.predicate !== "string") d.predicate = JSON.stringify(d.predicate);
    delete d.name;
    return { ...base(row.name || "New Modifier", "Modifier", d), fields: clone(HIDDEN) };
  }
  if (list === "choices") {
    const d = { predicate: "", ...row };
    if (d.query && typeof d.query !== "string") d.query = JSON.stringify(d.query);
    if (d.predicate && typeof d.predicate !== "string") d.predicate = JSON.stringify(d.predicate);
    return base("Feature Choice", "Choice Set", d);
  }
  if (list === "innateSpells") {
    const { spellName, ...rest } = row;
    const spell = spellName ? find("spells", spellName, slug).record : null;
    return base(spell?.name || "Chosen spell", "Innate Spell", { ...rest, ...(spell ? { spell: JSON.stringify({ _id: spell._id, name: spell.name }) } : {}) });
  }
  if (list === "proficiencies") return base("Proficiency", "Proficiency", { ...row, rank: String(row.rank) });
  if (list === "toggleOptions" && row.name) {
    const { name, ...rest } = row;
    return base(name, "Record", rest);
  }
  if (list === "flags" || list === "conditionalGrants" || list === "toggleOptions") return base("New Record", "Record", row);
  if (list === "rules") {
    if (!row.type) throw new Error("a rule needs a type");
    const next = { field: "", valueType: typeof row.value === "number" ? "number" : typeof row.value === "object" ? "object" : "string", ...row };
    if (typeof next.value === "number") next.value = String(next.value);
    return next;
  }
  return row;
}

// "data.actions[Rend].data.description": rows by index or by name
function walk(root, where) {
  const parts = [...where.matchAll(/([^.[\]]+)|\[([^\]]+)\]/g)].map((m) => (m[2] !== undefined ? { row: m[2] } : { key: m[1] }));
  let at = root;
  const step = (p) => {
    if (p.key !== undefined) return p.key;
    if (!Array.isArray(at)) throw new Error(`no list at ${where}`);
    const index = /^\d+$/.test(p.row) ? Number(p.row) : at.findIndex((r) => r.name === p.row);
    if (index < 0 || index >= at.length) throw new Error(`no row [${p.row}] in ${where}`);
    return index;
  };
  for (const p of parts.slice(0, -1)) {
    at = at?.[step(p)];
    if (at == null) throw new Error(`nothing at ${where}`);
  }
  return { parent: at, key: step(parts[parts.length - 1]) };
}

const link = (value, tooltip, type, label) => `<record-link recordlink="${enc(JSON.stringify({ value, tooltip, type }))}">${label}</record-link>`;
const macro = (label, code) => link({ type: "macro", code, dataPath: "", name: plain(label) }, plain(label), "macro", label);
const quote = (s) => String(s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
function button(op, slug) {
  const label = op.find;
  const text = quote(plain(label));
  switch (op.kind) {
    case "link": {
      const { type, record } = find(op.type, op.name, slug);
      const name = op.value ? `${record.name} ${op.value}` : record.name;
      const value = { _id: record._id, name, recordType: type, identified: true, unidentifiedName: record.name };
      if (record.portrait) value.portrait = record.portrait;
      return link(value, name, type, label);
    }
    case "save": {
      if (!["fortitude", "reflex", "will"].includes(op.save)) throw new Error(`save "${op.save}"`);
      return macro(label, `rollSavingThrow('${op.save}'${op.dc ? `, ${op.dc}` : op.basic ? ", undefined" : ""}${op.basic ? ", { basic: true }" : ""});`);
    }
    case "damage":
      return macro(label, `executeDamageMacro('${quote(op.formula)}', '${op.damageKind || "standard"}', '${text}')`);
    case "heal":
      return macro(label, `api.promptRoll('${text}', '${quote(op.formula)}', [], { rollName: '${text}', damageType: 'healing' }, 'healing');`);
    case "skill":
      return macro(label, `rollSkillCheck('${quote(op.skill)}'${op.dc ? `, ${op.dc}` : ""});`);
    case "flat":
      return macro(label, `api.promptRoll('Flat Check (DC ${op.dc})', '1d20', [], { rollName: 'Flat Check', dc: ${op.dc} }, 'flatCheck');`);
    case "roll":
      return macro(label, `api.roll('${quote(op.formula)}');`);
    default:
      throw new Error(`button kind "${op.kind}"`);
  }
}

const LISTS = new Set(["modifiers", "choices", "proficiencies", "flags", "conditionalGrants", "toggleOptions", "rules", "effects", "useEffects", "providesItems", "features", "actions", "innateSpells"]);
function apply(record, op, slug, key) {
  if (op.set !== undefined) {
    const { parent, key: k } = walk(record, op.set);
    if (/description$/.test(op.set)) throw new Error("a description is changed with button, unlink or mend only");
    if (op.set === "portrait" && !icons.has(op.to)) throw new Error(`no icon ${op.to}`);
    let to = op.to;
    if (k === "equipEffect" && to?.name) to = JSON.stringify({ _id: find("effects", to.name, slug).record._id, name: find("effects", to.name, slug).record.name });
    if (k === "predicate" && to && typeof to !== "string" && !/^rules/.test(op.set)) to = JSON.stringify(to);
    if (LISTS.has(k) && Array.isArray(to)) to = to.map((r, i) => (["effects", "useEffects", "providesItems", "features"].includes(k) ? entry(k, r, slug, `${key}|${i}`) : r._id ? r : wrap(k, r, `${key}|${i}`)));
    parent[k] = to;
  } else if (op.push !== undefined && op.inline) {
    // A feature with no record of its own (what a heritage asks or gives)
    const { parent, key: k } = walk(record, op.push);
    const data = { level: 1, type: "ancestryfeature", actionType: "passive", actions: "", description: "", traits: [], traitsList: [], ...op.inline };
    delete data.name;
    for (const list of Object.keys(data)) if (LISTS.has(list) && Array.isArray(data[list])) data[list] = data[list].map((row, i) => wrap(list, row, `${key}|${list}|${i}`, slug));
    parent[k] = [...(parent[k] || []), { _id: id("inline", key), name: op.inline.name, recordType: "features", identified: true, unidentifiedName: "Feature", portrait: "/icons/fantasy/sundries/books/book-red-square.webp", data }];
  } else if (op.push !== undefined) {
    const { parent, key: k } = walk(record, op.push);
    parent[k] = [...(parent[k] || []), ["effects", "useEffects", "providesItems", "features"].includes(k) ? entry(k, op.row, slug, key) : wrap(k, op.row, key, slug)];
  } else if (op.remove !== undefined) {
    const { parent, key: k } = walk(record, op.remove);
    if (Array.isArray(parent)) parent.splice(k, 1);
    else delete parent[k];
  } else if (op.button !== undefined) {
    const { parent, key: k } = walk(record, op.button);
    const html = parent[k] || "";
    const outside = html.split(/(<record-link[\s\S]*?<\/record-link>)/);
    const spots = outside.flatMap((piece, i) => (i % 2 ? [] : [...piece.matchAll(new RegExp(op.find.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "g"))].filter((m) => !/<[^>]*$/.test(piece.slice(0, m.index))).map((m) => [i, m.index])));
    const nth = op.nth ? op.nth - 1 : 0;
    // Already a link or button on those words
    if (!spots.length && outside.some((piece, i) => i % 2 && plain(piece).toLowerCase() === plain(op.find).toLowerCase())) return;
    if (!spots.length) throw new Error(`text "${op.find}" isn't there outside a link`);
    if (spots.length > 1 && !op.nth) throw new Error(`text "${op.find}" is there ${spots.length} times: give nth`);
    if (!spots[nth]) throw new Error(`no ${op.nth}. "${op.find}"`);
    const [i, at] = spots[nth];
    outside[i] = outside[i].slice(0, at) + button(op, slug) + outside[i].slice(at + op.find.length);
    parent[k] = outside.join("");
  } else if (op.unlink !== undefined) {
    const { parent, key: k } = walk(record, op.unlink);
    let n = 0;
    parent[k] = parent[k].replace(/<record-link[^>]*>([\s\S]*?)<\/record-link>/g, (whole, label) => (plain(label) === op.find && ++n === (op.nth || 1) ? label : whole));
    if (!n) throw new Error(`no link "${op.find}"`);
  } else if (op.mend !== undefined) {
    // Conversion damage only (raw code, doubled words): its reason is required
    if (!op.reason) throw new Error("mend needs a reason");
    const { parent, key: k } = walk(record, op.mend);
    // Mended meanwhile (patterns.mjs): the words it asks for are there
    const words = (html) => plain(html).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    if (!parent[k].includes(op.find) && words(op.to).split(" ").length > 1 && words(parent[k]).includes(words(op.to))) return;
    if (parent[k].split(op.find).length !== 2) throw new Error(`mend text is there ${parent[k].split(op.find).length - 1} times`);
    parent[k] = parent[k].replace(op.find, () => op.to);
  } else throw new Error(`unknown op ${Object.keys(op)[0]}`);
}
function entry(list, row, slug, key) {
  if (list === "effects" || list === "useEffects") return JSON.stringify({ _id: find("effects", row.name, slug).record._id, name: find("effects", row.name, slug).record.name });
  const { record } = find(row.type, row.name, slug);
  const copy = { ...clone(record), _id: id("copy", key) };
  delete copy.category;
  if (row.level != null) copy.data.level = row.level;
  if (row.predicate) copy.data.predicate = typeof row.predicate === "string" ? row.predicate : JSON.stringify(row.predicate);
  return copy;
}

const touched = new Set(), refused = [], changed = new Map();
let applied = 0, created = 0;
function logged(file) {
  return fs.existsSync(path.join(here, "audited", "applied.json")) && JSON.parse(fs.readFileSync(path.join(here, "audited", "applied.json"), "utf8")).includes(file);
}
const relative = (file) => path.relative(path.join(here, "audited"), file);
if (!files.length && !dry && !process.argv.includes("--all")) {
  console.error("Name the files to apply, or pass --all: a review in progress has unfinished files");
  process.exit(1);
}
const todo = (files.length ? files : all()).filter((file) => dry || !logged(relative(file)));
const fixes = todo.flatMap((file) => {
  const slug = path.basename(path.dirname(file));
  return JSON.parse(fs.readFileSync(file, "utf8")).map((fix) => ({ ...fix, slug, file: path.basename(file) }));
});
// A file is applied once; extract.mjs clears the list when data/ starts over
const LOG = path.join(here, "audited", "applied.json");
const log = fs.existsSync(LOG) ? JSON.parse(fs.readFileSync(LOG, "utf8")) : [];
const refuse = (fix, why) => refused.push(`${fix.slug}/${fix.file}: ${fix.name || fix.id}: ${why}`);

// New records first, so fixes can name them
for (const fix of fixes.filter((f) => f.new)) {
  try {
    const book = data.find((e) => e.book.slug === fix.slug).book;
    if (!["effects", "actions", "feats", "features", "items"].includes(fix.new)) throw new Error(`new "${fix.new}"`);
    if (!fix.name || !fix.why) throw new Error("needs a name and a why");
    const _id = id("audit", fix.slug, fix.new, fix.name);
    if (byId.has(_id)) continue;
    if (data.some((e) => e.type === fix.new && e.book.slug === fix.slug && e.record.name === fix.name)) throw new Error("the book has one by that name");
    const portrait = fix.record.portrait || (fix.from && byId.get(fix.from)?.record.portrait) || "";
    if (!icons.has(portrait)) throw new Error(`no icon "${portrait}": give portrait, or from: the id of the record it belongs to`);
    const record = fix.new === "effects"
      ? { _id, name: fix.name, description: "", stackable: false, allowsMultiple: false, tokenMenu: false, duration: 0, durationUnit: "indefinite", ...fix.record, rules: (fix.record.rules || []).map((r, i) => wrap("rules", r, `${_id}|${i}`)), portrait, category: data.find((e) => e.book.slug === fix.slug).record.category }
      : { _id, name: fix.name, recordType: fix.new, identified: true, portrait, ...fix.record, unidentifiedName: `Unidentified ${fix.new === "actions" ? "Action" : "Record"}`, category: data.find((e) => e.book.slug === fix.slug).record.category };
    const made = { book, type: fix.new, record };
    data.push(made);
    byId.set(_id, made);
    touched.add(`${fix.slug}/${fix.new}`);
    created++;
  } catch (error) {
    refuse(fix, error.message);
  }
}
for (const fix of fixes.filter((f) => !f.new)) {
  const target = byId.get(fix.id);
  if (!target) { refuse(fix, "no such id"); continue; }
  if (target.book.slug !== fix.slug) { refuse(fix, `it is ${target.book.slug}'s`); continue; }
  if (!fix.why || !fix.ops?.length) { refuse(fix, "needs why and ops"); continue; }
  // All of a record's ops or none
  const next = clone(target.record);
  try {
    const run = (record, tidy) => fix.ops.forEach((op, i) => apply(record, tidy(op), fix.slug, `${fix.id}|${fix.file}|${JSON.stringify(op)}|${i}`));
    try {
      run(next, (op) => op);
    } catch (error) {
      // Written before patterns.mjs tidied "1d4 fire Damage" labels
      const labels = (after) => (text) => typeof text !== "string" ? text : text.replace(/ (\w+) Persistent Damage(<\/record-link>)/g, ` persistent $1${after}$2`).replace(/ Damage(<\/record-link>|$)/g, "$1");
      const again = ["", " damage"].map((after) => {
        const copy = clone(target.record);
        try {
          run(copy, (op) => (op.find === undefined ? op : { ...op, find: labels(after)(op.find), ...(op.mend !== undefined ? { to: labels(after)(op.to) } : {}) }));
          return copy;
        } catch {
          return null;
        }
      }).find(Boolean);
      if (!again) throw error;
      Object.assign(next, again);
    }
  } catch (error) {
    refuse(fix, error.message);
    continue;
  }
  // The sheet shows the traits from their rows
  const traits = next.data?.traits;
  if (Array.isArray(traits) && JSON.stringify(traits) !== JSON.stringify(target.record.data.traits)) {
    next.data.traitsList = traits.map((name) => (next.data.traitsList || []).find((t) => t.name === name) || { _id: id("trait", fix.id, name), name, identified: true, data: {} });
  }
  const keys = Object.keys({ ...next.data, ...target.record.data }).filter((k) => JSON.stringify(next.data?.[k]) !== JSON.stringify(target.record.data?.[k]));
  changed.set(fix.id, new Set([...(changed.get(fix.id) || []), ...keys]));
  for (const k of new Set([...Object.keys(next), ...Object.keys(target.record)])) target.record[k] = next[k];
  touched.add(`${target.book.slug}/${target.type}`);
  applied++;
}

// The copies classes, ancestries, heritages and grants keep of a record
let synced = 0;
const copyOf = new Map();
for (const [recordId, keys] of changed) {
  const { type, record, book } = byId.get(recordId);
  if (["features", "feats", "actions", "items"].includes(type)) copyOf.set(`${type}|${record.name}|${book.slug}`, { record, keys });
}
const visit = (value, entry) => {
  if (!value || typeof value !== "object") return;
  if (!Array.isArray(value) && value.recordType && value.name && value !== entry.record) {
    const source = copyOf.get(`${value.recordType}|${value.name}|${entry.book.slug}`);
    if (source) {
      for (const k of source.keys) if (k !== "level" && k !== "levelLabel" && k !== "predicate") value.data[k] = clone(source.record.data[k] ?? null);
      touched.add(`${entry.book.slug}/${entry.type}`);
      synced++;
    }
  }
  for (const v of Object.values(value)) visit(v, entry);
};
if (copyOf.size) for (const e of data) if (["class", "ancestry", "heritage", "backgrounds", "feats", "features", "items"].includes(e.type)) visit(e.record.data, e);

if (!dry) {
  for (const key of touched) {
    const [slug, type] = key.split("/");
    fs.writeFileSync(path.join(here, "data", slug, `${type}.ndjson`), `${data.filter((e) => e.book.slug === slug && e.type === type).map((e) => JSON.stringify(e.record)).join("\n")}\n`);
  }
}
if (!dry) fs.writeFileSync(LOG, `${JSON.stringify([...new Set([...log, ...todo.map(relative)])].sort(), null, 1)}\n`);
console.log(`${dry ? "Dry run: " : ""}${applied} records fixed, ${created} added, ${synced} copies updated, ${refused.length} refused${refused.length ? `:\n  ${refused.join("\n  ")}` : ""}`);
if (refused.length) process.exitCode = 1;
