// Innate spells a character's feats, features, heritage and items give
// ("You can cast Detect Magic as an arcane innate spell at will", Player Core
// pg. 298). Each such record has data.innateSpells, a list of rows:
//   { _id, name, data: {
//       spell: { _id, name } (or its JSON), or fromChoice: <index> for the
//         spell its own choice picked,
//       tradition: "arcane" (or "{flag:x}", a choice's flag),
//       rank: "" (the spell's own), "3", or "half" (half the level, rounded up),
//       uses: "1" a day, "0" at will,
//       level: "9" the character level it starts at (optional) } }
// An automatic entry per tradition ("Arcane Innate Spells", type innate,
// Charisma, at least trained: data.innateGrants) follows them. A cast spends
// a row's uses and daily preparations bring them back, as for any innate
// entry; an at-will row (data.atWill) spends none. Rows the player adds go in
// entries of their own. Loaded as one of the ruleset's scripts
// (ruleset.config.json, otherSettings.scripts).

const INNATE_TRADITIONS = ["arcane", "divine", "occult", "primal"];

function parseJsonObject(value) {
  if (value && typeof value === "object") return value;
  try {
    return JSON.parse(value || "null");
  } catch (e) {
    return null;
  }
}

// The records whose innate spells the character has now
function getInnateSpellSources(record) {
  const data = record?.data || {};
  const level = parseInt(data.level, 10) || 1;
  const ancestry = data.ancestries?.[0];
  const heritage = data.heritages?.[0];
  return [
    ancestry,
    ...(ancestry?.data?.features || []),
    heritage,
    ...(heritage?.data?.features || []),
    ...(data.backgrounds || []),
    ...(data.classes || []).flatMap((c) => (c?.data?.features || []).filter((f) => (parseInt(f?.data?.level, 10) || 0) <= level)),
    ...(data.feats || []),
    ...(data.bonusFeats || []),
    ...(data.actions || []),
    ...getActiveInventoryItems(record),
  ].filter((source) => (source?.data?.innateSpells || []).length > 0);
}

// The innate spells the character should have:
// [{ key, ref: { _id, name }, tradition, rank (0: the spell's own), uses,
// source }]. One whose choice isn't made yet waits.
function getInnateSpellGrants(record) {
  const level = parseInt(record?.data?.level, 10) || 1;
  return getInnateSpellSources(record).flatMap((source) =>
    source.data.innateSpells.flatMap((row, index) => {
      const grant = row?.data || {};
      if ((parseInt(grant.level, 10) || 0) > level) return [];
      const picks = source.data.choices || [];
      const chosen = grant.fromChoice !== undefined && grant.fromChoice !== "" ? picks[parseInt(grant.fromChoice, 10) || 0]?.data?.choices?.[0] : null;
      const ref = parseJsonObject(chosen || (grant.fromChoice === undefined || grant.fromChoice === "" ? grant.spell : null));
      if (!ref?.name) return [];
      const tradition = resolveChosenName(grant.tradition, record, source).toLowerCase().trim();
      return [
        {
          key: `${source._id || source.name}-${row._id || index}`,
          ref: { _id: ref._id || "", name: ref.name },
          tradition: INNATE_TRADITIONS.includes(tradition) ? tradition : "arcane",
          rank: grant.rank === "half" ? Math.ceil(level / 2) : parseInt(grant.rank, 10) || 0,
          uses: grant.uses === undefined || grant.uses === "" ? 1 : parseInt(grant.uses, 10) || 0,
          source: source.name || "",
        },
      ];
    }),
  );
}

function isInnateGrantsEntry(entry) {
  return entry?.data?.innateGrants === true;
}

// Whether there is anything to do, so other characters skip the reads
function hasInnateSpells(record) {
  return getInnateSpellSources(record).length > 0 || (record?.data?.spells || []).some(isInnateGrantsEntry);
}

function isCantripSpell(spell) {
  return spell?.data?.isCantrip === true || getTraitNameList(spell?.data?.traits || []).includes("cantrip") || String(spell?.data?.type || "").toLowerCase() === "cantrip";
}

// The list a granted spell goes in
function getInnateSpellList(grant, spell) {
  if (isCantripSpell(spell)) return "cantrips";
  const own = parseInt(spell?.data?.level, 10) || 1;
  return `spells${Math.min(10, Math.max(own, grant.rank || own))}`;
}

