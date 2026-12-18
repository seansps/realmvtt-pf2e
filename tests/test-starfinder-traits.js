// Tests for Starfinder Second Edition traits and languages (rollhandlers/PF2e.js):
// the Starfinder build adds its traits and language list, the Pathfinder build
// is unchanged.

const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { createSandbox } = require("./sandbox");
const { assert, assertIncludes, assertNotIncludes, section, summary } = require("./test-helpers");

const root = path.join(__dirname, "..");
const common = fs.readFileSync(path.join(root, "rollhandlers/common.js"), "utf8");
const pf2eScript = fs.readFileSync(path.join(root, "rollhandlers/PF2e.js"), "utf8");

// common.js and PF2e.js as the compiler emits them for a variant id.
function loadBuild(variantId) {
  const ctx = vm.createContext({ console });
  const fill = (code) => code.split("__RULESET_VARIANT__").join(variantId);
  new vm.Script(fill(common)).runInContext(ctx);
  new vm.Script(
    `${fill(pf2eScript)}
this.__api = { getTraitToolTip, getTraitOptions, getLanguageOptions, traitDescriptions, starfinderTraitDescriptions };`,
  ).runInContext(ctx);
  return ctx.__api;
}

const pf = loadBuild("pf2e");
const sf = loadBuild("sf2e");

section("Pathfinder build is unchanged");
{
  // Uncompiled source (an older compiler) reads as Pathfinder.
  const ctx = createSandbox();
  const sandbox = {
    getTraitToolTip: ctx.getTraitToolTip,
    getTraitOptions: ctx.getTraitOptions,
    getLanguageOptions: ctx.getLanguageOptions,
    traitDescriptions: vm.runInContext("traitDescriptions", ctx),
  };
  for (const [label, api] of [["pf2e build", pf], ["uncompiled", sandbox]]) {
    const keys = Object.keys(api.traitDescriptions);
    const options = api.getTraitOptions();
    assert(`${label}: trait options are exactly traitDescriptions`, options.map((o) => o.value), keys);
    assert(`${label}: no Starfinder-only trait in the dropdown`, options.some((o) => o.value === "Unwieldy"), false);
    assert(`${label}: Deadly keeps the Pathfinder text`, api.getTraitToolTip("Deadly d8"), api.traitDescriptions.Deadly);
    assert(`${label}: unknown trait echoes back`, api.getTraitToolTip("Tracking 2"), "Tracking 2");
    const languages = api.getLanguageOptions().map((o) => o.value);
    assert(`${label}: Taldane is the first common language`, languages[0], "Taldane");
    assertIncludes(`${label}: Golarion languages`, languages, "Wildsong");
    assertNotIncludes(`${label}: no Pact Common`, languages, "Pact Common");
  }
}

section("Starfinder build: traits");
{
  const values = sf.getTraitOptions().map((o) => o.value);
  for (const trait of ["Tech", "Analog", "Unwieldy", "Tracking", "Area", "Automatic", "Expend", "Mag", "Vesk", "Ysoki", "Solarian", "Grenade"]) {
    assertIncludes(`dropdown has ${trait}`, values, trait);
  }
  assert("every Pathfinder trait is still offered", Object.keys(pf.traitDescriptions).every((k) => values.includes(k)), true);
  assert("Tracking 2 resolves", sf.getTraitToolTip("Tracking 2"), sf.starfinderTraitDescriptions.Tracking);
  assert("Area Burst 10 resolves to Area", sf.getTraitToolTip("Area Burst 10"), sf.starfinderTraitDescriptions.Area);
  assert("Archaic is not taken for Arc", sf.getTraitToolTip("Archaic"), sf.starfinderTraitDescriptions.Archaic);
  assert("Expend 2 resolves", sf.getTraitToolTip("Expend 2"), sf.starfinderTraitDescriptions.Expend);
  assertIncludes("Deadly uses the Starfinder grade wording", [/elite and ultimate grade/.test(sf.getTraitToolTip("Deadly d8"))], true);
  assert("Tech keeps the shared description", sf.getTraitToolTip("Tech"), pf.traitDescriptions.Tech);
  assert("acronym labels stay together", sf.getTraitOptions().find((o) => o.value === "SRO")?.label, "SRO");
  const text = Object.values(sf.starfinderTraitDescriptions).join(" ");
  assert("no em dashes or Foundry markup in descriptions", /—|@UUID|@Check|\[\[|<p>/.test(text), false);
}

section("Starfinder build: languages");
{
  const options = sf.getLanguageOptions();
  const values = options.map((o) => o.value);
  assert("Pact Common is the first common language", options[0], { value: "Pact Common", label: "Pact Common (Common)" });
  for (const language of ["Vesk", "Ysoki", "Kasatha", "Lashunta", "Common"]) assertIncludes(`has ${language}`, values, language);
  for (const language of ["Taldane", "Wildsong", "Sakvroth"]) assertNotIncludes(`no ${language}`, values, language);
  assert("no duplicate languages", new Set(values).size, values.length);
}

section("trait slugs in chat tags resolve like display names");
{
  const vm = require("vm");
  const fs = require("fs");
  const path = require("path");
  const load = (variant) => {
    const ctx = vm.createContext({ console });
    ctx.api = { getSetting: () => "" };
    for (const f of ["rollhandlers/common.js", "rollhandlers/PF2e.js"]) {
      const code = fs.readFileSync(path.join(__dirname, "..", f), "utf8").split("__RULESET_VARIANT__").join(variant);
      new vm.Script(code).runInContext(ctx);
    }
    return ctx;
  };
  const pf = load("pf2e");
  const sf = load("sf2e");
  assert("Pathfinder: unchanged, a slug with no exact match stays itself", pf.getTraitToolTip("magazine-20"), "magazine-20");
  for (const [slug, name] of [["consumable", "Consumable"], ["deadly-d8", "Deadly d8"], ["agile", "Agile"]]) {
    assert(`Starfinder: ${slug} reads like ${name}`, sf.getTraitToolTip(slug), sf.getTraitToolTip(name));
  }
  for (const [slug, name] of [["magazine-20", "Magazine 20"], ["expend-1", "Expend 1"], ["area-cone", "Area Cone"], ["tracking-2", "Tracking 2"], ["tech", "Tech"]]) {
    assert(`Starfinder: ${slug} reads like ${name}`, sf.getTraitToolTip(slug), sf.getTraitToolTip(name));
  }
  assert("Starfinder: sro reads like SRO", sf.getTraitToolTip("sro"), sf.getTraitToolTip("SRO"));
  assert("an unknown word stays itself", pf.getTraitToolTip("damage"), "damage");
}

process.exitCode = summary() > 0 ? 1 : 0;
