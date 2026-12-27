# Reviewing a book

You read every record of your files and compare its automation with its own
printed text. A script already caught what scripts can; you are here for what
they can't: a bonus of the wrong size, a choice nobody is asked, an effect that
is missing, a rule that applies when it shouldn't.

## Read

- `out/review/<slug>/NN-<type>.md`: your files. Read each whole, in parts, in
  order; don't search or sample. `[[label => code]]` is a button,
  `[[label -> type:Name]]` a link, `AUDIT` a script's finding, `CONVERTED` what
  another conversion of the same book has and we lack (a hint, not the truth).
  "(same as X: ...)" is a paragraph shown before.
- `../../../tools/realm-api/pf2e-audit/REFERENCE.md`, from "Record shapes" on:
  fields, predicates, values. `../../CLAUDE.md` has a section for each system.
- `../../modifier-list.html` (modifier types) and `ruleset.config.json`,
  `settings.effects` (effect rule types). `../../rollhandlers/common.js` settles
  what a rule does: check there before you use a type or option you haven't seen
  in `data/`. `grep` in `data/player-core*/` shows how our best records do it.

## Look for

1. **Accuracy.** Level, price, Bulk, traits, usage, damage, DCs, range, AC,
   Hit Points, saves, uses, duration against the text. A lesser, greater or
   major version often keeps the smaller one's number. A wrong number is always
   a fix.
2. **Automation the text calls for**: item and status bonuses, resistances,
   Speeds, senses, temporary Hit Points, runes, granted actions, and an effect
   for everything that lasts. Anything conditional gets a predicate; without one
   a bonus applies always, which is worse than none.
3. **Choices.** "Choose a damage type/skill/...": the record must ask.
4. **Buttons and links in the text**: every save, damage roll, healing roll and
   flat check a button; every condition and named spell, effect and item a link.
5. **Dead or doubled automation**: a predicate nothing produces, a rule the
   effect and the item both give, an effect no one can apply.
   Errors found again and again: a feat, feature or action whose effect exists
   but isn't in its `effects`; a sense, resistance or bonus that needs a form,
   stance or toggle and has no predicate; a "you become an expert/master" with
   no proficiency row; a version of an item missing what its smaller one has.
6. **Auras** are an aura effect plus the effect it gives, not a plain effect.

Not wanted: any change to the printed words; regeneration that heals by itself;
rules the table decides ("the GM might..."); an effect that only says what the
text says when nothing about it lasts or shows on a token.

## How things reach the table

- An item's `modifiers` work while it is equipped (and invested, if it must be).
  `equipEffect` puts an effect on the wearer while it is worn. The Use button
  (consumables, or `hasUseBtn: true`) posts the text with an Apply button for
  each effect in `data.useEffects` or alone in its own paragraph. `uses:
  {"max":1,"value":1}` counts them.
- An action, feat or feature posts an Apply button for each of `data.effects`.
  `frequency: {"max":1,"per":"PT10M"|"PT1H"|"day"|"round"}` counts uses.
