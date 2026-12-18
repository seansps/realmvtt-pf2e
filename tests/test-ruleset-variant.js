// Tests for the Starfinder Second Edition variant (variants/sf2e): the
// build-time RULESET_VARIANT constant in common.js and the variant definition
// the ruleset compiler builds from.

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { createSandbox } = require("./sandbox");
const { assert, assertIncludes, section, summary } = require("./test-helpers");

const root = path.join(__dirname, "..");
const config = JSON.parse(fs.readFileSync(path.join(root, "ruleset.config.json"), "utf8"));
const variant = JSON.parse(fs.readFileSync(path.join(root, "variants/sf2e/variant.json"), "utf8"));
const common = fs.readFileSync(path.join(root, "rollhandlers/common.js"), "utf8");

// common.js as the compiler would emit it for a given variant id.
function isStarfinderFor(variantId) {
  const ctx = vm.createContext({});
  const code = common.split("__RULESET_VARIANT__").join(variantId);
  new vm.Script(`${code}\nthis.__result = isStarfinder();`).runInContext(ctx);
  return ctx.__result;
}

section("isStarfinder()");
{
  const ctx = createSandbox();
  assert("uncompiled source (old compiler) reads as Pathfinder", ctx.isStarfinder(), false);
  assert("pf2e build", isStarfinderFor("pf2e"), false);
  assert("base build without variantId", isStarfinderFor(""), false);
  assert("sf2e build", isStarfinderFor("sf2e"), true);
  assertIncludes("token appears exactly once in common.js", [common.split("__RULESET_VARIANT__").length - 1], 1);
}

// common.js as the compiler emits it, loaded on its own, for a variant id
function commonFor(variantId) {
  const ctx = vm.createContext({ console });
  ctx.api = { getSetting: () => "" };
  new vm.Script(common.split("__RULESET_VARIANT__").join(variantId)).runInContext(ctx);
  return ctx;
}

section("skills by build");
{
  const pf = commonFor("pf2e");
  const sf = commonFor("sf2e");
  const pfSkills = Object.keys(pf.getPathfinderSkills());
  assert("Pathfinder has 16 skills", pfSkills.length, 16);
  assert("Pathfinder has no Computers", pfSkills.includes("computers"), false);
  const sfSkills = sf.getPathfinderSkills();
  assert("Starfinder Computers is Int", sfSkills.computers, "int");
  assert("Starfinder Piloting is Dex", sfSkills.piloting, "dex");
  assert("Starfinder has 18 skills", Object.keys(sfSkills).length, 18);
  assert(
    "Pathfinder skill options unchanged (16, alphabetical)",
    pf.getAllSkillOptions().map((o) => o.value).join(","),
    "acrobatics,arcana,athletics,crafting,deception,diplomacy,intimidation,medicine,nature,occultism,performance,religion,society,stealth,survival,thievery",
  );
  assertIncludes("Starfinder skill options include Piloting", sf.getAllSkillOptions().map((o) => o.value), "piloting");
  assert("Pathfinder has no Computers actions", vm.runInContext("SKILL_ACTIONS.computers", pf), undefined);
  assertIncludes(
    "Starfinder Computers actions include Hack",
    vm.runInContext("SKILL_ACTIONS.computers.map((a) => a.name)", sf),
    "Hack",
  );
}

section("money by build");
{
  const pf = commonFor("pf2e");
  const sf = commonFor("sf2e");
  const pfRecord = { data: { gp: 2, sp: 5, cp: 0, pp: 0 } };
  assert("Pathfinder price format", pf.formatCp(250), "2 gp, 5 sp");
  assert("Pathfinder payment uses coins", JSON.stringify(pf.getCoinPayment(pfRecord, 150)), JSON.stringify({ "data.sp": 0, "data.gp": 1 }));
  const sfRecord = { data: { credits: 40, upb: 7 } };
  assert("Starfinder price format", sf.formatCp(250), "25 credits");
  assert("Starfinder rounds a part credit up", sf.formatCp(5), "1 credit");
  assert("Starfinder money is credits (UPB not spent)", sf.getCoinsCp(sfRecord), 400);
  assert("Starfinder payment takes credits", JSON.stringify(sf.getCoinPayment(sfRecord, 150)), JSON.stringify({ "data.credits": 25 }));
  assert("Starfinder can't overspend", sf.getCoinPayment(sfRecord, 401), null);
  assert("Starfinder refund adds credits", JSON.stringify(sf.getCoinRefund(sfRecord, 99)), JSON.stringify({ "data.credits": 49 }));
  const item = { data: { price: { value: { credits: 12, upb: 3 } } } };
  assert("credit prices count in copper", pf.getItemPriceCp(item), 150);
}

section("variant definition");
{
  assert("base build id", config.variantId, "pf2e");
  assert("variant name", variant.name, "Starfinder Second Edition");
  assert("default skin", variant.settings.skin, "starfinder");
  assert(
    "skin folder exists",
    fs.existsSync(path.join(root, "variants/sf2e/skins/starfinder/skin.json")),
    true
  );
  const baseKeys = config.settings.campaignSettings.map((s) => s.key);
  for (const key of variant.omitCampaignSettings) {
    assertIncludes(`omitted setting ${key} exists in the base`, baseKeys, key);
  }
  assert(
    "can import Pathfinder Second Edition modules",
    variant.compatibility.some((c) => c.rulesetId === "67d4f9fbb98576ed3ca8f314"),
    true
  );
}

process.exitCode = summary() > 0 ? 1 : 0;
