// Tests for SF2e & PF2e spell overlay rank propagation and summon filters
// (rollhandlers/spells.js and rollhandlers/summons.js):
//   - Focus spell overlays auto-heightening to ceil(level / 2) across levels 1-20
//   - Signature spell overlays preserving chosen castRank from promptSignatureRank
//   - Overlays not double-spending slots, focus points, or innate uses
//   - Summon filters: Animate Armor (SF2e & PF2e), Summon Robot (construct + tech),
//     hazard/vehicle exclusion, and SF2e/PF2e summon spell parity
// Run: node tests/test-sf2e-spells-summons-fixes.js   (or via tests/run-all.js)

const fs = require("fs");
const vm = require("vm");
const { createSandbox } = require("./sandbox");
const {
  assert,
  assertIncludes,
  assertNotIncludes,
  section,
  summary,
} = require("./test-helpers");

const ctx = createSandbox();
new vm.Script(fs.readFileSync(`${__dirname}/../rollhandlers/spells.js`, "utf8"), {
  filename: "spells.js",
}).runInContext(ctx);

// --- helpers ----------------------------------------------------------------

const copy = (value) => JSON.parse(JSON.stringify(value));
const getPath = (target, path) =>
  `${path}`.split(".").reduce((value, key) => value?.[key], target);
const setPath = (target, path, value) => {
  const keys = `${path}`.split(".");
  let at = target;
  for (const key of keys.slice(0, -1)) {
    if (at[key] === undefined || at[key] === null) at[key] = {};
    at = at[key];
  }
  at[keys[keys.length - 1]] = value;
};

let store = {};
let cards = [];
let rollPrompts = [];
let choicePrompts = [];
let notices = [];
let writes = [];

ctx.api.richTextToMarkdown = (text) => `${text || ""}`;
ctx.api.getValueOnRecord = (target, path) => getPath(target, path);
ctx.api.getValue = (path) => getPath(store[ctx.record?._id] || ctx.record, path);
ctx.api.getToken = () => null;
ctx.api.getTargets = () => [];
ctx.api.sendMessage = (message, roll, macros, tags) =>
  cards.push({ message, macros: macros || [], tags: tags || [] });
ctx.api.showNotification = (message, color, title) =>
  notices.push({ message, color, title });
ctx.api.promptRoll = (name, dice, modifiers, metadata, type) =>
  rollPrompts.push({ name, dice, modifiers: modifiers || [], metadata: metadata || {}, type });
ctx.api.showPrompt = (title, description, placeholder, options, query, cb) =>
  choicePrompts.push({ title, description, options, cb });
ctx.api.getRecord = (type, id, cb) => cb(store[id] ? copy(store[id]) : null);
ctx.api.setValuesOnRecord = (record, values, cb) => {
  writes.push(copy(values));
  const current = store[record._id] || copy(record);
  Object.entries(values || {}).forEach(([p, v]) => setPath(current, p, copy(v)));
  store[record._id] = current;
  if (typeof cb === "function") cb(copy(current));
};

function resetWith(record) {
  store = { [record._id]: copy(record) };
  ctx.record = copy(record);
  cards = [];
  rollPrompts = [];
  choicePrompts = [];
  notices = [];
  writes = [];
}

function runCardMacro(message, buttonPattern) {
  const re = new RegExp("```[^\\n]*" + buttonPattern + "\\n([\\s\\S]*?)```");
  const match = re.exec(message);
  if (!match) return false;
  new vm.Script(`(function () {\n${match[1]}\n})();`).runInContext(ctx);
  return true;
}

const dmgRow = (formula, type, extra = {}) => ({
  name: "Damage",
  recordType: "records",
  data: {
    formula,
    type,
    category: "",
    applyMod: false,
    kinds: ["damage"],
    ...extra,
  },
});

const intervalHeighten = (interval, formulas) => ({
  data: {
    type: "interval",
    interval,
    damage: formulas.map((formula) => ({ data: { formula } })),
  },
});

const makeSpell = (name, data) => ({
  _id: `spell-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`,
  name,
  recordType: "spells",
  data: {
    type: "spell",
    level: 1,
    traits: [],
    description: "",
    ...data,
  },
});

const makeOverlay = (name, data) => ({
  name,
  recordType: "spells",
  data: {
    type: "spell",
    level: 1,
    traits: [],
    description: "",
    ...data,
  },
});

