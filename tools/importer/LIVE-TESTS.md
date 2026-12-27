# Live tests for the PF2e compendium and the ruleset changes behind it

Order: push the ruleset first, then upload the module. The module relies on new ruleset code (creature switches, innate spells, save DCs), so testing the module on the old ruleset will look broken. Use a fresh campaign.

## 1. Import (5 minutes)
1. In a new campaign, import **Core Rulebooks** (the first preset).
   - See: no folders, a License journal, records from Player Core, Player Core 2, GM Core and Monster Core only.
2. Import again and add **Guns & Gears**.
   - See: nothing is duplicated, and an item from Guns & Gears links to conditions already there.
3. Open the import dialog's **Legacy** group.
   - See: it is off by default.

## 2. Creatures (Monster Core, 15 minutes)
| Use | Do | See |
|---|---|---|
| **Wolf** | Open its sheet. Under Attacks, turn **Pack Attack** on, Strike, roll damage. Turn it off, repeat. | 1d4 extra damage only while it's on |
| **Animated Armor** | Deal 12 bludgeoning damage | Hardness blocks 9. Below half its 20 HP, or after a critical hit: no Hardness, and its AC drops by 4 |
| **Animated Armor** | Crit it with any Strike | The Construct Armor switch turns itself on |
| **Weretiger** | Look at its Strikes, then its switch | Jaws, claw and Fist (Humanoid Shape), each with its own icon |
| **Arboreal Warden** | Hit it with a battle axe, then a longsword | The axe triggers its weakness; the sword doesn't |
| **Ghoul Soldier** | Expose a character to its fever and advance to a stage that reads "as stage 2" | That stage deals stage 2's damage |
| **Troll** (Legacy: Bestiary) | Damage it, start its turn | One Regeneration card with an Apply Healing button, not two, and nothing automatic |
| **Graveknight** | Use Devastating Blast | A Start Recharge button (1d4 rounds) |
| Any creature with Trample or "against its class DC" | Click the save button with a **different** token selected | The DC is the creature's own, not the selected token's |
| **Sea Hag** | Open Coven | Nine named spells, each a link |

## 3. Saves (5 minutes)
1. Level 13 rogue (Greater Rogue Reflexes). Cast **Fireball** at them and fail the save. See: the card says half damage, and Apply by Saves deals half. A critical failure still deals double.
2. Any other character failing the same save takes full damage.

## 4. Spells and focus (10 minutes)
1. **Seer Elf** heritage. See: an "Arcane Innate Spells" entry appears with Detect Magic at will.
2. **First World Magic** (gnome). See: it asks for a cantrip, then lists it under "Primal Innate Spells".
3. **Domain Focus** or **Hex Focus**: spend 3 Focus Points and Refocus. See: all 3 come back. Without the feat, 1.
4. **Mystic Armor** while wearing leather armor. See: AC goes up only by the difference between the two item bonuses.

## 5. Feats and classes (10 minutes)
1. **Advanced Arcana** at level 12. See: it offers wizard feats up to level 6, not 10.
2. **Unburdened Iron** in full plate. See: no Speed penalty from the armor.
3. **Powerful Fist** (monk) with the sheet's Unarmed Strike. See: 1d6, not 1d4.
4. Kineticist, **Elemental Blast** with **Versatile Blasts** (Rage of Elements). See: fire offers cold as well. Dice go up at 5th, 9th, 13th, 17th.
5. A fighter with **Kineticist Dedication** at 9th. See: the blast is still 1 die until Improved Elemental Blast.

## 6. Items (10 minutes)
1. **Wounding Oil** (Treasure Vault) on a sword, then Strike. See: 1d6 persistent bleed, once.
2. **Lion's Shield**: Strike with the shield. See: 1d6 bludgeoning at +1, two dice.
3. A kickback firearm with Strength below +2, then with a **Tripod**. See: the -2 goes away.
4. Any worn item with a choice (equip or invest it). See: it asks once, and its switch appears in the character's list.
5. Treasure Vault, a few items at random. See: each has an icon, and none is in a folder.

## 7. Traits (1 minute)
Hover Holy, Commander, Guardian, Tactic, Thrall and "Two-hand-d8". See: each has a description.

If something is wrong, note the record's name, its book, and what you saw.
