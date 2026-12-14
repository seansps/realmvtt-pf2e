// The Pathfinder skin is shared with the Pathfinder 1e ruleset, which ships
// its own copy (skins upload per ruleset). The two copies must stay the same:
// change both together. Skipped when the other repository isn't checked out
// next to this one (as in CI).
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");

const ours = path.join(__dirname, "..", "skins", "pathfinder", "skin.json");
const theirs = path.join(__dirname, "..", "..", "realmvtt-pf1e", "skins", "pathfinder", "skin.json");

JSON.parse(fs.readFileSync(ours, "utf8"));
if (fs.existsSync(theirs)) {
  assert.equal(
    fs.readFileSync(ours, "utf8"),
    fs.readFileSync(theirs, "utf8"),
    "skins/pathfinder/skin.json differs from realmvtt-pf1e's copy: change both together"
  );
  console.log("skin sync: ok");
} else {
  console.log("skin sync: skipped (realmvtt-pf1e not checked out)");
}
