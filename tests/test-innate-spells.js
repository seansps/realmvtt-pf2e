// Tests for innate spells given by feats, heritages and items
// (rollhandlers/innate-spells.js): the automatic entry per tradition, ranks
// and uses, a spell picked by a choice, at-will rows, and the entry going
// when its source does.
// Run: node tests/test-innate-spells.js (or via tests/run-all.js)

const { createSandbox } = require("./sandbox");
const { assert, section, summary } = require("./test-helpers");

const ctx = createSandbox();
const clone = (value) => JSON.parse(JSON.stringify(value));

const SPELLS = {
  dm: { _id: "dm", name: "Detect Magic", recordType: "spells", data: { level: 1, traits: ["Cantrip", "Detection"], isCantrip: true } },
  dark: { _id: "dark", name: "Darkness", recordType: "spells", data: { level: 2, traits: ["Darkness"] } },
  bless: { _id: "bless", name: "Bless", recordType: "spells", data: { level: 1, traits: ["Mental"] } },
};
const grant = (data) => ({ _id: `g-${data.spell?._id || "pick"}`, name: data.spell?.name || "Chosen", data });
const source = (name, rows, data = {}) => ({ _id: name, name, data: { level: 1, innateSpells: rows, ...data } });

let store = null;
const walk = (path) => {
  const keys = path.split(".");
  let at = store;
  for (const key of keys.slice(0, -1)) at = at[key] = at[key] || {};
  return [at, keys[keys.length - 1]];
};
Object.assign(ctx.api, {
  getRecord: (type, id, callback) => callback(type === "characters" ? clone(store) : SPELLS[id] ? clone(SPELLS[id]) : null),
  getRecordByTypeAndName: (type, name, callback) => callback(clone(Object.values(SPELLS).find((s) => s.name === name) || null)),
  setValuesOnRecord: (record, values, callback) => {
    for (const [path, value] of Object.entries(values)) {
      const [at, key] = walk(path);
      at[key] = clone(value);
    }
    if (callback) callback(clone(store));
  },
  addValuesToRecord: (record, path, values, callback) => {
    const [at, key] = walk(path);
    at[key] = [...(at[key] || []), ...clone(values)];
    if (callback) callback(clone(store));
  },
  removeValueFromRecord: (record, path, index, callback) => {
    const [at, key] = walk(path);
    at[key].splice(index, 1);
    if (callback) callback(clone(store));
  },
});
const sync = (data) => {
  store = { _id: "pc", name: "PC", recordType: "characters", data: { level: 5, cha: 1, spells: [], ...data }, fields: {} };
  let changed = null;
  ctx.syncInnateSpells(clone(store), (record, wrote) => {
    changed = wrote;
  });
  return changed;
};
const rows = (entry) => Object.keys(entry.data).filter((k) => /^(?:cantrips|spells\d+)$/.test(k)).flatMap((k) => entry.data[k].map((row) => `${k}:${row.name}:${row.data.atWill ? "at will" : row.data.maxUses}`)).join();

section("entries follow the character's records");
{
  const seer = { _id: "h", name: "Seer Elf", data: { features: [source("Seer Elf Features", [grant({ spell: { _id: "dm", name: "Detect Magic" }, tradition: "arcane", uses: "0" })])] } };
  const nightblood = source("Drow Magic", [grant({ spell: { _id: "dark", name: "Darkness" }, tradition: "occult", rank: "half", uses: "1" })]);
  assert("something was written", sync({ heritages: [seer], feats: [nightblood] }), true);
  assert("one entry per tradition", store.data.spells.map((e) => e.name).join(), "Arcane Innate Spells,Occult Innate Spells");
  assert("a cantrip is with the cantrips", rows(store.data.spells[0]), "cantrips:Detect Magic:at will");
  assert("half the level, rounded up", rows(store.data.spells[1]), "spells3:Darkness:1");
  assert("Charisma, at least trained", `${store.data.spells[1].data.attribute}|${store.data.spells[1].data.training}|${store.data.spells[1].data.type}`, "cha|1|innate");

  // A use spent stays spent, and a sync that changes nothing writes nothing
  store.data.spells[1].data.spells3[0].data.uses = 0;
  let wrote = null;
  ctx.syncInnateSpells(clone(store), (record, changed) => (wrote = changed));
  assert("nothing to do", `${wrote}|${store.data.spells[1].data.spells3[0].data.uses}`, "false|0");
  store.data.level = 7;
  ctx.syncInnateSpells(clone(store));
  assert("the rank follows the level, the use stays spent", `${rows(store.data.spells[1])}|${store.data.spells[1].data.spells4[0].data.uses}`, "spells4:Darkness:1|0");

  store.data.feats = [];
  ctx.syncInnateSpells(clone(store));
  assert("the feat gone, so is its entry", store.data.spells.map((e) => e.name).join(), "Arcane Innate Spells");
}

