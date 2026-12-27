#!/usr/bin/env node
// Lists the records a book's campaign holds from other books, whether the
// other book's module has them, and which kept records link to them.
//   node tools/importer/strays.mjs      (writes out/strays.md)

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BOOKS, isOwn } from "./books.mjs";

const out = path.join(path.dirname(fileURLToPath(import.meta.url)), "out");
const HEX = /(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])/g;
const kept = new Map(), strays = [], alias = new Map(), home = new Map();
for (const book of BOOKS) {
  const raw = JSON.parse(fs.readFileSync(path.join(out, "raw", `${book.slug}.json`), "utf8"));
  for (const i of raw.imported) alias.set(i._id, i.sourceId);
  for (const t of raw.templates) {
    if (t.sourceId) alias.set(t.sourceId, t._id);
    if (isOwn(book, t)) {
      kept.set(t._id, { book, t });
      const key = `${t._type}|${t.name}`;
      home.set(key, [...(home.get(key) || []), { book, t }]);
    } else strays.push({ book, t, links: [] });
  }
}
const byId = new Map(strays.map((s) => [s.t._id, s]));
for (const { book, t } of kept.values()) {
  const { _id, sourceId, moduleId, folderId, ...body } = t;
  for (const [id] of JSON.stringify(body).matchAll(HEX)) {
    let at = id;
    for (let i = 0; i < 6 && !kept.has(at) && !byId.has(at) && alias.has(at); i++) at = alias.get(at);
    byId.get(at)?.links.push(`${t.name} (${book.title})`);
  }
}
const lines = ["# Records from other books", ""];
const groups = { housed: [], linked: [], unused: [] };
for (const s of strays) {
  s.home = (home.get(`${s.t._type}|${s.t.name}`) || []).map((h) => h.book.title);
  groups[s.home.length ? "housed" : s.links.length ? "linked" : "unused"].push(s);
}
const label = { housed: "Skipped: another book has the same record", linked: "Nowhere else, and kept records link to it", unused: "Nowhere else, and nothing links to it" };
for (const [key, list] of Object.entries(groups)) {
  lines.push(`## ${label[key]} (${list.length})`, "");
  for (const s of list) {
    const links = [...new Set(s.links)];
    lines.push(`- ${s.t.name} (${s.t._type}), "${s.t.category || "no category"}", in ${s.book.title}${s.home.length ? `; from ${s.home.join(" or ")}` : ""}${links.length ? `; linked by ${links.length}: ${links.slice(0, 3).join(", ")}` : ""}`);
  }
  lines.push("");
}
fs.writeFileSync(path.join(out, "strays.md"), lines.join("\n"));
console.log(`${kept.size} kept, ${strays.length} from other books: ${Object.entries(groups).map(([k, v]) => `${k} ${v.length}`).join(", ")}`);
