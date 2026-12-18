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
