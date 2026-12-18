// Tests for Starfinder 2e / Pathfinder 2e sheet and UI fixes:
//   1. Vehicle abilities/weapons list inside vehicleProperties (npcs-main.html)
//   2. Spell Gem scrollProperties visibility (items-main.html)
//   3. clearSpell resets heightening instead of heightened (spell-list.html)
//   4. NPC UPB display hidden in PF2e and revealed in SF2e (npcs-inventory.html + variant.json)
//   5. Grenade count <-> ammo sync (attack-list.html + inventory-list.html)

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { createSandbox } = require("./sandbox");
const { assert, assertIncludes, section, summary } = require("./test-helpers");

const root = path.join(__dirname, "..");
const variant = JSON.parse(
  fs.readFileSync(path.join(root, "variants/sf2e/variant.json"), "utf8"),
);

function readSheet(relFile) {
  return fs.readFileSync(path.join(root, relFile), "utf8");
}

function applySf2ePatches(relFile, html) {
  let out = html;
  for (const patch of variant.patches) {
    if (patch.file !== relFile) continue;
    const expected = patch.count ?? 1;
    const parts = out.split(patch.find);
    assert(
      `SF2e patch matches ${expected}x in ${relFile}`,
      parts.length - 1,
      expected,
    );
    out = parts.join(patch.replace);
  }
  return out;
}

function extractScript(html) {
  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  if (!m) throw new Error("No <script> tag found");
  return m[1];
}

function getByPath(obj, p) {
  if (!p) return obj;
  return p.split(".").reduce((cur, part) => (cur == null ? undefined : cur[part]), obj);
}

function setByPath(obj, p, val) {
  const parts = p.split(".");
  let cur = obj;
  for (let i = 0; i < parts.length - 1; i++) {
    const k = parts[i];
    if (cur[k] == null || typeof cur[k] !== "object") cur[k] = {};
    cur = cur[k];
  }
  cur[parts[parts.length - 1]] = val;
}

function loadHtmlScript(relFile, { record, dataPath = "" } = {}) {
  const ctx = createSandbox();
  const writes = [];
  const added = [];
  ctx.record = record;
  ctx.dataPath = dataPath;
  ctx.api.getValue = (p) => getByPath(ctx.record, p);
  ctx.api.setValues = (values, cb) => {
    writes.push(values);
    for (const [k, v] of Object.entries(values)) {
      setByPath(ctx.record, k, v);
    }
    if (cb) cb(ctx.record);
  };
  ctx.api.setValue = (k, v, cb) => {
    writes.push({ [k]: v });
    setByPath(ctx.record, k, v);
    if (cb) cb(ctx.record);
  };
  ctx.api.addValue = (k, v, cb) => {
    added.push({ path: k, value: v });
    const list = getByPath(ctx.record, k) || [];
    list.push(v);
    setByPath(ctx.record, k, list);
    if (cb) cb(ctx.record);
  };
  ctx.api.showConfirm = (_title, _msg, _yes, _no, onConfirm) => {
    if (onConfirm) onConfirm();
  };
  const code = extractScript(readSheet(relFile));
  new vm.Script(code, { filename: relFile }).runInContext(ctx);
  return { ctx, writes, added };
}

