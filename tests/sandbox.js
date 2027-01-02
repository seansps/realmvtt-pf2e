// Shared sandbox setup for loading PF2e rollhandler scripts in a VM context.
//
// common.js is the commonScript; the global scripts (PF2e.js, spells.js...)
// and the per-roll-type handlers share the same global scope at runtime, so
// they are all loaded into one context. The list is read from
// ruleset.config.json (otherSettings.commonScript, then otherSettings.scripts
// in order), so a newly registered script is loaded here without a test
// change, and a helper only the tests defined can't hide a missing one.
const fs = require("fs");
const vm = require("vm");

const rulesetDir = __dirname + "/..";

function getRulesetScriptFiles() {
  const config = JSON.parse(fs.readFileSync(rulesetDir + "/ruleset.config.json", "utf8"));
  const other = config.settings.otherSettings;
  return [other.commonScript, ...Object.values(other.scripts)].map((script) => script.file);
}

function createSandbox() {
  // state.lastSet captures the most recent api.setValuesOnTokenById payload so
  // tests can read the resulting curhp (and thus the damage actually applied).
  const state = { lastSet: null, messages: [], effects: [] };

  const api = {
    getValue: () => null,
    setValue: () => {},
    setValues: () => {},
    setValuesOnRecord: () => {},
    getRecord: () => {},
    getValueOnRecord: () => null,
    showNotification: () => {},
    showPrompt: () => {},
    sendMessage: (message) => {
      state.messages.push(message);
    },
    editMessage: () => {},
    getSetting: () => null,
    getTargets: () => [],
    getToken: () => null,
    getOtherTokens: () => [],
    getCover: () => null,
    getSelectedTokens: () => [],
    getSelectedOwnedTokens: () => [],
    getSelectedOrDroppedToken: () => [],
    getDistance: () => 5,
    roll: () => {},
    promptRoll: () => {},
    promptRollForToken: () => {},
    rollInstant: () => ({ total: 0 }),
    addEffect: (name) => {
      state.effects.push(name);
    },
    addEffects: (names) => {
      state.effects.push(...names);
    },
    floatText: () => {},
    playAnimation: () => {},
    openRecord: () => {},
    addValue: () => {},
    removeValue: () => {},
    setHidden: () => {},
    getCombatTracker: () => {},
    setValuesOnToken: () => {},
    setValuesOnTokenById: (id, recordType, values, cb) => {
      state.lastSet = values;
      if (cb) cb();
    },
  };

  const sandbox = {
    api,
    console,
    isGM: true,
    record: { data: {}, fields: {}, type: "characters", _id: "test" },
    dataPath: "",
    __state: state,
  };
  const ctx = vm.createContext(sandbox);

  // getNearestParentDataPath and generateUuid come from common.js, as live
  for (const file of getRulesetScriptFiles()) {
    const code = fs.readFileSync(rulesetDir + "/" + file, "utf8");
    new vm.Script(code, { filename: file }).runInContext(ctx);
  }

  return ctx;
}

// What api.showPrompt does with an answer, as Realm does it: the callback form
// never hears about the cancel button (null); without a callback it returns a
// promise, which resolves with null. The promise here settles at once, so
// tests can read the result on the next line.
function answerPrompt(callback, answer) {
  if (typeof callback === "function") {
    if (answer !== null) callback(answer);
    return undefined;
  }
  return { then: (onAnswer) => void onAnswer(answer) };
}

module.exports = { createSandbox, getRulesetScriptFiles, answerPrompt };