// --- 1. Focus spell overlays auto-heighten to ceil(level / 2) ---------------

section("Focus spell overlays auto-heighten across levels 1-20");
{
  const infusion = makeSpell("Infusion", {
    level: 1,
    time: "1 to 3",
    traits: ["Uncommon", "Concentrate", "Focus", "Manipulate", "Mystic", "Vitality", "Void"],
    overlays: [
      makeOverlay("Infusion (1 Action, Touch)", {
        level: 1,
        time: "1",
        traits: ["Focus", "Vitality"],
        damage: [dmgRow("1d6", "vitality", { kinds: ["healing"] })],
        heightening: [intervalHeighten(1, ["1d6"])],
      }),
      makeOverlay("Infusion (2 Actions)", {
        level: 1,
        time: "2",
        traits: ["Focus", "Vitality"],
        damage: [dmgRow("1d6+6", "vitality", { kinds: ["healing"] })],
        heightening: [intervalHeighten(1, ["1d6+6"])],
      }),
    ],
  });

  const repairProtocols = makeSpell("Repair Protocols", {
    level: 1,
    time: "1",
    traits: ["Uncommon", "Focus", "Manipulate", "Technomancer"],
    overlays: [
      makeOverlay("Repair Protocols (1 Construct)", {
        level: 1,
        time: "1",
        damage: [dmgRow("1d8", "untyped", { kinds: ["healing"] })],
        heightening: [intervalHeighten(1, ["1d8"])],
      }),
      makeOverlay("Repair Protocols (2 Constructs)", {
        level: 1,
        time: "1",
        damage: [dmgRow("1d4", "untyped", { kinds: ["healing"] })],
        heightening: [intervalHeighten(1, ["1d4"])],
      }),
    ],
  });

  const elementalNova = makeSpell("Elemental Nova", {
    level: 6,
    time: "2",
    traits: ["Uncommon", "Concentrate", "Focus", "Manipulate", "Mystic"],
    overlays: [
      makeOverlay("Elemental Nova (Air, Electricity)", {
        level: 6,
        time: "2",
        defense: { save: { statistic: "reflex", basic: true } },
        damage: [dmgRow("11d6", "electricity")],
        heightening: [intervalHeighten(1, ["2d6"])],
        area: { value: 20, type: "burst" },
      }),
    ],
  });

  const warpWorld = makeSpell("Warp World", {
    level: 4,
    time: "2",
    traits: ["Uncommon", "Anchoring", "Concentrate", "Focus", "Manipulate", "Witchwarper"],
    overlays: [
      makeOverlay("Warp World (Supernova)", {
        level: 4,
        time: "2",
        defense: { save: { statistic: "reflex", basic: true } },
        damage: [
          dmgRow("1d6", "electricity", { category: "persistent" }),
          dmgRow("4d12", "fire"),
        ],
        heightening: [intervalHeighten(1, ["1d6", "1d12"])],
        area: { value: 10, type: "burst" },
      }),
    ],
  });

  const focusCaster = (level, slotKey, spells, pool = { focusPool: 0, focusPoolMax: 1 }) => ({
    _id: "pc-focus",
    name: "Chiskisk",
    recordType: "characters",
    fields: {},
    effects: [],
    effectIds: [],
    data: {
      level,
      wis: 4,
      int: 4,
      cha: 4,
      focusPool: pool.focusPool,
      focusPoolMax: pool.focusPoolMax,
      traits: [],
      spells: [
        {
          _id: "entry-focus",
          name: "Epiphany Spells",
          data: {
            type: "focus",
            tradition: "Divine",
            attribute: "wis",
            mod: 14,
            dc: 24,
            focusPool: pool.focusPool,
            focusPoolMax: pool.focusPoolMax,
            [slotKey]: spells,
          },
        },
      ],
    },
  });

  // Verify getCastingRank across all levels 1-20 for a focus spell overlay
  const levels = Array.from({ length: 20 }, (_, i) => i + 1);
  const actualRanks = levels.map((lvl) =>
    ctx.getCastingRank(
      focusCaster(lvl, "spells1", [infusion]),
      infusion.data.overlays[0],
      "data.spells.0.data.spells1.0.data.overlays.0",
    ),
  );
  const expectedRanks = levels.map((lvl) => Math.ceil(lvl / 2));
  assert("Infusion overlay auto-heightens to ceil(level/2) across levels 1-20", actualRanks, expectedRanks);

  // Hand-worked damage/healing across all 4 SF2e focus overlay spells
  const infL9 = focusCaster(9, "spells1", [infusion]);
  assert(
    "Infusion (1 Action) at level 9 (rank 5): 5d6 vitality",
    ctx.calculateSpellDamage(infL9, infusion.data.overlays[0], "data.spells.0.data.spells1.0.data.overlays.0").healingString,
    "5d6 vitality",
  );
  assert(
    "Infusion (2 Actions) at level 9 (rank 5): 5x (1d6+6 vitality)",
    ctx.calculateSpellDamage(infL9, infusion.data.overlays[1], "data.spells.0.data.spells1.0.data.overlays.1").healingString,
    Array(5).fill("1d6+6 vitality").join(" + "),
  );

  const repL7 = focusCaster(7, "spells1", [repairProtocols]);
  const repL19 = focusCaster(19, "spells1", [repairProtocols]);
  assert(
    "Repair Protocols (1 Construct) at level 7 (rank 4) and level 19 (rank 10)",
    [
      ctx.calculateSpellDamage(repL7, repairProtocols.data.overlays[0], "data.spells.0.data.spells1.0.data.overlays.0").healingString,
      ctx.calculateSpellDamage(repL7, repairProtocols.data.overlays[1], "data.spells.0.data.spells1.0.data.overlays.1").healingString,
      ctx.calculateSpellDamage(repL19, repairProtocols.data.overlays[0], "data.spells.0.data.spells1.0.data.overlays.0").healingString,
    ],
    ["4d8 heal", "4d4 heal", "10d8 heal"],
  );

  const novaL11 = focusCaster(11, "spells6", [elementalNova]);
  const novaL15 = focusCaster(15, "spells6", [elementalNova]);
  const novaL20 = focusCaster(20, "spells6", [elementalNova]);
  assert(
    "Elemental Nova overlay scales at levels 11 (rank 6), 15 (rank 8), 20 (rank 10)",
    [
      ctx.calculateSpellDamage(novaL11, elementalNova.data.overlays[0], "data.spells.0.data.spells6.0.data.overlays.0").damageString,
      ctx.calculateSpellDamage(novaL15, elementalNova.data.overlays[0], "data.spells.0.data.spells6.0.data.overlays.0").damageString,
      ctx.calculateSpellDamage(novaL20, elementalNova.data.overlays[0], "data.spells.0.data.spells6.0.data.overlays.0").damageString,
    ],
    ["11d6 electricity", "15d6 electricity", "19d6 electricity"],
  );

  const warpL7 = focusCaster(7, "spells4", [warpWorld]);
  const warpL13 = focusCaster(13, "spells4", [warpWorld]);
  const warpL19 = focusCaster(19, "spells4", [warpWorld]);
  const warpDmg = (rec) => {
    const res = ctx.calculateSpellDamage(rec, warpWorld.data.overlays[0], "data.spells.0.data.spells4.0.data.overlays.0");
    return [res.damageString, res.persistentDamage];
  };
  assert(
    "Warp World (Supernova) scales fire + persistent electricity at levels 7, 13, 19",
    [warpDmg(warpL7), warpDmg(warpL13), warpDmg(warpL19)],
    [
      ["4d12 fire", "1d6 electricity"],
      ["7d12 fire", "4d6 electricity"],
      ["10d12 fire", "7d6 electricity"],
    ],
  );

  // Full cast -> overlay click -> roll flow with only 1 focus point left
  const mystic = focusCaster(9, "spells1", [infusion], { focusPool: 0, focusPoolMax: 1 });
  resetWith(mystic);
  ctx.castSpell(copy(mystic), infusion, "data.spells.0.data.spells1.0");
  assert("parent focus cast spends 1 focus point and posts card", [store["pc-focus"].data.focusPool, cards.length, notices.length], [1, 1, 0]);
  const parentCard = cards[0].message;
  cards = [];
  writes = [];
  const clickedOverlay = runCardMacro(parentCard, "Infusion_1_Action_Touch");
  assert("focus overlay button runs without failing on 0 focus remaining", [clickedOverlay, cards.length, notices.length, writes.length], [true, 1, 0, 0]);
  assert("focus pool still spent once (not double-spent)", store["pc-focus"].data.focusPool, 1);

  const clickedHeal = runCardMacro(cards[0].message, "Roll_Healing");
  assert("focus overlay healing button rolls rank-5 healing (5d6 vitality)", [clickedHeal, rollPrompts[0]?.dice], [true, "5d6 vitality"]);
  assert(
    "focus overlay damageSource records castRank 5 and base slug infusion",
    [rollPrompts[0]?.metadata?.damageSource?.castRank, rollPrompts[0]?.metadata?.damageSource?.slug],
    [5, "infusion"],
  );
  assert(
    "getSpellCastContext on focus overlay reports castRank 5 and spellSlot false",
    ctx.getSpellCastContext(mystic, infusion.data.overlays[0], "data.spells.0.data.spells1.0.data.overlays.0"),
    { castRank: 5, spellSlot: false },
  );

  // Bonus check: applyMod: true reads the enclosing spellcasting entry's attribute on both regular and overlay spells
  const modSpell = makeSpell("Psychic Spark", {
    level: 1,
    damage: [dmgRow("1d4", "mental", { applyMod: true })],
    overlays: [makeOverlay("Psychic Spark (Amped)", { level: 1, damage: [dmgRow("1d8", "mental", { applyMod: true })] })],
  });
  const modCaster = focusCaster(1, "spells1", [modSpell]);
  assert(
    "applyMod adds casting attribute mod on regular and overlay spells",
    [
      ctx.calculateSpellDamage(modCaster, modSpell, "data.spells.0.data.spells1.0").damageString,
      ctx.calculateSpellDamage(modCaster, modSpell.data.overlays[0], "data.spells.0.data.spells1.0.data.overlays.0").damageString,
    ],
    ["1d4 + 4 mental", "1d8 + 4 mental"],
  );
}

