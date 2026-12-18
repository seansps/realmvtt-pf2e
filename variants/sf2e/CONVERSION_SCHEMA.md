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
- Action names the sheet knows: Computers: Recall Knowledge, Access Infosphere, Decipher Writing, Disable a Device, Hack, Operate Device. Piloting: Drive, Navigate, Plot Course, Run Over, Stop, Stunt, Take Control.

## Money

- 1 credit = 1 UPB = 1 sp (10 cp).
- Item prices: `data.price.value.credits` and `data.price.value.upb`. Don't convert to gp. Pathfinder coin keys (`pp`, `gp`, `sp`, `cp`) still count if an item has them.
- Characters and NPCs: `data.credits` and `data.upb`.
- Credsticks: Foundry keeps a character's credits on a credstick treasure item. For iconics and pregens, add those credits to `data.credits`. A credstick sold as gear can stay an item with a price.
- Kits: credits included in a kit go in `data.credits` on the kit item.

## Traits

- Either form works in the Starfinder build:
  - display names, as the PF2e conversion writes them ("Magazine 20", "Tracking 2", "Area Burst 10", "SRO");
  - Foundry's slugs ("magazine-20", "tracking-2", "area-burst-10", "sro").
- Pick one form and use it everywhere. Chat-tag tooltips find the description for either.
- All 380 traits in `packs/sf2e` have a description (`starfinderTraitDescriptions` in `rollhandlers/PF2e.js`).
- Weapon traits drive the rules, as in Foundry: `tech`, `analog`, `area-*`, `automatic`, `grenade`, `expend-N`, `tracking-N`, `magazine-N`. Keep them on the item.
- Expend can go in the `expend-N` trait or the weapon's `data.expend` field. Strikes and Area Fire use whichever is larger.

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

## Ammunition

- Ranged weapons go through the PF2e ammo check: a Strike needs ammo in the weapon row's Ammo count.
- Leave Starfinder magazine weapons as normal ranged weapons. Players set or select their ammo on the sheet, as for PF2e bows and firearms.
- Ammo and magazines from the equipment packs convert like PF2e ammunition.

## Spellcasting classes

The sheet builds spell entries and slot counts from the class (`CLASS_SPELLCASTING` in `rollhandlers/spell-entries.js`), matched by class name. The class names must stay exactly **Mystic**, **Technomancer** and **Witchwarper**.

- **Mystic:** spontaneous, Wisdom, 3/4 slots.
- **Witchwarper:** spontaneous, key attribute (Charisma or Intelligence), 3/4 slots.
- **Technomancer:** prepared arcane, Intelligence, 2/3 slots, a spell database.

Traditions come from class choices. Give each choice feature `data.flag` set to Foundry's ChoiceSet flag:

| Choice | `data.flag` | Option names (stored as slugs) |
|---|---|---|
| Connection | `connection` | Akashic, Elemental, Healing, Rhythm, Shadow |
| Paradox | `paradox` | Analyst, Anomaly, Gap Influenced, Precog |
| Programming Language | `programmingLanguage` | DPS++, FORTRUN, ServoShell, Viper |

- Keep the option names as above. The sheet maps their slugs to traditions; a `Tradition` line in the description also works.
- Focus entries are named Epiphany Spells (mystic), Magic Hacks (technomancer) and Warp Spells (witchwarper). Focus spells need the `focus` trait or category, as in PF2e.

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