- An item in use (equipped, and invested if it must be) lists its toggle and
  asks its `choices` like a feat does (new; older notes say it can't).
- `check:outcome:...` can't gate an effect's rule yet, and `self:negative-healing`
  works for a creature's own rules. Persistent damage in a modifier or rule is
  written `1d6 bleed-persistent`; `1d6 bleed` is ordinary damage.
- `toggleable: true` with `predicateValue: "slug"` is a switch on the sheet;
  `slug` is in the roll's options while it is on.
- A creature's abilities are `data.actions[Name].data`, with their own
  `modifiers` and `effects`.
- Poisons, diseases and curses run from `data.affliction`, already filled.
  Check its numbers; don't add effects for its stages.
- Spells roll from `data.damage`, `data.defense` and `data.heightening`; what a
  spell leaves on a creature is an effect named "Spell Effect: <Spell>", linked
  alone in the last paragraph of its text. If one exists and isn't linked, say
  so in your report (a script links them); if none exists and a rule could act
  on it, add it. Also check: heightened durations (in `data.heightening`), the
  Basic box (`data.defense.save.basic`) where the text gives none/half/full/
  double damage, and variable-action spells (`data.overlays`).
- Scripts take care of these in every book; don't write fixes for them: a bomb's
  printed item bonus to attack, doubled traits ("Volley-20", "Volley 20"),
  `basic` missing on a button labeled basic, `bleed` without `-persistent`, and
  staff spell names that aren't links.
- Values can use `@actor.level`, `@item.level`, `ternary(gte(@actor.level,5),2,1)`,
  `{floor(@actor.level/2)}`. A value that isn't a number needs quotes.

## Traps that cost other books

- `start_turn` and `end_turn` count the turns of the creature that HAS the
  effect. "Until the start of your next turn" on someone else is
  `start_applier_turn` 1 (a script did these; check odd ones), "until the end
  of your next turn" is `end_applier_turn` 2 on others, `end_turn` 2 on yourself.
- A penalty to Speed is `speedPenalty`, never `allPenalty` (that lowers checks
  and DCs).
- A bonus to the DC others roll against (Trip, Shove, Grapple) is `saveDCBonus`,
  not `saveBonus`.
- A creature's save against magic has the atom `magical`, not `item:magical`.
- A choice kept by an effect (`choiceSet`, `field: "data.effects.x"`) needs a
  name of its own, or two effects overwrite each other.
- `self:effect:untamed-form` matches "Spell Effect: Untamed Form" too.
- The platform ignores predicates on `override`, `addEffect`, `light` and
  `choiceSet` rules.
- An innate spell a record gives is a row of its `data.innateSpells`: don't
  write these (a separate pass does all of them), nor report them.
- A choice's field in a value is camelCase as the `choiceSet` names it:
  `@record.data.effects.glueBomb.modifier`, never with hyphens.
- A Speed change is `speedBonus`/`speedPenalty`, never an `override` of `speed`.
- An item's own damage modifier needs `"itemOnly": true`, or it adds to every
  weapon; critical-only damage needs `check:outcome:critical-success`.
- `item:trait:thrown` matches "Thrown 20", `item:trait:deadly` "Deadly d8".
- `@actor.level` works in a damage button's formula.
- Equipment with one printed Frequency counts its uses by itself.
- Darkvision from an effect takes two rules, `senses` (lights the map) and
  `sense` (writes the sheet). Give one; a script adds the other. Any other
  sense is `sense` alone. Greater darkvision is "Darkvision (Greater)".
- Creatures: `creatures.mjs` has already compared every one with the reference
  and put back ranged Strikes and ranges, spell ranks, rituals, Lore skills,
  gear, immunities, dropped modifiers and sized auras. Don't recheck those by
  hand; read what each ability does.
- A creature's abilities have switches now: `toggleable: true` with a
  `predicateValue` that a modifier's predicate names is listed on its sheet
  (`data.toggles`, written by the script). Use one for a state the GM turns on
  (a raised shell, Pack Attack). Never a predicate that is only the ability's
  own name without `toggleable`: it's always on. A condition the roll knows
  (`target:condition:off-guard`) needs no switch.
- `hp-percent` and `hp-remaining` work in predicates.
- `data.saveBonus` is a note unless it's a plain number; the ability named
  "+1 Status to All Saves vs. Magic" carries the modifier.
- An aura that changes what creatures inside can do (a penalty, a condition, a
  bonus, with no save first) is a pair: "Aura: X" with an `aura` rule whose
  `effectId` is the id of a second effect holding the rules. An aura that only
  asks for a save, or deals damage, shows its range: `effectId` is `""`.
  `effectId: "self"` and `NEEDS_RESOLUTION` do nothing: make it one or the other.
- A save is basic only when the text says basic, or its damage is halved on a
  success and doubled on a critical failure with nothing else printed.
- `"active": false` on a modifier is an opt-in the player ticks.
- A heritage's grants and choices sit in a feature in its `features`; a
  background can have its own `choices`.
- A Lore the player names: a choice with `isTextInput: true` and a `flag`, and a
  proficiency row (or trained skill) named `{flag:<flag>} Lore`; `{choice} Lore`
  is the feature's own first choice. "Up to half your level" in a choice's query
  is `{"$lte": "{actor|halfLevel}"}`, your level `{"$lte": "self:level"}`.
- A choice whose query is empty offers everything; "you gain one X feat of your
  choice" must ask which.
- "You gain the spellcasting benefits" is a proficiency row (`spellcasting`,
  rank 1 to 4), and a dedication that trains a class DC is one too (`classDC`).

## Write

One file per review file, `audited/<slug>/NN-<type>.json`: an array.

```json
[
  { "id": "9606043cf46612b0c93b9261", "name": "Achaekek's Kiss",
    "why": "Printed usage is held in 1 hand",
    "ops": [
      { "set": "data.usage", "to": "held-in-one-hand" },
      { "push": "data.modifiers", "row": { "type": "skillBonus", "field": "stealth", "modifierType": "item", "value": 1, "predicate": ["action:hide"] } },
      { "set": "data.modifiers[0].data.value", "to": "2" },
      { "remove": "data.modifiers[1]" },
      { "push": "data.useEffects", "row": { "name": "Effect: Example" } },
      { "button": "data.description", "find": "DC 25 basic Reflex save", "kind": "save", "save": "reflex", "dc": 25, "basic": true },
      { "button": "data.description", "find": "6d6 fire", "kind": "damage", "formula": "6d6 fire" },
      { "button": "data.description", "find": "frightened 2", "kind": "link", "type": "effects", "name": "Frightened", "value": 2 },
      { "unlink": "data.description", "find": "Label of a wrong link" },
      { "mend": "data.description", "find": "Escape (Escapes)", "to": "Escapes", "reason": "doubled by the conversion" }
    ] },
  { "new": "effects", "name": "Example Cloak", "from": "<id of the record whose icon it takes>",
    "why": "The cloak's activation lasts 1 minute",
    "record": { "description": "<p>+2 status bonus to AC</p>", "duration": 1, "durationUnit": "minutes",
      "rules": [ { "type": "armorClassBonus-status", "value": 2, "data": { "predicate": ["origin:trait:evil"] } } ] } }
]
```

- `button` wraps words that are already there and leaves them as they are.
  Kinds: `save`, `damage` (`damageKind: "persistent"` too), `heal`, `skill`
  (`skill`, `dc`), `flat` (`dc`), `roll`, `link` (`type`, `name`, `value`). Text
  that occurs more than once needs `"nth": 2`. A save with no `dc` is the
  user's own.
- `set` on `data.traits` is enough; its rows (`traitsList`) follow by themselves.
- Rows by number or by name: `data.actions[Rend].data.modifiers`.
- A new effect's name is the item's or ability's own name. Its description is
  one short paragraph from the text. Then name it in a `useEffects` or `effects`
  push on its record. Look for an existing one first: `grep -h '"name":"X' data/*/effects.ndjson`.
- Lesser and greater versions each get the fix with their own numbers.
- `why` is one line and quotes the printed words that settle it.

Check with `node tools/importer/apply-audited.mjs --dry-run <your file>` from
the repo's root until nothing is refused. **Write only your own files in
`audited/`.** Don't run it without `--dry-run`, don't edit `data/`, the ruleset
or anything else, don't use git, and don't go online.

## Report

Reply with: records read, records fixed, effects added; then only what someone
else must act on: what the ruleset can't do (with the records it affects),
printed text that contradicts itself, and patterns a script should fix across
all books. No list of what you fixed; it is in your files.
