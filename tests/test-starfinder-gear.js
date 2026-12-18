// Tests for Starfinder equipment grades (common.js) and Area Fire / Auto-Fire
// (area-fire.js), checked against Archives of Nethys (Player Core pg. 244,
// 250, 258; Area Fire and Auto-Fire actions) and Foundry's implementation.

const { createSandbox } = require("./sandbox");
const { assert, section, summary } = require("./test-helpers");

const ctx = createSandbox();

const weapon = (traits, extra = {}) => ({ name: "Laser Pistol", data: { type: "weapon", traits, range: 60, ...extra } });

section("weapon grades");
{
  const tactical = weapon(["tech", "magazine-20"], { grade: "tactical", runes: { potency: 2, striking: 2 } });
  assert("tactical: +1 tracking", ctx.getWeaponPotency(tactical), 1);
  assert("tactical: 1 die, runes ignored", ctx.getWeaponStriking(tactical), 0);
  assert("paragon: 4 dice", ctx.getWeaponStriking(weapon(["analog"], { grade: "paragon" })), 3);
  assert("no grade reads as commercial", ctx.getWeaponPotency(weapon(["tech"])), 0);
  assert("a Tracking trait counts", ctx.getWeaponPotency(weapon(["tech", "tracking-2"])), 2);
  assert("an unknown grade reads as commercial", ctx.getItemGradeData(weapon(["tech"], { grade: "x" })).grade, "commercial");
  const pathfinder = weapon(["deadly-d8"], { grade: "paragon", runes: { potency: 2, striking: 1 } });
  assert("a Pathfinder weapon keeps its runes (potency)", ctx.getWeaponPotency(pathfinder), 2);
  assert("a Pathfinder weapon keeps its runes (striking)", ctx.getWeaponStriking(pathfinder), 1);
  assert("a Pathfinder weapon has no grade", ctx.getItemGradeData(pathfinder), null);
  assert(
    "advanced adds 1,000 credits to the price",
    ctx.getItemPriceCp(weapon(["tech"], { grade: "advanced", price: { value: { credits: 50 } } })),
    10500,
  );
  assert("a specific item's price already includes it", ctx.getItemGradePriceCp(weapon(["tech"], { grade: "advanced", isSpecific: true })), 0);
  assert("superior raises the level to 10", ctx.getItemLevelWithGrade(weapon(["tech"], { grade: "superior", level: 1 })), 10);
}

section("armor and shield grades");
{
  const armor = { data: { type: "armor", traits: ["tech"], grade: "elite", acBonus: 3, runes: { potency: 3 } } };
  assert("elite armor: AC 3 + 2, no investment needed", ctx.getACForArmor(armor, { recordType: "characters", data: {} }), 5);
  assert("ultimate armor: resilient 2", ctx.getItemGradeData({ data: { ...armor.data, grade: "ultimate" } }).resilient, 2);
  const shield = { data: { type: "shield", traits: ["tech"], hardness: 5, hp: { value: 20, max: 20 } } };
  const toTactical = ctx.getShieldGradeValues(shield, "tactical");
  assert("tactical shield: Hardness +3", toTactical["data.hardness"], 8);
  assert("tactical shield: HP +46", toTactical["data.hp.max"], 66);
  assert("current HP rises with it", toTactical["data.hp.value"], 66);
  const back = ctx.getShieldGradeValues(
    { data: { ...shield.data, hardness: 8, hp: { value: 66, max: 66 }, gradeApplied: "tactical" } },
    "elite",
  );
  assert("tactical to elite adds the difference (base 20 + 80 HP)", [back["data.hardness"], back["data.hp.max"]], [10, 100]);
  assert("ultimate shield costs 80,000 credits (AoN)", ctx.getItemGradePriceCp({ data: { ...shield.data, grade: "ultimate" } }), 800000);
  assert("a Pathfinder shield isn't changed", JSON.stringify(ctx.getShieldGradeValues({ data: { type: "shield", traits: [] } }, "elite")), "{}");
}

