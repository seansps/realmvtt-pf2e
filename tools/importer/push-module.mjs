#!/usr/bin/env node
// Uploads dist/ to the one Pathfinder 2e content module.
//   node tools/importer/push-module.mjs             dry run: checks the build and the module, sends nothing
//   node tools/importer/push-module.mjs --upload    sends it
//   ... --metadata-only                             the cover, description and sharing only
//
// An upload replaces the module's records: whatever the build doesn't have is
// removed. So it goes only to the module named in books.mjs, never to a book's
// own module, and only when the build's audit is clean and current.
// The token comes from REALM_TOKEN or tools/realm-api/config.json beside this repo.

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOOKS, MODULE_ID, MODULE_SLUG, RULESET_ID } from "./books.mjs";
import { DESCRIPTION, PORTRAIT, RECORD_TYPES_SHARED } from "./license.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const workspace = path.join(here, "..", "..", "..");
const dist = path.join(here, "dist");
const cli = path.join(workspace, "tools", "ruleset-compiler", "src", "cli.js");
const upload = process.argv.includes("--upload");
const metadataOnly = process.argv.includes("--metadata-only");

const fail = (message) => {
  console.error(`push-module: ${message}`);
  process.exit(1);
};

if (BOOKS.some((book) => book.moduleId === MODULE_ID)) fail("the module id is one of the old modules");
const newest = (dir) =>
  Math.max(...fs.readdirSync(dir, { withFileTypes: true }).map((f) => (f.isDirectory() ? newest(path.join(dir, f.name)) : fs.statSync(path.join(dir, f.name)).mtimeMs)));
const auditFile = path.join(dist, "audit.json");
if (!fs.existsSync(auditFile)) fail("no build: run build-module.mjs first");
if (newest(path.join(here, "data")) > fs.statSync(auditFile).mtimeMs) fail("data/ changed since the build: run build-module.mjs again");
const audit = JSON.parse(fs.readFileSync(auditFile, "utf8"));
if (audit.blocking) fail(`${audit.blocking} blocking defects, see dist/audit.md`);

const configFile = path.join(workspace, "tools", "realm-api", "config.json");
const config = fs.existsSync(configFile) ? JSON.parse(fs.readFileSync(configFile, "utf8")).realmvtt : {};
const base = process.env.REALM_API_URL || config.baseUrl || "https://utilities.realmvtt.com";
const token = process.env.REALM_TOKEN || config.token;
if (!token) fail("no token: set REALM_TOKEN");

async function api(method, body) {
  const res = await fetch(`${base}/vtt-modules/${MODULE_ID}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: body && JSON.stringify(body),
  });
  if (!res.ok) fail(`${method} module: ${res.status} ${(await res.text()).slice(0, 300)}`);
  return res.json();
}

// The right module, before anything is sent
const module = await api("GET");
if (module.slug !== MODULE_SLUG) fail(`module ${MODULE_ID} is "${module.slug}", not "${MODULE_SLUG}"`);
if (module.rulesetId !== RULESET_ID) fail(`module ${MODULE_ID} is for another ruleset`);
console.log(`${module.name} (${module.slug}), version ${module.version}, ${module.published ? "PUBLISHED" : "not published"}; holds ${JSON.stringify(module.recordTypeCounts || {})}`);

const metadata = { description: DESCRIPTION, portrait: PORTRAIT, recordTypes: RECORD_TYPES_SHARED, useSharedValue: [] };
if (!metadataOnly) {
  const args = [cli, "--url", base, ...(upload ? ["--token", token] : []), "modules", "push", dist, "--module", MODULE_ID];
  args.push(...(upload ? ["--errors", path.join(dist, "push-errors.json")] : ["--dry-run"]));
  const result = spawnSync(process.execPath, args, { stdio: "inherit" });
  if (result.status) process.exit(result.status);
}
if (!upload) {
  console.log(`[dry-run] Would set the cover, a description of ${DESCRIPTION.length} characters and sharing for ${Object.keys(RECORD_TYPES_SHARED).length} types.`);
  process.exit(0);
}
const after = await api("PATCH", metadata);
console.log(`Uploaded: version ${after.version}, ${JSON.stringify(after.recordTypeCounts || {})}`);