section("1. Vehicle abilities/weapons in npcs-main.html");
{
  const pfHtml = readSheet("npcs-main.html");
  const sfHtml = applySf2ePatches("npcs-main.html", pfHtml);

  const vehicleBoxMatch = pfHtml.match(
    /<!-- Vehicle Properties -->[\s\S]*?<box field="vehicleProperties"[^>]*>([\s\S]*?)<\/box>/,
  );
  assert("vehicleProperties box exists in npcs-main.html", Boolean(vehicleBoxMatch), true);
  const vehicleBoxHtml = vehicleBoxMatch ? vehicleBoxMatch[1] : "";
  assertIncludes(
    "vehicleProperties contains npc_actions_list bound to actions",
    vehicleBoxHtml,
    '<list listtype="npc_actions_list" field="actions"></list>',
  );
  assertIncludes(
    "vehicleProperties contains Add Ability button",
    vehicleBoxHtml,
    'field="addVehicleActionBtn"',
  );
  assertIncludes(
    "SF2e patched npcs-main.html preserves vehicle abilities list",
    sfHtml,
    'field="addVehicleActionBtn"',
  );
  assertIncludes(
    "SF2e patched npcs-main.html includes Computers and Piloting",
    sfHtml,
    '{"label": "Computers", "value": "Computers"}, {"label": "Piloting", "value": "Piloting"}',
  );

  // Runtime showHideFields on a vehicle NPC (Talon Strike Craft)
  const talon = {
    _id: "veh-talon",
    name: "Talon Strike Craft",
    recordType: "npcs",
    data: {
      type: "vehicle",
      level: 9,
      hitpoints: 140,
      curhp: 140,
      actions: [
        { _id: "a1", name: "Laser Cannon", data: { actionType: "action", actions: "twoActions" } },
        { _id: "a2", name: "Homing Shot", data: { actionType: "action", actions: "twoActions" } },
        { _id: "a3", name: "Hover", data: { actionType: "passive", actions: "" } },
      ],
    },
    fields: {},
    tabs: {},
  };
  const { ctx, writes, added } = loadHtmlScript("npcs-main.html", { record: talon });
  ctx.showHideFields();
  assert("vehicleProperties shown for vehicle", talon.fields.vehicleProperties.hidden, false);
  assert("sharedProperties stays hidden for vehicle", talon.fields.sharedProperties.hidden, true);
  assert("npcProperties stays hidden for vehicle", talon.fields.npcProperties.hidden, true);
  assert("hazardProperties stays hidden for vehicle", talon.fields.hazardProperties.hidden, true);
  assert("Spells tab hidden for vehicle", talon.tabs.Spells.hidden, true);
  assert("vehicle brokenThreshold computed", talon.data.brokenThreshold, 70);

  // Second run of showHideFields writes nothing (idempotent)
  const countBefore = writes.length;
  ctx.showHideFields();
  assert("vehicle showHideFields is idempotent on second run", writes.length, countBefore);

  // Adding a new ability from vehicleProperties appends to data.actions
  ctx.onAddAction("action");
  assert("onAddAction appends to vehicle data.actions", added.length, 1);
  assert("added action has actionType action", added[0].value.data.actionType, "action");

  // Standard NPC still hides vehicleProperties and shows sharedProperties
  const goblin = {
    _id: "npc-goblin",
    name: "Space Goblin",
    recordType: "npcs",
    data: { type: "npc", hitpoints: 15, curhp: 15 },
    fields: {},
    tabs: {},
  };
  const npcRun = loadHtmlScript("npcs-main.html", { record: goblin });
  npcRun.ctx.showHideFields();
  assert("vehicleProperties hidden for standard NPC", goblin.fields.vehicleProperties.hidden, true);
  assert("sharedProperties shown for standard NPC", goblin.fields.sharedProperties.hidden, false);
}