section("choices, levels, items");
{
  const pick = (made) => source("Celestial Magic", [grant({ fromChoice: "0", tradition: "divine", uses: "1" })], { choices: [{ _id: "c", data: { choices: made } }] });
  assert("a choice not made waits", sync({ feats: [pick([])] }), false);
  sync({ feats: [pick([JSON.stringify({ _id: "bless", name: "Bless" })])] });
  assert("the spell picked is given", rows(store.data.spells[0]), "spells1:Bless:1");
  const later = source("Later", [grant({ spell: { _id: "bless", name: "Bless" }, tradition: "divine", level: "9" })]);
  assert("not before its level", sync({ feats: [later] }), false);
  const ring = { ...source("Ring", [grant({ spell: { _id: "gone", name: "Bless" }, tradition: "arcane", uses: "0" })]) };
  ring.data = { ...ring.data, type: "equipment", carried: "equipped", traits: ["Invested"], invested: "false" };
  assert("an item waits to be invested", sync({ inventory: [ring] }), false);
  ring.data.invested = "true";
  sync({ inventory: [ring] });
  assert("its spell is found by name in this campaign", rows(store.data.spells[0]), "spells1:Bless:at will");
  assert("the player's own entries are left alone", (sync({ spells: [{ _id: "own", name: "Mine", data: { type: "innate", tradition: "Arcane", spells1: [] } }], inventory: [ring] }), store.data.spells.map((e) => e.name).join()), "Mine,Arcane Innate Spells");
}

section("printed variants");
{
  const rank = (text, level) => ctx.getInnateSpellRank(text, level);
  assert("steps by level", [rank("1;7:2;9:3", 5), rank("1;7:2;9:3", 8), rank("1;7:2;9:3", 20)].join(), "1,2,3");
  assert("one below half the level", rank("half-1", 9), 4);
  const either = source("Playful Magic", [
    { ...grant({ spell: { _id: "dark", name: "Darkness" }, tradition: "occult", uses: "1", pool: "day" }), _id: "a" },
    { ...grant({ spell: { _id: "bless", name: "Bless" }, tradition: "occult", uses: "1", pool: "day" }), _id: "b" },
  ]);
  sync({ feats: [either] });
  const cast = store.data.spells[0].data.spells2[0];
  assert("casting one spends the other", JSON.stringify(ctx.getInnatePoolValues(store, cast, 0)), '{"data.spells.0.data.spells1.0.data.uses":0}');
  const hourly = source("Astral Blink", [grant({ spell: { _id: "dark", name: "Darkness" }, tradition: "arcane", uses: "1", per: "PT1H" })]);
  sync({ feats: [hourly] });
  store.data.spells[0].data.spells2[0].data.uses = 0;
  assert("an hour brings it back", ctx.getLimitedUseRecharges(store, "hour")["data.spells.0.data.spells2.0.data.uses"], 1);
  assert("a round doesn't", ctx.getLimitedUseRecharges(store, "turnStart")["data.spells.0.data.spells2.0.data.uses"], undefined);
  const nymph = source("One With the Earth", [grant({ spell: { _id: "dark", name: "Darkness" }, tradition: "primal", predicate: '["heritage:dryad-nymph"]' })]);
  assert("only with its heritage", `${sync({ feats: [nymph] })}|${sync({ feats: [nymph], heritages: [{ _id: "h", name: "Dryad Nymph", data: {} }] })}`, "false|true");
}

process.exitCode = summary();
