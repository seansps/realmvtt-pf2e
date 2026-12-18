# Starfinder Second Edition: data the ruleset expects

For whoever converts Foundry's `packs/sf2e` into the Starfinder 2e Content module. The Starfinder ruleset is this repo built with `--variant sf2e` (ruleset ID `6b253c074b8b3612b578cbf1`). It reads the same record types and fields as Pathfinder 2e, so the PF2e conversion's mapping (FoundryToRealm) applies unless this file says otherwise.

## Record types

Same as PF2e: `characters`, `npcs`, `actions`, `ancestry`, `backgrounds`, `class`, `feats`, `features`, `heritage`, `items`, `npc_attacks`, `spells`, `challenges`, plus effects, journals and tables. No new types.

## Skills

- Two extra skills: Computers (Int) and Piloting (Dex). Keys are `computers` and `piloting`, exactly like the PF2e skill keys.
- Characters: rank in `data.computers` / `data.piloting` (0-4), computed modifier in `data.computersMod` / `data.pilotingMod`.
- NPCs: entries in `data.skills` named `Computers` and `Piloting`, like other NPC skills.
- Proficiency grants (class, background, feat): the targets `computers` and `piloting`, like the other skills.
- Class DC proficiency targets use the class name in lowercase: `envoy`, `mechanic`, `mystic`, `operative`, `solarian`, `soldier`, `technomancer`, `witchwarper`.
- Skill checks in text: the existing `rollSkillCheck('computers', dc, ...)` and `rollSkillCheck('piloting', ...)` work. Map `@Check[computers|...]` the same way `@Check[thievery|...]` is mapped.
- Action names the sheet knows: Computers: Recall Knowledge, Access Infosphere, Decipher Writing, Hack, Operate Device. Piloting: Drive, Navigate, Plot Course, Stop, Stunt, Take Control.

## Money

- 1 credit = 1 UPB = 1 sp (10 cp).
- Item prices: `data.price.value.credits` and `data.price.value.upb`. Don't convert to gp. Pathfinder coin keys (`pp`, `gp`, `sp`, `cp`) still count if an item has them.
- Characters and NPCs: `data.credits` and `data.upb`.
- Credsticks: Foundry keeps a character's credits on a credstick treasure item. For iconics and pregens, add those credits to `data.credits`. A credstick sold as gear can stay an item with a price.
- Kits: credits included in a kit go in `data.credits` on the kit item.

## Traits

- Use the same trait strings the PF2e conversion writes.
- Traits with a number take the form "<Name> <value>": "Tracking 2", "Expend 2", "Mag 10", "Boost 1d6", "Area Burst 10".
- Keep acronyms in capitals: "SRO", "LFAN".
- All 380 traits in `packs/sf2e` have a description in the Starfinder build (`starfinderTraitDescriptions` in `rollhandlers/PF2e.js`). A trait spelled differently from its Foundry label won't find one.
- Weapon traits drive the rules, as in Foundry: `tech`, `analog`, `area`, `automatic`, `unwieldy`, `expend-N`, `mag-N`, `tracking-N`. Keep them on the item.

## Equipment grades

- Weapons, armor and shields with the `tech` or `analog` trait use a grade instead of runes. The ruleset applies it, matching Archives of Nethys (Player Core pg. 244, 250, 258) and Foundry:
  - weapons: tracking (item bonus to attacks and to the Area Fire DC) and damage dice;
  - armor: item bonus to AC and resilient bonus to saves, with no investment needed;
  - shields: added Hardness and HP;
  - price: the base price plus the grade's credits; level: at least the grade's level.
- Put Foundry's `system.grade` (`commercial`, `tactical`, `advanced`, `superior`, `elite`, `ultimate`, `paragon`) in `data.grade`. Leave potency and striking at 0 for tech and analog items.
- Prices: put the base (commercial) price in `data.price.value.credits`. The grade's cost is added at run time, as Foundry does. Set `data.isSpecific: true` for a specific item whose listed price already includes it.
- Shields: write Hardness and HP the way Foundry derives them (the base plus the grade's Hardness and HP), and set `data.gradeApplied` to the same grade. Changing the grade on the sheet then adds the difference.
- Weapon range: `data.range` in feet. Auto-Fire's cone and Area Fire's cone or line use it.

## Spell gems

- Consumables with category `spell-gem` (`data.itemCategory`) cast like scrolls.
- The spell goes in the same Spell field a scroll uses.

## NPC area attacks

- Foundry's NPC melee items with `system.action` "area-fire" or "auto-fire" become NPC attacks with `data.areaFire: { action, type, value, dc }`:
  - `type` and `value` come from `system.area`;
  - `dc` is 10 + `system.bonus.value`.
- Leave `data.bonus` empty on them so the row shows the Area Fire button instead of Strikes.
- Keep their traits and damage like any NPC attack.
- Character weapons need nothing extra. The `area-*`, `automatic` and `grenade` traits give them the Area Fire or Auto-Fire buttons.

## Conditions

- Glitching, Suppressed and Untethered aren't built into the ruleset. Ship them as effects in the module with exactly those names.
- Glitching takes a value, like Frightened.

## Languages

- The Starfinder language list is in `getLanguageOptions()` (`rollhandlers/PF2e.js`). Values are the display names, starting with "Pact Common".
- Use those names for ancestry and creature languages.

## Vehicles

- Vehicles are NPCs with `data.type` "vehicle", as in PF2e.
- Their `pilotingCheck` text ("Piloting (DC 30)") feeds the Vehicle Card. Piloting is now a real skill, so keep its name exactly "Piloting".

## Pathfinder content

- Starfinder campaigns can import Pathfinder 2e modules (compatibility, no remapping).
- The PF2e documents that Foundry copies into its Starfinder packs (`build/duplicates.json`) can come from the PF2e module instead of being duplicated.