// --- 2. Signature spell overlays preserve chosen castRank -------------------

section("Signature spell overlays preserve chosen castRank from promptSignatureRank");
{
  const heal = makeSpell("Heal", {
    level: 1,
    time: "1 to 3",
    signature: true,
    traits: ["Common", "Healing", "Manipulate", "Vitality"],
    overlays: [
      makeOverlay("Heal (1 Action, Touch)", {
        level: 1,
        time: "1",
        traits: ["Healing", "Vitality"],
        defense: { save: { statistic: "fortitude", basic: true } },
        damage: [dmgRow("1d8", "vitality", { kinds: ["damage", "healing"] })],
        heightening: [intervalHeighten(1, ["1d8"])],
      }),
      makeOverlay("Heal (vs. Living)", {
        level: 1,
        time: "2",
        traits: ["Healing", "Vitality"],
        damage: [dmgRow("1d8+8", "vitality", { kinds: ["healing"] })],
        heightening: [intervalHeighten(1, ["1d8+8"])],
      }),
    ],
  });

  const harm = makeSpell("Harm", {
    level: 1,
    time: "1 to 3",
    signature: true,
    traits: ["Common", "Manipulate", "Void"],
    overlays: [
      makeOverlay("Harm (vs. Living)", {
        level: 1,
        time: "2",
        traits: ["Void"],
        defense: { save: { statistic: "fortitude", basic: true } },
        damage: [dmgRow("1d8", "void", { kinds: ["damage"] })],
        heightening: [intervalHeighten(1, ["1d8"])],
      }),
    ],
  });

  const forceBarrage = makeSpell("Force Barrage", {
    level: 1,
    time: "1 to 3",
    signature: true,
    traits: ["Common", "Concentrate", "Force", "Manipulate"],
    overlays: [
      makeOverlay("Force Barrage (1 Action)", {
        level: 1,
        time: "1",
        traits: ["Force"],
        damage: [dmgRow("1d4+1", "force")],
        heightening: [intervalHeighten(2, ["1d4+1"])],
      }),
      makeOverlay("Force Barrage (2 Actions)", {
        level: 1,
        time: "2",
        traits: ["Force"],
        damage: [dmgRow("2d4+2", "force")],
        heightening: [intervalHeighten(2, ["2d4+2"])],
      }),
    ],
  });

  const spontaneousCaster = (spells1) => ({
    _id: "pc-spont",
    name: "Seoni",
    recordType: "characters",
    fields: {},
    effects: [],
    effectIds: [],
    data: {
      level: 9,
      cha: 4,
      wis: 4,
      int: 2,
      traits: [],
      spells: [
        {
          _id: "entry-spont",
          name: "Mystic Spells",
          data: {
            type: "spontaneous",
            tradition: "Divine",
            attribute: "wis",
            mod: 15,
            dc: 25,
            usedSpells1: 2,
            usedSpells2: 0,
            usedSpells3: 1,
            usedSpells4: 1,
            usedSpells5: 1,
            spells1,
          },
        },
      ],
    },
  });

  // Signature Heal chosen at Rank 4 (using the last Rank 4 slot)
  const healer = spontaneousCaster([heal]);
  resetWith(healer);
  ctx.castSpell(copy(healer), heal, "data.spells.0.data.spells1.0");
  assert("Signature Heal opens rank prompt with available ranks", choicePrompts[0]?.options.map((o) => o.value), ["1", "3", "4", "5"]);
  choicePrompts[0].cb(["4"]);
  assert("Rank 4 slot spent (1 -> 0) and parent card posted", [store["pc-spont"].data.spells[0].data.usedSpells4, cards.length], [0, 1]);
  assertIncludes("overlay macro preserves castRank: 4", cards[0].message, "castRank: 4");

  const healParentCard = cards[0].message;
  cards = [];
  writes = [];
  const ranHealOverlay = runCardMacro(healParentCard, "Heal_vs_Living");
  assert(
    "Heal (vs. Living) overlay casts cleanly even with 0 Rank 4 slots left",
    [ranHealOverlay, cards.length, notices.length, writes.length, store["pc-spont"].data.spells[0].data.usedSpells4],
    [true, 1, 0, 0, 0],
  );
  const ranHealRoll = runCardMacro(cards[0].message, "Roll_Healing");
  assert(
    "Heal (vs. Living) overlay rolls Rank 4 healing (4x 1d8+8 vitality)",
    [ranHealRoll, rollPrompts[0]?.dice, rollPrompts[0]?.metadata?.damageSource?.castRank, rollPrompts[0]?.metadata?.damageSource?.slug],
    [true, Array(4).fill("1d8+8 vitality").join(" + "), 4, "heal"],
  );

  // Signature Harm chosen at Rank 5
  const harmer = spontaneousCaster([harm]);
  resetWith(harmer);
  ctx.castSpell(copy(harmer), harm, "data.spells.0.data.spells1.0");
  choicePrompts[0].cb(["5"]);
  assert("Rank 5 slot spent (1 -> 0)", store["pc-spont"].data.spells[0].data.usedSpells5, 0);
  const harmParentCard = cards[0].message;
  cards = [];
  runCardMacro(harmParentCard, "Harm_vs_Living");
  assert("Harm (vs. Living) overlay casts cleanly", [cards.length, notices.length], [1, 0]);
  runCardMacro(cards[0].message, "Roll_Void_Damage");
  assert(
    "Harm (vs. Living) overlay rolls Rank 5 void damage (5d8 void)",
    [rollPrompts[0]?.dice, rollPrompts[0]?.metadata?.damageSource?.castRank, rollPrompts[0]?.metadata?.damageSource?.slug],
    ["5d8 void", 5, "harm"],
  );

  // Signature Force Barrage chosen at Rank 5 (+2 interval -> 2 steps above 1st -> 3x 2d4+2 force)
  const blaster = spontaneousCaster([forceBarrage]);
  resetWith(blaster);
  ctx.castSpell(copy(blaster), forceBarrage, "data.spells.0.data.spells1.0");
  choicePrompts[0].cb(["5"]);
  const fbParentCard = cards[0].message;
  cards = [];
  runCardMacro(fbParentCard, "Force_Barrage_2_Actions");
  assert("Force Barrage (2 Actions) overlay casts cleanly", [cards.length, notices.length], [1, 0]);
  runCardMacro(cards[0].message, "Roll_Force_Damage");
  assert(
    "Force Barrage (2 Actions) overlay rolls Rank 5 force damage (3x 2d4+2 force)",
    [rollPrompts[0]?.dice, rollPrompts[0]?.metadata?.damageSource?.castRank, rollPrompts[0]?.metadata?.damageSource?.slug],
    [Array(3).fill("2d4+2 force").join(" + "), 5, "force-barrage"],
  );

  // Non-signature spell in Rank 3 prepared slot: overlay does not hardcode castRank and does not mark overlay used
  const preparedHeal = makeSpell("Heal", { ...heal.data, signature: false });
  const preparedCaster = {
    _id: "pc-prep",
    name: "Kyra",
    recordType: "characters",
    fields: {},
    effects: [],
    effectIds: [],
    data: {
      level: 5,
      wis: 4,
      traits: [],
      spells: [
        {
          _id: "entry-prep",
          name: "Divine Prepared Spells",
          data: {
            type: "prepared",
            tradition: "Divine",
            attribute: "wis",
            mod: 11,
            dc: 21,
            spells3: [preparedHeal],
          },
        },
      ],
    },
  };
  resetWith(preparedCaster);
  ctx.castSpell(copy(preparedCaster), preparedHeal, "data.spells.0.data.spells3.0");
  assertNotIncludes("non-signature overlay macro does not force castRank", cards[0].message, "castRank:");
  const prepParent = cards[0].message;
  cards = [];
  writes = [];
  runCardMacro(prepParent, "Heal_vs_Living");
  assert("prepared overlay writes nothing and rolls Rank 3 healing", [writes.length, cards.length], [0, 1]);
  runCardMacro(cards[0].message, "Roll_Healing");
  assert("prepared Rank 3 Heal overlay heals 3x (1d8+8 vitality)", rollPrompts[0]?.dice, Array(3).fill("1d8+8 vitality").join(" + "));
}