function buildInnateSpellRow(grant, spell, oldRow = null) {
  const atWill = grant.uses === 0;
  const isCantrip = isCantripSpell(spell);
  const stored = parseInt(oldRow?.data?.uses, 10);
  const used = Number.isFinite(stored) && parseInt(oldRow?.data?.maxUses, 10) === grant.uses ? Math.min(stored, grant.uses) : grant.uses;
  return {
    _id: `innate-${grant.key}`,
    name: spell.name,
    portrait: spell.portrait,
    recordType: "spells",
    data: {
      type: "spell",
      ...(spell.data || {}),
      uses: atWill ? 0 : used,
      maxUses: grant.uses,
      ...(atWill ? { atWill: true } : {}),
      innateGrant: { key: grant.key, spellId: spell._id || "", source: grant.source },
    },
    fields: {
      spellDetails: { hidden: false },
      spellSlot: { hidden: true },
      nameBox: { hidden: false },
      nameUsedBox: { hidden: true },
      innateBox: { hidden: isCantrip || atWill },
      signatureBox: { hidden: true },
      used: { hidden: true },
      // It goes when the feat does
      deleteBtn: { hidden: true },
    },
  };
}

function getInnateRows(entry) {
  return SPELL_RANK_LISTS.flatMap((list) => entry?.data?.[list] || []);
}

// The spell a row was made from, to make it again without a lookup
function getInnateSpellFromRow(row) {
  const { uses, maxUses, atWill, innateGrant, ...data } = row?.data || {};
  return { _id: innateGrant?.spellId || "", name: row?.name, portrait: row?.portrait, data };
}

// One tradition's entry with these spells ({ [grant.key]: spell }), or null
// with none
function buildInnateEntry(record, tradition, grants, spells) {
  const entries = record?.data?.spells || [];
  const old = entries.find((entry) => isInnateGrantsEntry(entry) && String(entry.data.tradition).toLowerCase() === tradition);
  const mine = grants.filter((grant) => grant.tradition === tradition && spells[grant.key]);
  if (mine.length === 0) return null;
  const label = capitalize(tradition);
  const current =
    old ||
    buildSpellcastingEntry({ name: `${label} Innate Spells`, type: "innate", tradition: label, attribute: "cha", training: 1, shownSpells: [], isFirst: entries.length === 0 });
  const data = { ...current.data, innateGrants: true };
  const fields = { ...(current.fields || {}) };
  const oldRows = getInnateRows(old);
  SPELL_RANK_LISTS.forEach((list) => {
    data[list] = [];
  });
  mine.forEach((grant) => {
    const spell = spells[grant.key];
    data[getInnateSpellList(grant, spell)].push(buildInnateSpellRow(grant, spell, oldRows.find((row) => row?.data?.innateGrant?.key === grant.key)));
  });
  data.shownSpells = SPELL_RANK_LISTS.filter((list) => data[list].length > 0);
  SPELL_RANK_LISTS.forEach((list) => {
    if (data[list].length > 0 || fields[`${list}Box`]) fields[`${list}Box`] = { hidden: data[list].length === 0 };
  });
  return { ...current, data, fields };
}

// Brings the innate entries in line with the character's grants. Each write
// is against a record just read, one entry at a time, as the Scrolls and
// Wands entry's are (item-spells.js). callback(record, changed).
function syncInnateSpells(record, callback) {
  const done = (updated, changed) => callback && callback(updated, changed);
  if (record?.recordType !== "characters" || !hasInnateSpells(record)) return done(record, false);
  rereadItemSpells(record, (current) => {
    const grants = getInnateSpellGrants(current);
    const rows = (current.data?.spells || []).filter(isInnateGrantsEntry).flatMap(getInnateRows);
    const spells = {};
    const missing = [];
    grants.forEach((grant) => {
      const row = rows.find((r) => r?.data?.innateGrant?.key === grant.key && String(r.name).toLowerCase() === grant.ref.name.toLowerCase());
      if (row) spells[grant.key] = getInnateSpellFromRow(row);
      else missing.push(grant);
    });
    const write = () => writeInnateEntries(current, [...INNATE_TRADITIONS], grants, spells, false, done);
    if (missing.length === 0) return write();
    let pending = missing.length;
    missing.forEach((grant) =>
      findItemSpell(grant.ref, (spell) => {
        if (spell) spells[grant.key] = spell;
        pending -= 1;
        if (pending === 0) write();
      }),
    );
  });
}

function writeInnateEntries(record, traditions, grants, spells, changed, done) {
  if (traditions.length === 0) return done(record, changed);
  const [tradition, ...rest] = traditions;
  const entries = record.data?.spells || [];
  const index = entries.findIndex((entry) => isInnateGrantsEntry(entry) && String(entry.data.tradition).toLowerCase() === tradition);
  const entry = buildInnateEntry(record, tradition, grants, spells);
  const next = () => rereadItemSpells(record, (fresh) => writeInnateEntries(fresh, rest, grants, spells, true, done));
  if (!entry && index < 0) return writeInnateEntries(record, rest, grants, spells, changed, done);
  if (!entry) return api.removeValueFromRecord(record, "data.spells", index, next);
  if (index < 0) return api.addValuesToRecord(record, "data.spells", [entry], next);
  if (JSON.stringify(entry) === JSON.stringify(entries[index])) return writeInnateEntries(record, rest, grants, spells, changed, done);
  api.setValuesOnRecord(record, { [`data.spells.${index}`]: entry }, next);
}
