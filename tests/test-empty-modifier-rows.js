#!/usr/bin/env node
// An equipped item whose modifier list holds rows with no data (left by bad
// data or an old list onchange) must not break modifier collection: rolls and
// recalcs still see the item's real modifiers.
//
// Run with: node tests/test-empty-modifier-rows.js

const { createSandbox } = require("./sandbox");
const { assert, section, summary } = require("./test-helpers");

const ctx = createSandbox();

section("getEffectsAndModifiersForToken skips modifier rows with no data");

const character = {
  _id: "pc",
  recordType: "characters",
  data: {
    inventory: [
      {
        _id: "ring",
        name: "Ring",
        data: {
          carried: "equipped",
          invested: "true",
          modifiers: [
            { data: { type: "skillBonus", valueType: "number", value: "1", field: "athletics", active: true } },
            { fields: { itemOnly: { hidden: false } } },
            null,
          ],
        },
      },
    ],
    features: [{ name: "Feat", data: { modifiers: [{ fields: { itemOnly: { hidden: false } } }] } }],
  },
  effects: [],
};
let threw = null;
try {
  ctx.getEffectsAndModifiersForToken(character, ["skillBonus"], "athletics");
} catch (e) {
  threw = e.message;
}
assert("no error on rows without data", threw, null);

process.exitCode = summary() > 0 ? 1 : 0;