// --- 3. Summons.js SF2e & PF2e summon filters -------------------------------

section("summons.js SF2e & PF2e summon filters");
{
  const summonSpell = (name, description, traits = ["Common", "Concentrate", "Manipulate", "Summon"]) => ({
    name,
    data: { traits, description },
  });

  // Animate Armor (SF2e) -> extracts "animated tech armor", omits level cap on named query, matches Level 4 Animated Tech Armor at Rank 4
  const sfAnimateArmor = summonSpell(
    "Animate Armor",
    '<p>You imbue your armor with a fragment of your own will, causing the outer plating to fly off you and assist in the fight of its own accord. You summon an <record-link recordlink="{}">Animated Tech Armor</record-link> to fight for you. The animated tech armor can use any abilities of the armor as if it were Activated and worn by it.</p><hr /><p><strong>Heightened (5th)</strong> The summoned armor has the aerial and elite adjustments.</p>',
  );
  const aaFilter = ctx.getSummonFilter(sfAnimateArmor);
  assert("SF2e Animate Armor extracts 'animated tech armor'", aaFilter, { traits: [], names: ["animated tech armor"] });
  const aaQuery = ctx.getSummonQuery(aaFilter, ctx.getSummonLevelCap(4));
  assert(
    "SF2e Animate Armor query matches by name without summon-trait level cap (L4 armor at rank 4)",
    aaQuery,
    { name: { $in: ["animated tech armor", "Animated Tech Armor", "Animated tech armor"] } },
  );

  // PF2e-style Animate Armor still extracts "animated armor"
  const pfAnimateArmor = summonSpell(
    "Animate Armor",
    "<p>You summon an animated armor to fight for you.</p>",
  );
  assert("PF2e Animate Armor extracts 'animated armor'", ctx.getSummonFilter(pfAnimateArmor), { traits: [], names: ["animated armor"] });

  // End-to-end showSummonPicker for SF2e Animate Armor finds Level 4 Animated Tech Armor at Rank 4
  const animatedTechArmor = {
    _id: "npc-ata",
    name: "Animated Tech Armor",
    data: { type: "npc", level: 4, size: "Medium", traits: ["Medium", "Common", "Construct", "Mindless", "Tech"] },
  };
  let lastQuery = null;
  let openedNpc = null;
  let pickerPrompt = null;
  ctx.api.getRecordsByQuery = (type, q, cb) => {
    lastQuery = q;
    cb([animatedTechArmor]);
  };
  ctx.api.showPrompt = (title, description, placeholder, options, value, cb) => {
    pickerPrompt = { title, description, options };
    cb(options[0].value);
  };
  ctx.api.openRecord = (rec) => (openedNpc = rec);
  cards = [];
  notices = [];
  ctx.showSummonPicker({
    spellName: "Animate Armor",
    rank: 4,
    filter: aaFilter,
    casterTokenId: "caster-1",
    casterName: "Dae",
  });
  assert("Animate Armor picker finds and opens Animated Tech Armor (level 4)", [openedNpc?._id, pickerPrompt?.options[0]?.label, notices.length], ["npc-ata", "Animated Tech Armor (level 4)", 0]);
  assert("Animate Armor query has no level <= 3 restriction", "data.level" in lastQuery, false);

  // Summon Robot strictly requires BOTH construct and tech traits
  const summonRobot = summonSpell(
    "Summon Robot",
    "<p>You summon a creature that has the tech trait and whose level is –1 to fight for you.</p><hr /><p><strong>Heightened</strong> As listed in the summon trait.</p>",
  );
  const robotFilter = ctx.getSummonFilter(summonRobot);
  assert("Summon Robot requires both construct and tech", robotFilter, { traits: ["construct", "tech"], matchAllTraits: true, names: [] });
  assert(
    "Summon Robot query uses $and for construct + tech",
    ctx.getSummonQuery(robotFilter, -1),
    {
      "data.level": { $lte: -1 },
      $and: [
        { "data.traits": { $regex: "^construct$", $options: "i" } },
        { "data.traits": { $regex: "^tech$", $options: "i" } },
      ],
    },
  );

  // Explicit AND-trait wording in description also produces matchAllTraits
  const explicitAnd = summonSpell(
    "Summon Cyberconstruct",
    "<p>You summon a creature that has the construct and tech traits and whose level is -1 to fight for you.</p>",
  );
  assert("explicit 'construct and tech traits' sets matchAllTraits", ctx.getSummonFilter(explicitAnd), { traits: ["construct", "tech"], matchAllTraits: true, names: [] });
  const typedNounAnd = summonSpell(
    "Summon Tech Construct",
    "<p>You summon a construct that has the tech trait and whose level is -1 to fight for you.</p>",
  );
  assert("explicit 'a construct that has the tech trait' sets matchAllTraits", ctx.getSummonFilter(typedNounAnd), { traits: ["construct", "tech"], matchAllTraits: true, names: [] });

  // Mixed SF2e NPC pool: Summon Robot includes ONLY Construct + Tech creatures, excluding non-construct tech NPCs, non-tech constructs, vehicles, and hazards
  const mixedPool = [
    { _id: "r1", name: "Repair-Class Security Robot", data: { type: "npc", level: -1, traits: ["Small", "Common", "Construct", "Robot", "Tech"] } },
    { _id: "r2", name: "Acsie Servitor", data: { type: "npc", level: -1, traits: ["Tiny", "Rare", "Construct", "Mindless", "Tech"] } },
    { _id: "h1", name: "Mechanizer Saboteur", data: { type: "npc", level: -1, traits: ["Medium", "Uncommon", "Android", "Humanoid", "Tech"] } },
    { _id: "u1", name: "Cybernetic Zombie", data: { type: "npc", level: -1, traits: ["Medium", "Common", "Mindless", "Tech", "Undead", "Zombie"] } },
    { _id: "f1", name: "Botnib", data: { type: "npc", level: -1, traits: ["Tiny", "Common", "Fey", "Gremlin", "Tech"] } },
    { _id: "c1", name: "Animated Fire Extinguisher", data: { type: "npc", level: -1, traits: ["Small", "Uncommon", "Construct", "Mindless"] } },
    { _id: "v1", name: "Hoverboard", data: { type: "vehicle", level: -1, traits: ["Medium", "Common", "Construct", "Tech"] } },
    { _id: "z1", name: "Orbital Mine", data: { type: "hazard", level: -1, traits: ["Large", "Common", "Construct", "Tech", "Trap"] } },
  ];
  const robotOptions = ctx.getSummonOptions(mixedPool, robotFilter);
  assert(
    "Summon Robot options strictly include Construct + Tech creatures only",
    robotOptions.map((o) => o.value),
    ["r2", "r1"],
  );
  assert(
    "Summon Construct still excludes vehicles and hazards while keeping non-tech constructs",
    ctx.getSummonOptions(mixedPool, { traits: ["construct"], names: [] }).map((o) => o.value),
    ["r2", "c1", "r1"],
  );

  // Summon Robot picker wording uses "and" instead of "or"
  pickerPrompt = null;
  ctx.api.getRecordsByQuery = (type, q, cb) => cb(mixedPool);
  ctx.showSummonPicker({
    spellName: "Summon Robot",
    rank: 1,
    filter: robotFilter,
    casterTokenId: "caster-1",
    casterName: "Navasi",
  });
  assert("Summon Robot prompt says 'construct and tech'", pickerPrompt?.description, "A construct and tech creature of level -1 or lower.");
  assert("Summon Robot picker filters client-side to only construct + tech creatures", pickerPrompt?.options.map((o) => o.value), ["r2", "r1"]);

  // Parity check across all other SF2e & PF2e summon spells + Incarnate exclusion
  const expectedFilters = [
    ["Phantasmal Minion", "<p>You summon a phantasmal minion. The minion is roughly the shape of a humanoid.</p>", { traits: [], names: ["phantasmal minion"] }],
    ["Summon Construct", "<p>You summon a creature that has the construct trait and whose level is –1 to fight for you.</p>", { traits: ["construct"], names: [] }],
    ["Summon Animal", "<p>You summon a creature that has the animal trait and whose level is –1 to fight for you.</p>", { traits: ["animal"], names: [] }],
    ["Summon Plant or Fungus", "<p>You summon a creature that has the plant or fungus trait and whose level is –1 to fight for you.</p>", { traits: ["plant", "fungus"], names: [] }],
    ["Summon Elemental", "<p>You summon a creature that has the elemental trait and whose level is 1 or lower to fight for you.</p>", { traits: ["elemental"], names: [] }],
    ["Summon Undead", "<p>You summon a creature that has the undead trait and whose level is –1 to fight for you.</p>", { traits: ["undead"], names: [] }],
    ["Summon Fiend", "<p>You summon a creature that has the fiend trait and whose level is 5 or lower to fight for you.</p>", { traits: ["fiend"], names: [] }],
    ["Summon Celestial", "<p>You summon a creature that has the celestial trait and whose level is 5 or lower to fight for you.</p>", { traits: ["celestial"], names: [] }],
    ["Summon Fey", "<p>You summon a creature that has the fey trait and whose level is –1 to fight for you.</p>", { traits: ["fey"], names: [] }],
    ["Summon Dragon", "<p>You summon a creature that has the dragon trait and whose level is 5 or lower to fight for you.</p>", { traits: ["dragon"], names: [] }],
    ["Summon Entity", "<p>You summon a creature that has the aberration trait and whose level is 5 or lower to fight for you.</p>", { traits: ["aberration"], names: [] }],
    ["Summon Monitor", "<p>You summon a creature that has the monitor trait and whose level is 5 or lower to fight for you.</p>", { traits: ["monitor"], names: [] }],
    ["Summon Giant", "<p>You summon a creature that has the giant trait and whose level is 5 or lower to fight for you.</p>", { traits: ["giant"], names: [] }],
    [
      "Summon Lesser Servitor",
      "<p>You summon a common celestial, fiend, or monitor of level –1. You can choose to instead summon a common animal of level –1.</p>",
      { traits: ["celestial", "fiend", "monitor", "animal"], names: [] },
    ],
  ];
  for (const [name, desc, expected] of expectedFilters) {
    assert(`${name}: filter matches`, ctx.getSummonFilter(summonSpell(name, desc)), expected);
  }

  // Incarnate spells (Summon Drift Prophet, Summon Giant Robot) are not summon-trait spells
  assert(
    "Incarnate spells without summon trait do not trigger summon picker",
    [
      ctx.isSummonSpell(summonSpell("Summon Drift Prophet", "<p>You call forth a spectra...</p>", ["Common", "Concentrate", "Incarnate", "Manipulate"])),
      ctx.isSummonSpell(summonSpell("Summon Giant Robot", "<p>You call forth a titanic robot...</p>", ["Common", "Concentrate", "Incarnate", "Manipulate"])),
    ],
    [false, false],
  );
}

process.exitCode = summary() > 0 ? 1 : 0;