section("2. Spell Gem scrollProperties in items-main.html");
{
  const pfHtml = readSheet("items-main.html");
  const sfHtml = applySf2ePatches("items-main.html", pfHtml);
  assert(
    "PF2e consumableCategory does not add Spell Gem option",
    pfHtml.includes('{"label": "Spell Gem", "value": "spell-gem"}'),
    false,
  );
  assertIncludes(
    "SF2e consumableCategory includes Spell Gem option",
    sfHtml,
    '{"label": "Spell Gem", "value": "spell-gem"}',
  );

  // Spell Gem by itemCategory "spell-gem"
  const gemSlug = {
    _id: "gem-1",
    name: "Spell Gem (3rd-Rank Spell)",
    data: { type: "consumable", itemCategory: "spell-gem", spellLevel: 3, traits: ["Common", "Consumable", "Magical"] },
    fields: {},
  };
  const r1 = loadHtmlScript("items-main.html", { record: gemSlug });
  r1.ctx.showHideFields();
  assert("scrollProperties shown for itemCategory spell-gem", gemSlug.fields.scrollProperties.hidden, false);
  const w1 = r1.writes.length;
  r1.ctx.showHideFields();
  assert("items-main showHideFields is idempotent for spell-gem", r1.writes.length, w1);

  // Spell Gem by display category "Spell Gem"
  const gemTitle = {
    _id: "gem-2",
    name: "Spell Gem (1st-Rank Spell)",
    data: { type: "consumable", itemCategory: "Spell Gem", traits: ["Common", "Consumable"] },
    fields: {},
  };
  loadHtmlScript("items-main.html", { record: gemTitle }).ctx.showHideFields();
  assert("scrollProperties shown for itemCategory Spell Gem", gemTitle.fields.scrollProperties.hidden, false);

  // Spell Gem by trait ("Spell Gem" or "spell-gem")
  const gemTrait = {
    _id: "gem-3",
    name: "Custom Gem",
    data: { type: "consumable", itemCategory: "Other", traits: ["Common", "Spell Gem"] },
    fields: {},
  };
  loadHtmlScript("items-main.html", { record: gemTrait }).ctx.showHideFields();
  assert("scrollProperties shown for Spell Gem trait", gemTrait.fields.scrollProperties.hidden, false);

  // PF2e Scroll and Wand still show scrollProperties
  const scroll = {
    _id: "scr-1",
    name: "Scroll of Fireball",
    data: { type: "consumable", itemCategory: "Scroll", traits: ["Common", "Scroll"] },
    fields: {},
  };
  loadHtmlScript("items-main.html", { record: scroll }).ctx.showHideFields();
  assert("scrollProperties shown for Scroll", scroll.fields.scrollProperties.hidden, false);

  const wand = {
    _id: "wnd-1",
    name: "Wand of Heal",
    data: { type: "equipment", itemCategory: "Wand", traits: ["Common", "Wand"] },
    fields: {},
  };
  loadHtmlScript("items-main.html", { record: wand }).ctx.showHideFields();
  assert("scrollProperties shown for Wand", wand.fields.scrollProperties.hidden, false);

  // Regular consumables keep scrollProperties hidden
  const medpatch = {
    _id: "med-1",
    name: "Medpatch (Commercial)",
    data: { type: "consumable", itemCategory: "Other", traits: ["Common", "Consumable", "Healing", "Tech"] },
    fields: {},
  };
  loadHtmlScript("items-main.html", { record: medpatch }).ctx.showHideFields();
  assert("scrollProperties hidden for normal consumable", medpatch.fields.scrollProperties.hidden, true);

  // Grade dropdown shown for tech/analog weapons and hidden for non-tech/analog PF2e weapons
  const laser = {
    _id: "wpn-1",
    name: "Laser Rifle",
    data: { type: "weapon", group: "Laser", grade: "tactical", traits: ["Common", "Tech"] },
    fields: {},
  };
  loadHtmlScript("items-main.html", { record: laser }).ctx.showHideFields();
  assert("gradeBox shown for Tech weapon", laser.fields.gradeBox.hidden, false);
  assert("weaponProperties shown for weapon", laser.fields.weaponProperties.hidden, false);

  const longsword = {
    _id: "wpn-2",
    name: "Longsword",
    data: { type: "weapon", group: "Sword", traits: ["Common", "Versatile P"] },
    fields: { gradeBox: { hidden: false } },
  };
  loadHtmlScript("items-main.html", { record: longsword }).ctx.showHideFields();
  assert("gradeBox hidden for non-tech/analog PF2e weapon", longsword.fields.gradeBox.hidden, true);
}

