#!/usr/bin/env node
// Pulls every module's records, and its campaign's, into out/raw/<book>.json.
// Read-only: it never writes to Realm.
//   node tools/importer/pull.mjs [book slug ...]
// The token comes from REALM_TOKEN or tools/realm-api/config.json beside this repo.
//
// A module's templates are the records with its moduleId and no campaign.
// Every campaign that imported the module has copies with the same moduleId, so
// the query sorts templates first and asks for exactly as many as the module
// says it has. Anything that belongs to a campaign is thrown away.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOOKS, RECORD_TYPES, RULESET_ID } from "./books.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const rawDir = path.join(here, "out", "raw");
const configFile = path.join(here, "..", "..", "..", "tools", "realm-api", "config.json");
const config = fs.existsSync(configFile) ? JSON.parse(fs.readFileSync(configFile, "utf8")).realmvtt : {};
const BASE = process.env.REALM_API_URL || config.baseUrl || "https://utilities.realmvtt.com";
const TOKEN = process.env.REALM_TOKEN || config.token;
if (!TOKEN) throw new Error("No token: set REALM_TOKEN");

const PAGE = 500;

async function get(resource, query = {}) {
  const url = `${BASE}/${resource}?${new URLSearchParams(query)}`;
  for (let attempt = 1; ; attempt++) {
    const res = await fetch(url, { headers: { Authorization: `Bearer ${TOKEN}` } }).catch((error) => ({ error }));
    if (res.ok) return res.json();
    const retry = res.error || res.status === 429 || res.status >= 500;
    if (!retry || attempt === 5) {
      throw new Error(`${resource} ${JSON.stringify(query)}: ${res.error?.message || `${res.status} ${(await res.text()).slice(0, 200)}`}`);
    }
    await new Promise((resolve) => setTimeout(resolve, attempt * 3000));
  }
}

const rowsOf = (result) => (Array.isArray(result) ? result : result.data || []);

async function campaignRows(resource, query) {
  const all = [];
  for (;;) {
    const result = await get(resource, { ...query, $limit: PAGE, $skip: all.length });
    const rows = rowsOf(result);
    all.push(...rows);
    if (!rows.length || all.length >= (result.total ?? 0)) return all;
  }
}

async function templates(moduleId, type, count) {
  const resource = ["npcs", "effects"].includes(type) ? type : "records";
  const query = { moduleId, "$sort[campaignId]": 1, "$sort[_id]": 1 };
  if (resource === "records") query.recordType = type;
  const all = [];
  while (all.length < count) {
    const rows = rowsOf(await get(resource, { ...query, $limit: Math.min(PAGE, count - all.length), $skip: all.length }));
    const own = rows.filter((row) => !row.campaignId);
    all.push(...own);
    if (!rows.length || own.length < rows.length) break;
  }
  return all;
}

const typeOf = (row, resource) => (resource === "records" ? row.recordType : resource);

async function campaignIdOf(book, module, templateRows) {
  if (book.invite) {
    const [campaign] = rowsOf(await get("campaigns", { inviteCode: book.invite }));
    if (!campaign) throw new Error(`${book.slug}: no campaign for its invite code`);
    return campaign._id;
  }
  const sample = templateRows.find((row) => row.sourceId);
  if (!sample) return null;
  const resource = ["npcs", "effects"].includes(sample._type) ? sample._type : "records";
  const query = resource === "records" ? { recordType: sample._type } : {};
  // A module whose campaign is gone is pulled from its templates alone
  return get(`${resource}/${sample.sourceId}`, query).then((row) => row.campaignId, () => null);
}

async function pull(book, module) {
  const templateRows = [];
  const short = [];
  for (const [type, count] of Object.entries(module.recordTypeCounts || {})) {
    const rows = await templates(book.moduleId, type, count);
    if (rows.length !== count) short.push(`${type} ${rows.length}/${count}`);
    templateRows.push(...rows.map((row) => ({ ...row, _type: type })));
  }

  const campaignId = await campaignIdOf(book, module, templateRows);
  const own = [];
  const imported = [];
  const jobs = !campaignId ? [] : [
    ...RECORD_TYPES.map((recordType) => ["records", { campaignId, recordType }]),
    ["npcs", { campaignId }],
    ["effects", { campaignId }],
  ];
  for (const [resource, query] of jobs) {
    for (const row of await campaignRows(resource, query)) {
      const _type = typeOf(row, resource);
      if (!row.moduleId) own.push({ ...row, _type });
      // Copies of other modules' records are only needed to follow links
      else imported.push({ _id: row._id, _type, name: row.name, category: row.category, moduleId: row.moduleId, sourceId: row.sourceId });
    }
  }

  const out = {
    book: book.slug,
    pulledAt: new Date().toISOString(),
    module: { _id: module._id, name: module.name, version: module.version, description: module.description, portrait: module.portrait, recordTypeCounts: module.recordTypeCounts },
    campaignId,
    templates: templateRows,
    own,
    imported,
  };
  fs.writeFileSync(path.join(rawDir, `${book.slug}.json`), JSON.stringify(out));
  console.log(`${book.slug}: ${templateRows.length} in the module (v${module.version}), ${own.length} of the campaign's own, ${imported.length} imported${campaignId ? "" : "; NO CAMPAIGN"}${short.length ? `; SHORT: ${short.join(", ")}` : ""}`);
}

fs.mkdirSync(rawDir, { recursive: true });
const only = process.argv.slice(2);
const unknown = only.filter((slug) => !BOOKS.some((book) => book.slug === slug));
if (unknown.length) throw new Error(`Unknown book: ${unknown.join(", ")}`);
const modules = new Map(rowsOf(await get("vtt-modules", { rulesetId: RULESET_ID, $limit: 100 })).map((m) => [m._id, m]));
for (const book of BOOKS) {
  if (only.length && !only.includes(book.slug)) continue;
  const module = modules.get(book.moduleId);
  if (!module) throw new Error(`${book.slug}: module ${book.moduleId} not found`);
  await pull(book, module);
}