section("Area Fire and Auto-Fire");
{
  const burst = ctx.getWeaponAreaFire(weapon(["tech", "area-burst-10", "expend-2"]));
  assert("area burst: Area Fire, 2 actions", [burst.action, burst.actions], ["area-fire", 2]);
  assert("area burst 10", [burst.shape, burst.size, burst.expend], ["burst", 10, 2]);
  const cone = ctx.getWeaponAreaFire(weapon(["tech", "area-cone"]));
  assert("area cone: the range increment", [cone.shape, cone.size], ["cone", 60]);
  const auto = ctx.getWeaponAreaFire(weapon(["tech", "automatic"], { range: 70 }));
  assert("automatic: cone of half the range, in 5s", [auto.action, auto.shape, auto.size], ["auto-fire", "cone", 35]);
  assert("automatic: expend 2 per target", auto.expendPerTarget, 2);
  const grenade = ctx.getWeaponAreaFire(weapon(["grenade"], { description: "<p>A 10-foot burst of fire.</p>" }));
  assert("grenade: 1 action, its burst", [grenade.actions, grenade.size], [1, 10]);
  assert("area weapons can only Area Fire", ctx.isAreaOnlyWeapon(weapon(["tech", "area-line"])), true);
  assert("automatic weapons still Strike", ctx.isAreaOnlyWeapon(weapon(["tech", "automatic"])), false);
  assert("a Pathfinder weapon can't Area Fire", ctx.getWeaponAreaFire(weapon(["deadly-d8"])), null);
  const record = { data: { classDC: 19 } };
  assert("DC: class DC + grade tracking", ctx.getAreaFireDC(record, weapon(["tech", "automatic"], { grade: "superior" })), 21);
  const pc = (inventory) => ({ recordType: "characters", data: { inventory } });
  const flame = weapon(["tech", "area-burst-5", "expend-2"], { ammo: 3 });
  const spend = ctx.getAreaFireAmmoValues(pc([flame]), flame, "data.inventory.0", ctx.getWeaponAreaFire(flame));
  assert("Area Fire spends its expend from the Ammo count", spend.values["data.inventory.0.data.ammo"], 1);
  const empty = weapon(["tech", "area-burst-5", "expend-2"], { ammo: 0 });
  assert("no ammo: refused", ctx.getAreaFireAmmoValues(pc([empty]), empty, "data.inventory.0", ctx.getWeaponAreaFire(empty)).values, null);
  const roto = weapon(["tech", "automatic"], { ammo: 10 });
  const rotoArea = ctx.getWeaponAreaFire(roto);
  assert("Auto-Fire: 2 per targeted creature", ctx.getAreaFireAmmoValues(pc([roto]), roto, "data.inventory.0", rotoArea, 3).values["data.inventory.0.data.ammo"], 4);
  const short = weapon(["tech", "automatic"], { ammo: 3 });
  const shortSpend = ctx.getAreaFireAmmoValues(pc([short]), short, "data.inventory.0", ctx.getWeaponAreaFire(short), 4);
  assert("Auto-Fire short on ammo: half the ammo's worth save", [shortSpend.values["data.inventory.0.data.ammo"], /only 1 of the 4 targets/.test(shortSpend.note)], [1, true]);
  assert("Auto-Fire with nothing targeted spends nothing", JSON.stringify(ctx.getAreaFireAmmoValues(pc([roto]), roto, "data.inventory.0", rotoArea, 0).values), "{}");
  assert("an Expend trait counts for Strikes too", ctx.getWeaponExpend(weapon(["expend-2"])), 2);
  const laser = { name: "Laser Rifle", data: { group: "laser", damage: { damageType: "fire" } } };
  const anim = ctx.getAreaFireAnimation(laser);
  assert("Area Fire: a laser fires 3 red bolt_3 beams with laser_1", [anim.animationName, anim.sound, anim.hue, anim.count], ["bolt_3", "laser_1", 0, 3]);
  assert("Area Fire: a weapon's own animation is kept, 3 times", ctx.getAreaFireAnimation({ name: "X", data: { animation: { animationName: "fire_1" } } }).count, 3);
  const look = (abilityName, damage, isRanged, group = "") => {
    const a = ctx.getAnimationFor({ abilityName, damage, isRanged, group });
    return [a.animationName, a.sound];
  };
  assert("a beam rifle uses laser_2", look("Numbing Beam Rifle", "cold", true, "cryo"), ["bolt_3", "laser_2"]);
  assert("a plasma sword slashes with laser_3", look("Plasma Sword", "fire", false, "sword"), ["slash_1", "laser_3"]);
  assert("a semi-auto pistol is a slug thrower: gun_1", look("Semi-Auto Pistol", "piercing", true, "projectile"), ["bullet_2", "gun_1"]);
  assert("a hardlight launcher isn't a gun", look("Hardlight Launcher", "bludgeoning", true, "projectile")[1] !== "gun_1", true);
  assert("a stellar cannon fires missiles", look("Stellar Cannon", "piercing", true, "projectile"), ["explosion_1", "explosive_1"]);
  assert("a caramel cannon isn't a gun", look("Caramel Cannon", "slashing", true, "projectile")[1] !== "gun_1", true);
  assert("a Pathfinder longsword is unchanged", look("Longsword", "slashing", false, "sword"), ["slash_1", "slash_2"]);
  assert("a grenade launcher isn't a grenade", ctx.isGrenadeWeapon({ name: "Grenade Launcher (Commercial)", data: { type: "weapon", group: "grenade", traits: ["tech"] } }), false);
  {
    let prompted = false;
    let sent = null;
    let card = "";
    const saved = { getTargets: ctx.api.getTargets, showPrompt: ctx.api.showPrompt, sendMessage: ctx.api.sendMessage, setValues: ctx.api.setValues, getToken: ctx.api.getToken, showNotification: ctx.api.showNotification };
    ctx.api.getTargets = () => [{ token: { _id: "a" } }, { token: { _id: "b" } }, { token: { _id: "c" } }];
    ctx.api.showPrompt = () => { prompted = true; };
    ctx.api.setValues = (values, cb) => { sent = values; cb && cb(); };
    ctx.api.sendMessage = (m) => { card = m; };
    ctx.api.getToken = () => null;
    ctx.api.showNotification = () => {};
    const rotolaser = weapon(["tech", "automatic"], { ammo: 10, range: 60 });
    ctx.performAreaFire({ _id: "pc", recordType: "characters", data: { classDC: 15, inventory: [rotolaser] } }, rotolaser, "data.inventory.0", "auto-fire");
    assert("Auto-Fire never prompts", prompted, false);
    assert("3 targets: expends 6", sent && sent["data.inventory.0.data.ammo"], 4);
    assert("the card says what was expended and for how many targets", /Expended 6 ammo: 2 per creature, 3 targets\./.test(card), true);
    Object.assign(ctx.api, saved);
  }
  {
    const P = (x) => JSON.parse(x);
    const d4 = P('["class:operative","target:mark:aim",{"not":"item:trait:area"},{"not":"feat:devastating-aim"}]');
    const d6 = P('["class:operative","target:mark:aim",{"not":"item:trait:area"},"feat:devastating-aim"]');
    const sharp = P('[{"not":"class:operative"},"feat:sharpshooter","target:mark:aim",{"not":"item:trait:area"}]');
    const op = new Set(["class:operative"]);
    const none = new Set();
    assert("operative: Aim d4 can apply (target unknown)", ctx.canPredicateEverApply(d4, op), true);
    assert("operative without Devastating Aim: the d6 Aim can't", ctx.canPredicateEverApply(d6, op), false);
    assert("operative: the Sharpshooter Aim can't", ctx.canPredicateEverApply(sharp, op), false);
    assert("no class: no Aim applies", [d4, d6, sharp].map((p) => ctx.canPredicateEverApply(p, none)), [false, false, false]);
    assert("Sharpshooter feat, not an operative: its Aim can", ctx.canPredicateEverApply(sharp, new Set(["feat:sharpshooter"])), true);
    assert("unknown atoms alone never hide a modifier", ctx.canPredicateEverApply(P('["target:mark:aim","item:ranged"]'), none), true);
  }
  {
    const aimPred = JSON.parse('["class:operative","target:mark:aim",{"lte":["target:range-increment",1]},{"not":"item:trait:area"},{"not":"feat:devastating-aim"}]');
    const traits = (extra) => new Set(["class:operative", "target:mark:aim", ...extra]);
    const pc = { _id: "pc", recordType: "characters", data: { level: 1 } };
    assert("Aim: marked target in the first range increment", ctx.evaluateEffectPredicate(aimPred, traits(["target:range-increment:1"]), pc, {}), true);
    assert("Aim: marked target in the second range increment gets no Aim damage", ctx.evaluateEffectPredicate(aimPred, traits(["target:range-increment:2"]), pc, {}), false);
    assert("Aim: distance unknown (adjacent or unmeasured) still counts", ctx.evaluateEffectPredicate(aimPred, traits([]), pc, {}), true);
  }
  assert("Pathfinder pistols keep the gun look", ctx.getAnimationFor({ abilityName: "Dueling Pistol", damage: "piercing", isRanged: true }).animationName, "bullet_2");
  assert("a Pathfinder weapon's Expend is its field", ctx.getWeaponExpend(weapon([], { expend: 3 })), 3);
  const npc = { name: "Area Fire", data: { bonus: 12, areaFire: { action: "area-fire", type: "cone", value: 30 } } };
  assert("NPC area attack: DC 10 + bonus", ctx.getNpcAreaFireLabel(npc), "Area Fire DC 22");
  assert("NPC area attack: its area", [ctx.getWeaponAreaFire(npc).shape, ctx.getWeaponAreaFire(npc).size], ["cone", 30]);
  assert("an NPC Strike has no area button", ctx.getNpcAreaFireLabel({ data: { bonus: 12 } }), "");
  const card = ctx.getAreaFireMessage({ _id: "r1", recordType: "characters" }, weapon(["tech", "automatic"]), "data.inventory.0", auto, 19, "");
  assert("the card uses the chat action icon", card.includes(":two-actions:") && !card.includes("[two-actions]"), true);
}

process.exitCode = summary() > 0 ? 1 : 0;
