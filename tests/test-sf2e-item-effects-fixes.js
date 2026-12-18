// Tests for item/action effect chat card deduplication, standalone-only effect
// link extraction, equipEffect exclusion, and multi-copy equipEffect safety
// (inventory-tools.js, common.js).
// Run: node tests/test-sf2e-item-effects-fixes.js

const { createSandbox } = require("./sandbox");
const { assert, assertIncludes, assertNotIncludes, section, summary } = require("./test-helpers");

const ctx = createSandbox();
const state = ctx.__state;

function encodeLink(obj) {
  return JSON.stringify(obj).replace(/"/g, "&quot;");
}

function makeEffectLink(id, name, innerText = name) {
  const payload = {
    value: {
      _id: id,
      name,
      recordType: "effects",
      identified: true,
      unidentifiedName: name,
    },
    tooltip: name,
    type: "effects",
  };
  return `<record-link recordlink="${encodeLink(payload)}">${innerText}</record-link>`;
}

// Minimal richTextToMarkdown stub that mimics Realm VTT converting any
// surviving <record-link type="effects"> into a visible pill [PILL:NAME]
function mockRichTextToMarkdown(html) {
  return String(html || "")
    .replace(/<record-link\b[^>]*>([\s\S]*?)<\/record-link>/gi, (tag, text) => {
      const m = tag.match(/&quot;name&quot;:&quot;([^&]+)&quot;/);
      const label = (text || (m ? m[1] : "LINK")).trim();
      return `[PILL:${label}]`;
    })
    .replace(/<\/?p[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .trim();
}

function runUseInventoryItem(rec, itemIndex) {
  const path = `data.inventory.${itemIndex}`;
  const item = rec.data.inventory[itemIndex];
  const saved = {
    record: ctx.record,
    assetUrl: ctx.assetUrl,
    getValue: ctx.api.getValue,
    richTextToMarkdown: ctx.api.richTextToMarkdown,
    getToken: ctx.api.getToken,
    setValues: ctx.api.setValues,
    removeValue: ctx.api.removeValue,
    sendMessage: ctx.api.sendMessage,
  };
  const messages = [];
  ctx.record = rec;
  ctx.assetUrl = "";
  ctx.api.getValue = (p) => {
    if (p === path) return item;
    if (p === `${path}.data.description`) return item.data?.description || "";
    if (p === `${path}.data.spell`) return item.data?.spell || "";
    if (p === `${path}.data.count`) return item.data?.count ?? 1;
    return null;
  };
  ctx.api.richTextToMarkdown = mockRichTextToMarkdown;
  ctx.api.getToken = () => ({ _id: "tok-1", name: rec.name });
  ctx.api.setValues = () => {};
  ctx.api.removeValue = () => {};
  ctx.api.sendMessage = (msg) => messages.push(msg);
  try {
    ctx.useInventoryItem(path);
  } finally {
    ctx.record = saved.record;
    ctx.assetUrl = saved.assetUrl;
    ctx.api.getValue = saved.getValue;
    ctx.api.richTextToMarkdown = saved.richTextToMarkdown;
    ctx.api.getToken = saved.getToken;
    ctx.api.setValues = saved.setValues;
    ctx.api.removeValue = saved.removeValue;
    ctx.api.sendMessage = saved.sendMessage;
  }
  return messages.join("\n");
}

function runUseAction(rec, action) {
  const saved = {
    record: ctx.record,
    assetUrl: ctx.assetUrl,
    richTextToMarkdown: ctx.api.richTextToMarkdown,
    getToken: ctx.api.getToken,
    getTargets: ctx.api.getTargets,
    sendMessage: ctx.api.sendMessage,
  };
  const messages = [];
  ctx.record = rec;
  ctx.assetUrl = "";
  ctx.api.richTextToMarkdown = mockRichTextToMarkdown;
  ctx.api.getToken = () => ({ _id: "tok-1", name: rec.name });
  ctx.api.getTargets = () => [];
  ctx.api.sendMessage = (msg) => messages.push(msg);
  try {
    ctx.useAction(action);
  } finally {
    ctx.record = saved.record;
    ctx.assetUrl = saved.assetUrl;
    ctx.api.richTextToMarkdown = saved.richTextToMarkdown;
    ctx.api.getToken = saved.getToken;
    ctx.api.getTargets = saved.getTargets;
    ctx.api.sendMessage = saved.sendMessage;
  }
  return messages.join("\n");
}

// =========================================================================
section("1. Medpatch (Commercial) emits 1 effect button (no duplicate pill)");
// =========================================================================
{
  const medpatchEffId = "med-eff-1";
  const medpatchDesc =
    `<p>Apply a medpatch to regain 1d6 Hit Points and gain a +1 item bonus to saves against diseases and poisons.</p>\n<p>${makeEffectLink(medpatchEffId, "Medpatch")}</p>`;
  const medpatch = {
    _id: "med-1",
    name: "Medpatch (Commercial)",
    portrait: "/icons/scifi/equipment/medical/adhesive-bandage.webp",
    data: {
      type: "consumable",
      count: 2,
      traits: ["Consumable", "Healing", "Tech"],
      damage: { formula: "1d6", kind: "healing", type: "untyped" },
      description: medpatchDesc,
    },
  };
  const pc = { _id: "pc-1", name: "Nova", recordType: "characters", data: { inventory: [medpatch] } };

  const useEffects = ctx.getItemUseEffects(medpatch).map((e) => JSON.parse(e));
  assert("Medpatch extracts exactly 1 standalone use effect", useEffects, [{ _id: medpatchEffId, name: "Medpatch" }]);

  const card = runUseInventoryItem(pc, 0);
  assertIncludes("Medpatch chat card has Roll_Healing button", card, "```Roll_Healing");
  assertIncludes("Medpatch chat card has Apply_Medpatch button", card, "```Apply_Medpatch");
  assertNotIncludes("Medpatch chat card does NOT render duplicate [PILL:Medpatch]", card, "[PILL:Medpatch]");
  assert("Medpatch chat card has exactly 1 applyEffectButton call", (card.match(/applyEffectButton\(/g) || []).length, 1);
  assert("sheet item.data.description still retains its <record-link>", medpatch.data.description.includes("<record-link"), true);
}

// =========================================================================
section("2. Hypopen (Ultimate) & Grenades emit 0 bogus inline condition buttons");
// =========================================================================
{
  const hypopenEffId = "hypo-eff-1";
  const hypopenDesc = [
    "<p>This tiny cylinder contains specialized nanites that either</p>",
    "<ul>",
    `<li>Remove the ${makeEffectLink("c-fat", "Fatigued")} or ${makeEffectLink("c-par", "Paralyzed")} condition</li>`,
    `<li>Decrease the value of the ${makeEffectLink("c-clu", "Clumsy")} or ${makeEffectLink("c-sic", "Sickened")} condition by 1.</li>`,
    `<li>Allow you to become ${makeEffectLink("c-qui", "Quickened")} for 1 minute.</li>`,
    `<li><p>Grant you fast healing 10 for 1 minute. If you have the ${makeEffectLink("c-dra", "Drained")} condition, decrease its value by 1 instead.</p>\n<p>${makeEffectLink(hypopenEffId, "Hypopen (Quickened or Fast Healing)")}</p></li>`,
    "</ul>",
  ].join("");
  const hypopen = {
    _id: "hypo-1",
    name: "Hypopen (Ultimate)",
    data: {
      type: "consumable",
      count: 1,
      traits: ["Consumable", "Healing", "Tech"],
      description: hypopenDesc,
    },
  };
  const pc = { _id: "pc-1", name: "Nova", recordType: "characters", data: { inventory: [hypopen] } };

  const useEffects = ctx.getItemUseEffects(hypopen).map((e) => JSON.parse(e));
  assert("Hypopen extracts ONLY its standalone companion effect (0 inline conditions)", useEffects, [
    { _id: hypopenEffId, name: "Hypopen (Quickened or Fast Healing)" },
  ]);

  const card = runUseInventoryItem(pc, 0);
  assertIncludes("Hypopen card has Apply button for companion effect", card, "```Apply_Hypopen_(Quickened_or_Fast_Healing)");
  assertNotIncludes("Hypopen card has NO Apply_Fatigued button", card, "Apply_Fatigued");
  assertNotIncludes("Hypopen card has NO Apply_Paralyzed button", card, "Apply_Paralyzed");
  assertNotIncludes("Hypopen card has NO Apply_Clumsy button", card, "Apply_Clumsy");
  assertNotIncludes("Hypopen card has NO Apply_Sickened button", card, "Apply_Sickened");
  assertNotIncludes("Hypopen card has NO Apply_Drained button", card, "Apply_Drained");
  assertNotIncludes("Hypopen card strips standalone companion link pill", card, "[PILL:Hypopen (Quickened or Fast Healing)]");
  assertIncludes("Hypopen card keeps inline prose condition reference intact", card, "Remove the [PILL:Fatigued] or [PILL:Paralyzed] condition");

  // Grenade with inline prose condition link emits 0 useEffects
  const flashGrenade = {
    _id: "gren-1",
    name: "Flash Grenade",
    data: {
      type: "weapon",
      traits: ["Consumable", "Grenade", "Tech"],
      description: `<p>Targets become ${makeEffectLink("c-bli", "Blinded")} on a critical failure.</p>`,
    },
  };
  assert("Flash Grenade inline Blinded mention yields 0 useEffects", ctx.getItemUseEffects(flashGrenade), []);
}

// =========================================================================
section("3. PF2e Elixir of Life (Minor) emits 1 effect button + Roll_Healing");
// =========================================================================
{
  const elixirEffId = "elixir-eff-1";
  const elixirDesc =
    `<p>You regain 1d6 Hit Points and gain a +1 item bonus to saving throws against diseases and poisons for 10 minutes.</p>\n<p>${makeEffectLink(elixirEffId, "Effect: Elixir of Life")}</p>`;
  const elixir = {
    _id: "elixir-1",
    name: "Elixir of Life (Minor)",
    data: {
      type: "consumable",
      count: 1,
      traits: ["Alchemical", "Consumable", "Elixir", "Healing"],
      damage: { formula: "1d6", kind: "healing", type: "untyped" },
      description: elixirDesc,
    },
  };
  const pc = { _id: "pc-pf", name: "Valeros", recordType: "characters", data: { inventory: [elixir] } };

  const card = runUseInventoryItem(pc, 0);
  assertIncludes("PF2e Elixir has Roll_Healing", card, "```Roll_Healing");
  assertIncludes("PF2e Elixir has Apply_Effect:_Elixir_of_Life", card, "```Apply_Effect:_Elixir_of_Life");
  assertNotIncludes("PF2e Elixir has no duplicate [PILL:Effect: Elixir of Life]", card, "[PILL:Effect: Elixir of Life]");
  assert("PF2e Elixir has exactly 1 applyEffectButton", (card.match(/applyEffectButton\(/g) || []).length, 1);
  assert("PF2e Elixir stored description untouched", elixir.data.description, elixirDesc);
}

// =========================================================================
section("4. equipEffect exclusion on Use & multi-copy equip/unequip safety");
// =========================================================================
{
  const lightId = "light-flash-1";
  const equipJson = JSON.stringify({ _id: lightId, name: "Light: Flashlight (Commercial)" });
  const flashDesc = `<p>Casts bright light in a 20-foot cone.</p>\n<p>${makeEffectLink(lightId, "Light: Flashlight (Commercial)", "")}</p>`;
  const makeFlashlight = (id, carried) => ({
    _id: id,
    name: "Flashlight (Commercial)",
    data: {
      type: "equipment",
      count: 1,
      carried,
      bulk: { value: 0.1 },
      equipEffect: equipJson,
      description: flashDesc,
    },
  });

  // equipEffect is excluded from getItemUseEffects (no duplicate Use button on Candle/Radiant Star Mote)
  const mote = {
    _id: "mote-1",
    name: "Radiant Star Mote",
    data: {
      type: "consumable",
      equipEffect: equipJson,
      description: flashDesc,
    },
  };
  assert("getItemUseEffects excludes equipEffect _id", ctx.getItemUseEffects(mote), []);

  // Multi-copy safety in onItemEquippedFor
  const f1 = makeFlashlight("flash-1", "carried");
  const f2 = makeFlashlight("flash-2", "carried");
  const pc = {
    _id: "pc-1",
    name: "Nova",
    recordType: "characters",
    data: { inventory: [f1, f2], totalBulk: 0 },
  };
  const added = [];
  const removed = [];
  const saved = {
    record: ctx.record,
    getValue: ctx.api.getValue,
    getToken: ctx.api.getToken,
    addEffectById: ctx.api.addEffectById,
    removeEffectById: ctx.api.removeEffectById,
    setValues: ctx.api.setValues,
    onAddEditFeature: ctx.onAddEditFeature,
  };
  const tok = { _id: "tok-1", name: "Nova" };
  ctx.record = pc;
  ctx.api.getToken = () => tok;
  ctx.api.getValue = (p) => {
    const m = String(p).match(/^data\.inventory\.(\d+)(?:\.(.+))?$/);
    if (!m) return null;
    const it = pc.data.inventory[parseInt(m[1], 10)];
    if (!m[2]) return it;
    return m[2].split(".").reduce((cur, k) => (cur ? cur[k] : undefined), it);
  };
  ctx.api.addEffectById = (id) => added.push(id);
  ctx.api.removeEffectById = (id) => removed.push(id);
  ctx.api.setValues = () => {};
  ctx.onAddEditFeature = () => {};
  try {
    // Equip copy 1
    f1.data.carried = "equipped";
    ctx.onItemEquippedFor("data.inventory.0", "equipped");
    assert("equipping Flashlight 1 applies light effect", added, [lightId]);
    assert("no removal on equip", removed, []);

    // Equip copy 2
    f2.data.carried = "equipped";
    ctx.onItemEquippedFor("data.inventory.1", "equipped");
    assert("equipping Flashlight 2 applies light effect", added.length, 2);

    // Unequip copy 1 while copy 2 is still equipped -> effect MUST stay active
    f1.data.carried = "carried";
    ctx.onItemEquippedFor("data.inventory.0", "carried");
    assert("unequipping Flashlight 1 while Flashlight 2 stays equipped does NOT remove effect", removed, []);

    // Unequip copy 2 (last equipped copy) -> effect MUST be removed (even if stale record still shows f2 equipped)
    ctx.onItemEquippedFor("data.inventory.1", "carried");
    assert("unequipping last equipped Flashlight removes light effect", removed, [lightId]);

    // PF2e Torch single copy equip/unequip works cleanly
    const torchId = "pf2e-torch-light";
    const torch = {
      _id: "torch-1",
      name: "Torch",
      data: { type: "equipment", count: 1, carried: "equipped", equipEffect: JSON.stringify({ _id: torchId, name: "Item Effect: Torch" }) },
    };
    pc.data.inventory = [torch];
    added.length = 0;
    removed.length = 0;
    ctx.onItemEquippedFor("data.inventory.0", "equipped");
    ctx.onItemEquippedFor("data.inventory.0", "carried");
    assert("PF2e Torch adds on equip and removes on unequip", [added, removed], [[torchId], [torchId]]);
  } finally {
    ctx.record = saved.record;
    ctx.api.getValue = saved.getValue;
    ctx.api.getToken = saved.getToken;
    ctx.api.addEffectById = saved.addEffectById;
    ctx.api.removeEffectById = saved.removeEffectById;
    ctx.api.setValues = saved.setValues;
    ctx.onAddEditFeature = saved.onAddEditFeature;
  }
}

// =========================================================================
section("5. useAction strips duplicate standalone effect link paragraphs");
// =========================================================================
{
  const getEmId = "eff-get-em";
  const otherId = "eff-other";
  const actionDesc =
    `<p>Choose one enemy within 60 feet. Until the start of your next turn, it is ${makeEffectLink("c-og", "Off-Guard")} to your allies.</p>\n<p>${makeEffectLink(getEmId, "Get 'Em!")}</p>`;
  const action = {
    _id: "act-1",
    name: "Get 'Em!",
    data: {
      actions: "oneAction",
      traits: ["Auditory", "Envoy", "Linguistic"],
      effects: [JSON.stringify({ _id: getEmId, name: "Get 'Em!" })],
      description: actionDesc,
    },
  };
  const pc = { _id: "pc-1", name: "Nova", recordType: "characters", data: {} };

  const card = runUseAction(pc, action);
  assertIncludes("useAction emits Apply_Get_'Em! button", card, "```Apply_Get_'Em!");
  assertNotIncludes("useAction strips duplicate standalone [PILL:Get 'Em!]", card, "[PILL:Get 'Em!]");
  assertIncludes("useAction preserves inline Off-Guard prose link", card, "it is [PILL:Off-Guard] to your allies");
  assert("action.data.description on the sheet stays untouched", action.data.description, actionDesc);

  // A standalone link to a DIFFERENT effect NOT in action.data.effects is preserved
  const diffAction = {
    _id: "act-2",
    name: "Mixed Action",
    data: {
      actions: "oneAction",
      traits: [],
      effects: [JSON.stringify({ _id: getEmId, name: "Get 'Em!" })],
      description: `<p>Do a thing.</p>\n<p>${makeEffectLink(getEmId, "Get 'Em!")}</p>\n<p>${makeEffectLink(otherId, "Other Effect")}</p>`,
    },
  };
  const diffCard = runUseAction(pc, diffAction);
  assertNotIncludes("emitted effect pill stripped", diffCard, "[PILL:Get 'Em!]");
  assertIncludes("non-emitted effect pill preserved", diffCard, "[PILL:Other Effect]");
}

process.exitCode = summary() > 0 ? 1 : 0;
