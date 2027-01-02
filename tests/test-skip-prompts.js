// Tests for the prompts whose cancel button is "Skip": skipping goes on to
// the next step. Realm's callback form of api.showPrompt never calls back on
// cancel, so these go through showSkippablePrompt (common.js).
// Run: node tests/test-skip-prompts.js (or via tests/run-all.js)

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { createSandbox, answerPrompt } = require("./sandbox");
const { assert, section, summary } = require("./test-helpers");

const root = path.join(__dirname, "..");
const ctx = createSandbox();
const runScript = (file) => {
  const html = fs.readFileSync(path.join(root, file), "utf8");
  new vm.Script(html.match(/<script>([\s\S]*?)<\/script>/)[1], { filename: file }).runInContext(ctx);
};
const copy = (value) => JSON.parse(JSON.stringify(value));

// Writes a valuesToSet payload into a copy of the record, as Realm does
function apply(record, values) {
  const next = copy(record);
  for (const [key, value] of Object.entries(values)) {
    const parts = key.split(".");
    let target = next;
    for (const part of parts.slice(0, -1)) {
      if (target[part] === undefined || target[part] === null) target[part] = {};
      target = target[part];
    }
    target[parts[parts.length - 1]] = value === undefined ? undefined : copy(value);
  }
  return next;
}

// The record the scripts read and write, and the prompts shown. Every prompt
// takes the next queued answer, or is skipped (null).
let stored = null;
let prompts = [];
let answers = [];
let writes = [];
const open = (record, queued = []) => {
  stored = copy(record);
  ctx.record = stored;
  prompts = [];
  answers = queued;
  writes = [];
};
const write = (values, callback) => {
  writes.push(values);
  stored = apply(stored, values);
  ctx.record = stored;
  if (typeof callback === "function") callback(copy(stored));
};
ctx.api.getRecord = (type, id, callback) => callback(copy(stored));
ctx.api.setValues = write;
ctx.api.setValuesOnRecord = (record, values, callback) => write(values, callback);
ctx.api.getRecordByTypeAndName = (type, name, callback) => callback({ _id: name, name, data: { type: "equipment" } });
ctx.api.showPrompt = (title, text, placeholder, options, query, callback, ok, cancel, count, repeats) => {
  prompts.push({ title, ok, cancel, count, repeats });
  return answerPrompt(callback, answers.length > 0 ? answers.shift() : null);
};
const character = (data = {}) => ({ _id: "pc", name: "Ezren", recordType: "characters", data: { level: 1, ...data }, fields: {} });

