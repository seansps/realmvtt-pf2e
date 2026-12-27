// Checks a build before it can be uploaded. Blocking: ids, links, books,
// licenses and images. The rest is what the content audit still has to do.
// writeAudit puts the result in dist/audit.json and dist/audit.md.

import fs from "node:fs";
import path from "node:path";
import { ALL_BOOKS as BOOKS, LICENSE_CATEGORY, moduleCategory } from "./books.mjs";
import { ATTRIBUTIONS, CONTACT, CUP_NOTICE, DESCRIPTION, ORC_NOTICE } from "./license.mjs";

const HEX = /(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])/g;
const plain = (html) => html.replace(/<[^>]+>/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&").replace(/\s+/g, " ");
// Another VTT's name or its keys. The word alone is allowed: android foundries are in the text
const OTHER_VTT = new RegExp(`${"foun" + "dry"}\\s?(?:vtt|virtual)|_${"foun" + "dry"}|systems/pf2e/`, "i");

// The fields each kind of record may have (the server rejects any other)
const SHARED_FIELDS = ["_id", "name", "category", "portrait", "requires"];
const RECORD_FIELDS = [...SHARED_FIELDS, "recordType", "identified", "unidentifiedName", "data", "fields", "token"];
const FIELDS = {
  effects: [...SHARED_FIELDS, "description", "duration", "durationRoll", "durationUnit", "rules", "tokenMenu", "stackable", "allowsMultiple"],
  journals: ["_id", "name", "category", "pages"],
};

// The ids of a record's own list rows (traits, modifiers, attacks...). An
// object with nothing but an id and a name is a link.
function rowIds(record) {
  const rows = new Set();
  const walk = (value, top) => {
    if (!value || typeof value !== "object") return;
    if (!top && typeof value._id === "string" && Object.keys(value).some((k) => k !== "_id" && k !== "name")) rows.add(value._id);
    for (const v of Object.values(value)) walk(v, false);
  };
  walk(record, true);
  return rows;
}

export function auditBuild({ files, manifest }) {
  const classes = new Map();
  const define = (key, blocking, what) => classes.set(key, { key, blocking, what, count: 0, examples: [] });
  const hit = (key, example) => {
    const c = classes.get(key);
    c.count++;
    if (c.examples.length < 2000) c.examples.push(example);
  };
  define("id", true, "ids that aren't 24 hex characters, or are used twice");
  define("field", true, "records with a field an upload refuses");
  define("category", true, "records filed under no book of this module");
  define("link", true, "links to a record that isn't in the module");
  define("requires", true, "requirements that name no record");
  define("manifest", true, "books missing from the source list, or always-imported records that don't exist");
  define("attribution", true, "books and publications with no attribution, or under the wrong license");
  define("notice", true, "license notices missing from the journal or the description");
  define("art", true, "images other than the icon library's");
  define("otherVtt", true, "another VTT's name");
  define("icon", false, "records with no icon");
  define("deadLink", false, "links and auras never connected (NEEDS_RESOLUTION)");
  define("rawMarkup", false, "descriptions showing raw link or embed markup");
  define("noRules", false, "effects with no rules");

  const all = [...files].flatMap(([file, list]) => list.map((r) => ({ type: path.basename(file), r })));
  const ids = new Map();
  for (const { type, r } of all) {
    const where = `${r.name} (${type}, ${r.category})`;
    if (!/^[0-9a-f]{24}$/.test(r._id) || ids.has(r._id)) hit("id", where);
    ids.set(r._id, r);
    const allowed = FIELDS[type] || RECORD_FIELDS;
    for (const key of Object.keys(r)) if (!allowed.includes(key)) hit("field", `${where}: ${key}`);
    if (!FIELDS[type] && r.recordType !== type) hit("field", `${where}: recordType ${r.recordType}`);
  }
  const books = new Map(BOOKS.map((b) => [moduleCategory(b), b]));
  const licenseOf = new Map(ATTRIBUTIONS.map((a) => [a.title, a.license]));
  for (const { type, r } of all) {
    const where = `${r.name} (${type}, ${r.category})`;
    if (r.category === LICENSE_CATEGORY) continue;
    if (!books.has(r.category)) hit("category", where);
    const { _id, ...rest } = r;
    const text = JSON.stringify(rest);
    const rows = rowIds(r);
    for (const id of text.match(HEX) || []) if (!ids.has(id) && !rows.has(id)) hit("link", `${where}: ${id}`);
    for (const id of r.requires || []) if (!ids.has(id)) hit("requires", `${where}: ${id}`);
    const publication = r.data?.publication;
    if (publication?.title && !licenseOf.has(publication.title)) hit("attribution", `${where}: ${publication.title}`);
    for (const [, src] of text.matchAll(/<img\b[^>]*\bsrc=\\*"([^"\\]+)/gi)) if (!src.startsWith("/icons/")) hit("art", `${where}: ${src}`);
    if (r.portrait && !r.portrait.startsWith("/icons/")) hit("art", `${where}: ${r.portrait}`);
    if (r.token?.imageUrl) hit("art", `${where}: token`);
    if (OTHER_VTT.test(text)) hit("otherVtt", where);
    if (!r.portrait) hit("icon", where);
    if (text.includes("NEEDS_RESOLUTION")) hit("deadLink", where);
    if (/@(?:UUID|Embed|Check|Damage|Template)\[/.test(text)) hit("rawMarkup", where);
    if (type === "effects" && !r.rules?.length) hit("noRules", where);
  }

  const journal = files.get("journals").find((j) => j.category === LICENSE_CATEGORY);
  const journalText = plain(journal.pages.map((page) => page.content).join(" "));
  const listed = new Set(manifest.groups.flatMap((g) => g.categories));
  for (const [category, book] of books) {
    if (!listed.has(category)) hit("manifest", category);
    if (!ATTRIBUTIONS.some((a) => a.book === book.slug)) hit("attribution", book.title);
  }
  for (const id of manifest.alwaysImport) if (!ids.has(id)) hit("manifest", id);
  for (const a of ATTRIBUTIONS) {
    if (!/©\s*\d{4}/.test(a.notice)) hit("attribution", `${a.title}: no year`);
    for (const line of [a.notice, ...(a.also || [])]) if (!journalText.includes(line.replace(/\s+/g, " "))) hit("notice", line.slice(0, 80));
    if (!plain(DESCRIPTION).includes(a.title)) hit("notice", `description: ${a.title}`);
  }
  for (const [name, text] of [["journal", journalText], ["description", plain(DESCRIPTION)]]) {
    for (const notice of [CUP_NOTICE, CONTACT, ORC_NOTICE]) if (!text.includes(notice)) hit("notice", `${name}: ${notice.slice(0, 60)}`);
  }
  for (const section of ["1. Definitions", "6. Notice of License Copyright", "14. Reformation", "15. COPYRIGHT NOTICE"]) if (!journalText.includes(section)) hit("notice", `Open Game License: ${section}`);

  const list = [...classes.values()];
  return { blocking: list.filter((c) => c.blocking).reduce((n, c) => n + c.count, 0), classes: list };
}

export function writeAudit(audit, dist) {
  fs.writeFileSync(path.join(dist, "audit.json"), `${JSON.stringify(audit, null, 1)}\n`);
  const lines = ["# Module audit", ""];
  for (const c of audit.classes) {
    lines.push(`## ${c.count} ${c.what}${c.blocking ? " (blocking)" : ""}`, "", ...c.examples.slice(0, 200).map((e) => `- ${e}`), "");
  }
  fs.writeFileSync(path.join(dist, "audit.md"), lines.join("\n"));
}
