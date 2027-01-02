// Tests for a new character's Hit Points: the creation wizard ends at the
// maximum, and a changed maximum never heals an existing character.
// Run: node tests/test-wizard-hit-points.js (or via tests/run-all.js)

const fs = require("fs");
const vm = require("vm");
const { createSandbox } = require("./sandbox");
const { assert, section, summary } = require("./test-helpers");

const ctx = createSandbox();
const step7 = fs.readFileSync(`${__dirname}/../wizards/characters/step7.html`, "utf8");
new vm.Script(step7.match(/<script>([\s\S]*?)<\/script>/)[1], { filename: "step7.html" }).runInContext(ctx);

const copy = (value) => JSON.parse(JSON.stringify(value));
let stored = null;
// Writes into the stored record, as Realm does
const write = (values, callback) => {
  for (const [key, value] of Object.entries(values)) {
    const parts = key.split(".");
    let target = stored;
    for (const part of parts.slice(0, -1)) {
      if (target[part] === undefined || target[part] === null) target[part] = {};
      target = target[part];
    }
    target[parts[parts.length - 1]] = value === undefined ? undefined : copy(value);
  }
  ctx.record = stored;
  if (typeof callback === "function") callback(copy(stored));
};
ctx.api.getRecord = (type, id, callback) => callback(copy(stored));
ctx.api.setValues = write;
ctx.api.setValuesOnRecord = (record, values, callback) => write(values, callback);
ctx.api.getValueOnRecord = (record, path) => path.split(".").reduce((value, key) => value?.[key], record);
let settings = {};
ctx.api.getSetting = (key) => settings[key] ?? "";

const elf = { _id: "elf", name: "Elf", data: { hp: 6, boosts: {}, flaws: {} } };
const wizardClass = {
  _id: "wizard",
  name: "Wizard",
  recordType: "class",
  data: { hp: 6, publication: { remaster: true, title: "Pathfinder Player Core" }, features: [], trainedSkills: {} },
};
const recalculate = () => ctx.onAddEditFeature(copy(stored), undefined, true);
const hitPoints = () => [stored.data.curhp, stored.data.hitpoints];

// The wizard's steps, each followed by the sheet's recalculation
function throughAttributes() {
  stored = { _id: "pc", name: "My First Wizard", recordType: "characters", data: { level: 1, ancestries: [elf], wizard: {} }, fields: {} };
  ctx.record = stored;
  recalculate();
  write({ "data.classes": [wizardClass], "data.keyAbility": "int" });
  recalculate();
  write({ "data.freeBoosts": ["con", "dex", "int", "wis"] });
  recalculate();
}

section("The creation wizard");
{
  throughAttributes();
  assert("the maximum: ancestry 6, class 6, Constitution 1", stored.data.hitpoints, 13);
  ctx.onStepEnd();
  assert("finishes at full Hit Points", hitPoints(), [13, 13]);
}

section("An existing character");
{
  write({ "data.curhp": 4, "data.freeBoostsLevel5": ["con", "str", "dex", "wis"], "data.level": 5 });
  recalculate();
  assert("a higher maximum doesn't heal", [stored.data.curhp, stored.data.hitpoints > 13], [4, true]);
}

section("The stamina variant");
{
  const usesStamina = ctx.usesStamina;
  ctx.usesStamina = () => true;
  throughAttributes();
  ctx.onStepEnd();
  assert("Hit Points, Stamina and Resolve are full", [stored.data.curhp, stored.data.stamina, stored.data.resolve], [
    stored.data.hitpoints,
    stored.data.staminaMax,
    stored.data.resolveMax,
  ]);
  ctx.usesStamina = usesStamina;
}

process.exitCode = summary() > 0 ? 1 : 0;