section("3. clearSpell resets heightening in spell-list.html");
{
  const character = {
    _id: "pc-1",
    name: "Navasi",
    data: {
      spells: [
        {
          _id: "entry-1",
          name: "Arcane Prepared Spells",
          data: {
            type: "prepared",
            spells3: [
              {
                _id: "slot-3-0",
                name: "Fireball",
                data: {
                  type: "spell",
                  level: 3,
                  slotOrder: 0,
                  damage: [{ _id: "d1", data: { formula: "6d6", type: "fire" } }],
                  heightening: { type: "interval", interval: 1, damage: [{ _id: "h1", data: { formula: "2d6" } }] },
                  overlays: [{ _id: "o1", name: "Overlay" }],
                },
              },
            ],
          },
        },
      ],
    },
  };
  let callbackCalled = false;
  const { ctx, writes } = loadHtmlScript("spell-list.html", {
    record: character,
    dataPath: "data.spells.0.data.spells3.0.data.clearBtn",
  });
  ctx.clearSpell(() => {
    callbackCalled = true;
  }, false);

  assert("clearSpell called callback", callbackCalled, true);
  assert("clearSpell wrote slot update", writes.length, 1);
  const cleared = character.data.spells[0].data.spells3[0];
  assert("cleared row type is slot", cleared.data.type, "slot");
  assert("cleared row resets heightening to null", cleared.data.heightening, null);
  assert("cleared row does not write typo key heightened", Object.prototype.hasOwnProperty.call(cleared.data, "heightened"), false);
  assert("cleared row resets damage and overlays", [cleared.data.damage, cleared.data.overlays], [null, null]);
  assert("cleared row preserves slot rank", cleared.data.level, 3);
}

section("4. NPC UPB display in npcs-inventory.html + variant.json");
{
  const pfHtml = readSheet("npcs-inventory.html");
  const sfHtml = applySf2ePatches("npcs-inventory.html", pfHtml);

  assertIncludes("PF2e npcs-inventory shows coinsBox", pfHtml, '<box field="coinsBox">');
  assertIncludes("PF2e npcs-inventory hides creditsBox", pfHtml, '<box field="creditsBox" hidden="true">');
  assertIncludes("PF2e npcs-inventory hides upbBox", pfHtml, '<box field="upbBox" hidden="true">');
  assertIncludes("npcs-inventory has UPB numberfield", pfHtml, '<numberfield placeholder="0" field="upb"></numberfield>');

  assertIncludes("SF2e npcs-inventory hides coinsBox", sfHtml, '<box field="coinsBox" hidden="true">');
  assertIncludes("SF2e npcs-inventory reveals creditsBox", sfHtml, '<box field="creditsBox">');
  assertIncludes("SF2e npcs-inventory reveals upbBox", sfHtml, '<box field="upbBox">');
  assert("SF2e npcs-inventory removes hidden from upbBox", sfHtml.includes('<box field="upbBox" hidden="true">'), false);
}