section("Every Skip button goes through showSkippablePrompt");
{
  const files = ["rollhandlers", "wizards/characters", "."].flatMap((dir) =>
    fs
      .readdirSync(path.join(root, dir))
      .filter((file) => /\.(js|html)$/.test(file))
      .map((file) => path.join(dir, file)),
  );
  const offenders = files.flatMap((file) => {
    const code = fs.readFileSync(path.join(root, file), "utf8");
    // The prompt call each "Skip" argument belongs to: the nearest one above
    // with the same or less indentation
    const lines = code.split("\n");
    return lines.flatMap((line, index) => {
      if (!/^\s*"Skip",$/.test(line)) return [];
      const indent = line.match(/^\s*/)[0].length;
      for (let i = index - 1; i >= 0; i--) {
        if (lines[i].trim() && lines[i].match(/^\s*/)[0].length < indent) {
          return /showSkippablePrompt\($/.test(lines[i]) ? [] : [`${file}:${index + 1}`];
        }
      }
      return [`${file}:${index + 1}`];
    });
  });
  assert("no api.showPrompt with a Skip button", offenders, []);
}

section("showSkippablePrompt");
{
  const heard = [];
  open(character(), [["a"]]);
  ctx.showSkippablePrompt("Title", "Text", "Pick...", [], null, (selected) => heard.push(selected), "Add", "Skip", 3, true);
  ctx.showSkippablePrompt("Title", "Text", "Pick...", [], null, (selected) => heard.push(selected));
  assert("the picks, then null for Skip", heard, [["a"], null]);
  assert("buttons, count and repeats passed on", prompts[0], { title: "Title", ok: "Add", cancel: "Skip", count: 3, repeats: true });
  assert("the defaults", prompts[1], { title: "Title", ok: "OK", cancel: "Skip", count: 1, repeats: false });
}

section("Buy Equipment: Take Class Kit");
{
  runScript("wizards/characters/step7.html");
  const wizard = character({ classes: [{ name: "Wizard", data: {} }], wizard: {} });
  const kit = ctx.getClassKit(wizard);
  assert("the wizard's kit has options", kit.options.length > 0, true);
  open(wizard);
  ctx.wizardTakeClassKit();
  assert("Skip takes the base kit", stored.data.wizard.items?.length, kit.items.length);
  assert("at its own price", stored.data.wizard.kitSpentCp, kit.priceCp);
  open(wizard, [["0"]]);
  ctx.wizardTakeClassKit();
  assert("an option is added and paid for", stored.data.wizard.kitSpentCp, kit.priceCp + kit.options[0].priceCp);
}

section("The wizard's Spells step");
{
  runScript("wizards/characters/spells.html");
  const wizard = character({
    classes: [{ _id: "class", name: "Wizard", recordType: "class", data: { publication: { remaster: true, title: "Pathfinder Player Core" }, features: [] } }],
    spellcasting: "1",
    int: 4,
    autoSpellcasting: true,
  });
  const values = {};
  ctx.updateSpellcastingEntries(wizard, values, ctx.syncSpellcastingEntries(wizard, values));
  open(apply(wizard, values));
  ctx.wizardChooseSpells();
  assert("each group asked once", prompts.length > 1, true);
  assert("the Still to choose line is refreshed at the end", /^Still to choose: /.test(stored.data.wizard?.spellsInfo || ""), true);

  const cleric = character({
    classes: [{ _id: "class", name: "Cleric", recordType: "class", data: { publication: { remaster: true, title: "Pathfinder Player Core" }, features: [] } }],
    spellcasting: "1",
    wis: 4,
    autoSpellcasting: true,
  });
  const clericValues = {};
  ctx.updateSpellcastingEntries(cleric, clericValues, ctx.syncSpellcastingEntries(cleric, clericValues));
  ctx.api.getRecordsByQuery = (type, query, callback) =>
    callback(["Heal", "Harm"].map((name) => ({ _id: name, name, data: { level: 1, traits: [] } })));
  open(apply(cleric, clericValues));
  let done = 0;
  ctx.promptSpellPicks("pc", () => done++);
  assert("the Divine Font was offered", prompts.some((prompt) => prompt.title === "Divine Font"), true);
  assert("skipping it goes on", done, 1);
}

section("Level up steps");
{
  runScript("characters-main.html");
  const slots = [{ _id: "slot", name: "Class Feat Slot", data: { type: "slot", featSlotType: "class", level: 5 } }];
  const sheet = character({ level: 5, str: 1, feats: slots, classes: [{ name: "Fighter", data: { trainedSkills: {} } }] });
  const steps = {
    "key attribute": (next) => ctx.promptFirstLevelKeyAttribute(["str", "dex"], next),
    "class skills": (next) => ctx.promptFirstLevelSkills(2, next),
    "attribute boosts": (next) => ctx.promptLevelUpBoosts(5, { boostCount: 4 }, next),
    "one attribute boost (Gradual Ability Boosts)": (next) => ctx.promptLevelUpBoosts(5, { boostCount: 1, boostSetLevel: 5 }, next),
    "skill increase": (next) => ctx.promptLevelUpSkillIncrease(5, next),
    "feat": (next) => ctx.promptLevelUpFeat("class", 5, next),
    "skill potency": (next) => ctx.promptAbpSkillPotency("pc", 3, { to: 1 }, next),
    "attribute apex": (next) => ctx.promptAbpApex("pc", next),
    "languages": (next) => ctx.promptNewLanguages(sheet, 1, "Languages", "", next),
    "Intelligence's skill and language": (next) => ctx.promptIntIncreaseGains(character({ int: 0 }), character({ int: 1, freeBoosts: ["int"] }), next),
  };
  for (const [name, step] of Object.entries(steps)) {
    open(sheet);
    let done = 0;
    step(() => done++);
    assert(`${name}: asked, skipped, on to the next step`, [prompts.length > 0, writes.length, done], [true, 0, 1]);
  }
}

section("Preparing a staff");
{
  const staff = {
    _id: "staff",
    name: "Staff of Fire",
    data: { type: "weapon", carried: "equipped", traits: ["Magical", "Staff"], description: "", uses: { value: 2, max: 2 } },
  };
  const entry = {
    _id: "entry",
    name: "Arcane Prepared Spells",
    data: { type: "prepared", tradition: "Arcane", numSpells1: 3, spells1: [{ _id: "row", name: "Force Barrage", data: { used: false } }] },
  };
  const pc = character({ spells: [entry], inventory: [staff] });
  ctx.getStaffSpells = (item, callback) => callback([]);
  ctx.syncItemSpells = (record, callback) => callback();
  let done = 0;
  open(pc);
  ctx.promptStaffPreparation("pc", () => done++);
  assert("Skip: on to Spell Blending", [prompts.length, done], [1, 1]);
  assert("no staff prepared, so yesterday's charges go", stored.data.inventory[0].data.uses.value, 0);
  done = 0;
  open(pc, [["staff"]]);
  ctx.promptStaffPreparation("pc", () => done++);
  assert("Skip on expending a spell: the staff is still prepared", [prompts.length, done, stored.data.inventory[0].data.uses.value], [2, 1, 1]);
  assert("and the spell isn't used", stored.data.spells[0].data.spells1[0].data.used, false);
}

process.exitCode = summary() > 0 ? 1 : 0;
