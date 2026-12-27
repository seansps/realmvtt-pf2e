// The content module's build (tools/importer): permanent ids, links, books,
// what an import brings along, and licenses. Reads data/, sends nothing.

const path = require("path");
const { pathToFileURL } = require("url");
const { assert, section, summary } = require("./test-helpers.js");

const load = (name) => import(pathToFileURL(path.join(__dirname, "..", "tools", "importer", name)).href);

(async () => {
  const { ALL_BOOKS, BOOKS, GROUPS, MODULE_ID, moduleCategory } = await load("books.mjs");
  const { build, loadData } = await load("build-module.mjs");
  const { auditBuild } = await load("audit.mjs");
  const { ATTRIBUTIONS } = await load("license.mjs");
  const idMap = require("../tools/importer/id-map.json");
  const data = loadData();
  const result = build(data);
  const records = [...result.files.values()].flat();
  const byId = new Map(records.map((r) => [r._id, r]));

  section("Content module: the build");
  for (const c of auditBuild(result).classes.filter((x) => x.blocking)) {
    assert(`no ${c.what}`, c.examples.slice(0, 3), []);
  }
  assert("building twice gives the same module", JSON.stringify([...build(loadData()).files]) === JSON.stringify([...result.files]), true);

  section("Content module: permanent ids");
  assert("every id given to an old module's record is still used", Object.values(idMap).filter((id) => !byId.has(id)).slice(0, 3), []);
  assert("no record has an old module's id", Object.keys(idMap).filter((id) => byId.has(id)).length, 0);
  assert("the module isn't one of the old ones", BOOKS.some((b) => b.moduleId === MODULE_ID), false);

  // Paizo's books only: our own add-on modules stay separate
  const ADD_ONS = ["6ae27f25211567b6a6786e22", "6ae7772fbccfe5a8fe6094ca", "6aea68f9ca4fe86fa5cc1a31"];
  assert("the add-on modules stay out", ALL_BOOKS.filter((b) => ADD_ONS.includes(b.moduleId)).map((b) => b.title), []);
  // One book's record never comes in again under another: only a Remaster
  // book and the Legacy book it replaced may both have it
  const legacy = new Set(ALL_BOOKS.filter((b) => b.group === "Legacy").map(moduleCategory));
  const added = new Set(ALL_BOOKS.filter((b) => !b.moduleId).map(moduleCategory));
  const seen = new Map();
  const twice = [];
  for (const [file, list] of result.files) {
    for (const r of list) {
      const key = `${file}|${r.name}`;
      const other = seen.get(key);
      // Two books can have different things by one name (two Blood Frenzies)
      const words = String(r.data?.description || r.description || "").replace(/<[^>]+>/g, "").slice(0, 200);
      if (other && other.category !== r.category && other.words === words && (added.has(r.category) || added.has(other.category)) && legacy.has(r.category) === legacy.has(other.category)) twice.push(`${r.name}: ${other.category}, ${r.category}`);
      seen.set(key, { category: r.category, words });
    }
  }
  assert("no added book repeats another's record", twice.slice(0, 5), []);

  section("Content module: choosing books");
  const { presets, alwaysImport } = result.manifest;
  const effects = result.files.get("effects");
  const always = new Set(alwaysImport);
  assert(
    "a new campaign starts with the core rulebooks",
    ALL_BOOKS.filter((b) => presets[0].groups.includes(b.group)).map((b) => b.title),
    ["Player Core", "Player Core 2", "GM Core", "Monster Core"],
  );
  assert("Legacy books", ALL_BOOKS.filter((b) => b.group === "Legacy").map((b) => b.title).sort(), ["Advanced Player's Guide", "Bestiary", "Bestiary 2", "Bestiary 3", "Book of the Dead", "Core Rulebook", "Gamemastery Guide", "Secrets of Magic"]);
  assert("only Everything ticks Legacy", presets.filter((x) => x.all || x.groups.includes("Legacy")).map((x) => x.label), ["Everything"]);
  assert("every group is one the source list shows", ALL_BOOKS.filter((b) => !GROUPS.includes(b.group)).length, 0);
  for (const name of ["Frightened", "Off-Guard", "Grabbed", "Dying"]) {
    const condition = effects.find((e) => e.name === name && e.category === "Pathfinder 2e - Player Core");
    assert(`${name} comes with every import`, !!condition && always.has(condition._id), true);
  }
  const effectIds = new Set(effects.map((e) => e._id));
  const left = [];
  for (const { requires = [], ...rest } of records) {
    for (const id of JSON.stringify(rest).match(/(?<![0-9a-f])[0-9a-f]{24}(?![0-9a-f])/g) || []) {
      if (id !== rest._id && effectIds.has(id) && !always.has(id) && !requires.includes(id)) left.push(`${rest.name}: ${byId.get(id).name}`);
    }
  }
  assert("a record brings the effects it names, from any book", left.slice(0, 3), []);
  assert("every book has records", ALL_BOOKS.filter((b) => !records.some((r) => r.category === moduleCategory(b))).map((b) => b.title), []);

  // A choice finds its options by a tag among the traits ("psychic-conscious-mind")
  const traits = new Set(records.flatMap((r) => r.data?.traits || []).map((t) => String(t).toLowerCase()));
  const tags = [...new Set([...JSON.stringify(records.map((r) => r.data?.choices || r.data?.features || [])).matchAll(/\^([a-z]+(?:-[a-z]+)+)\$/g)].map((m) => m[1]))];
  assert("every tag a choice looks for is on a record", tags.length > 20 && tags.filter((t) => !traits.has(t)), []);

  const shared = effects.filter((e) => {
    const fields = (e.rules || []).filter((rule) => rule.type === "choiceSet").map((rule) => rule.field);
    return new Set(fields).size < fields.length;
  });
  assert("an effect's choices each keep their own field", shared.map((e) => e.name).slice(0, 3), []);
  assert("nothing is in a folder", records.filter((r) => r.folderId || r.folder || r.folderPath).length, 0);
  assert("every record has an icon", records.filter((r) => r.recordType !== "journals" && !r.pages && !r.portrait).map((r) => r.name).slice(0, 3), []);

  section("Content module: licenses");
  assert(
    "the books under the Open Game License",
    ATTRIBUTIONS.filter((a) => a.license === "OGL" && a.book).map((a) => a.book).sort(),
    ["advanced-players-guide", "bestiary", "bestiary-2", "bestiary-3", "book-of-the-dead", "core-rulebook", "gamemastery-guide", "rage-of-elements", "secrets-of-magic"],
  );

  process.exit(summary() ? 1 : 0);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