section("5. Grenade count <-> ammo sync in attack-list.html and inventory-list.html");
{
  // attack-list.html onAmmoChange
  const makeChar = () => ({
    _id: "pc-grenade",
    name: "Obozaya",
    data: {
      totalBulk: 1,
      inventory: [
        {
          _id: "frag-1",
          name: "Frag Grenade (Commercial)",
          data: { type: "weapon", group: "Grenade", count: 3, ammo: 2, traits: ["Common", "Area Burst 10", "Consumable", "Grenade", "Tech"] },
        },
        {
          _id: "trait-gren-1",
          name: "Custom Grenade",
          data: { type: "weapon", group: "Other", count: 4, ammo: 1, traits: ["Common", "Grenade"] },
        },
        {
          _id: "bomb-1",
          name: "Acid Flask",
          data: { type: "weapon", group: "Bomb", count: 5, ammo: 4, traits: ["Common", "Bomb", "Consumable"] },
        },
        {
          _id: "thrown-1",
          name: "Shooting Starknife",
          data: { type: "weapon", group: "Knife", count: 2, ammo: 1, traits: ["Common", "Thrown 20"] },
        },
        {
          _id: "rifle-1",
          name: "Laser Rifle",
          data: { type: "weapon", group: "Laser", count: 1, ammo: 10, traits: ["Common", "Tech"] },
        },
        {
          _id: "bat-1",
          name: "Battery (Commercial)",
          data: { type: "consumable", itemCategory: "Ammo", count: 2, uses: { max: 10, value: 10 } },
        },
        {
          _id: "pistol-1",
          name: "Laser Pistol",
          data: { type: "weapon", group: "Laser", count: 1, ammo: 2, ammoSelect: "bat-1", traits: ["Common", "Tech"] },
        },
      ],
    },
  });

  // 5a. attack-list.html: grenade by group updates its own count
  {
    const pc = makeChar();
    const { ctx } = loadHtmlScript("attack-list.html", {
      record: pc,
      dataPath: "data.inventory.0.data.ammo",
    });
    ctx.onAmmoChange();
    assert("attack-list syncs Grenade group ammo -> count", pc.data.inventory[0].data.count, 2);
  }
  // 5b. attack-list.html: grenade by trait updates its own count
  {
    const pc = makeChar();
    const { ctx } = loadHtmlScript("attack-list.html", {
      record: pc,
      dataPath: "data.inventory.1.data.ammo",
    });
    ctx.onAmmoChange();
    assert("attack-list syncs Grenade trait ammo -> count", pc.data.inventory[1].data.count, 1);
  }
  // 5c. attack-list.html: PF2e Bomb still syncs ammo -> count
  {
    const pc = makeChar();
    const { ctx } = loadHtmlScript("attack-list.html", {
      record: pc,
      dataPath: "data.inventory.2.data.ammo",
    });
    ctx.onAmmoChange();
    assert("attack-list still syncs Bomb ammo -> count", pc.data.inventory[2].data.count, 4);
  }
  // 5d. attack-list.html: weapon without ammoSelect (not bomb/grenade/thrown) does not touch count
  {
    const pc = makeChar();
    const { ctx, writes } = loadHtmlScript("attack-list.html", {
      record: pc,
      dataPath: "data.inventory.4.data.ammo",
    });
    ctx.onAmmoChange();
    assert("attack-list ignores non-self-consuming weapon without ammoSelect", [writes.length, pc.data.inventory[4].data.count], [0, 1]);
  }

  // 5e. inventory-list.html: Grenade group count -> ammo
  {
    const pc = makeChar();
    const { ctx } = loadHtmlScript("inventory-list.html", {
      record: pc,
      dataPath: "data.inventory.0.data.count",
    });
    ctx.onCountChange(5);
    assert("inventory-list syncs Grenade group count -> ammo", pc.data.inventory[0].data.ammo, 5);
  }
  // 5f. inventory-list.html: Grenade trait count -> ammo
  {
    const pc = makeChar();
    const { ctx } = loadHtmlScript("inventory-list.html", {
      record: pc,
      dataPath: "data.inventory.1.data.count",
    });
    ctx.onCountChange(6);
    assert("inventory-list syncs Grenade trait count -> ammo", pc.data.inventory[1].data.ammo, 6);
  }
  // 5g. inventory-list.html: PF2e Bomb and Thrown still sync count -> ammo
  {
    const pc = makeChar();
    loadHtmlScript("inventory-list.html", {
      record: pc,
      dataPath: "data.inventory.2.data.count",
    }).ctx.onCountChange(7);
    loadHtmlScript("inventory-list.html", {
      record: pc,
      dataPath: "data.inventory.3.data.count",
    }).ctx.onCountChange(3);
    assert("inventory-list still syncs Bomb and Thrown count -> ammo", [pc.data.inventory[2].data.ammo, pc.data.inventory[3].data.ammo], [7, 3]);
  }
  // 5h. inventory-list.html: Ammo count still updates selecting weapons
  {
    const pc = makeChar();
    loadHtmlScript("inventory-list.html", {
      record: pc,
      dataPath: "data.inventory.5.data.count",
    }).ctx.onCountChange(4);
    assert("inventory-list still syncs Ammo count -> selecting weapon ammo", pc.data.inventory[6].data.ammo, 4);
  }
}

section("6. All SF2e variant.json patches match cleanly");
{
  const files = [...new Set(variant.patches.map((p) => p.file))];
  for (const relFile of files) {
    applySf2ePatches(relFile, readSheet(relFile));
  }
}

process.exitCode = summary() > 0 ? 1 : 0;
