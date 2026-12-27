# Content importer

**`data/` is the source of truth.** The books have been reviewed record by record since they were pulled, and scripts and reviewers' fixes (`audited/`, `applied.json`) are already in it. Don't run `extract.mjs`, `take-in.mjs` or `repair.mjs` again: they start over from the pulled copies. To change content, write a fix file (REVIEW.md) and run `apply-audited.mjs`, or edit `data/`; then `creatures.mjs`, `patterns.mjs`, `build-module.mjs`, `push-module.mjs`. [LIVE-TESTS.md](LIVE-TESTS.md) is what to try after an upload; [BOOK-CHECKS.md](BOOK-CHECKS.md) is what only the printed books can settle.

Builds the one Pathfinder 2e content module (selective import: a GM picks the books).

- `books.mjs`: the module's id and every book in it.
- `data/<book>/<type>.ndjson`: the content, one record per line. **The source of truth**: edit records here, not in a campaign. Ids are permanent; `id-map.json` has each record's id in its old module.
- `build-module.mjs`: builds `dist/` from `data/` and audits it (`audit.mjs`, results in `dist/audit.md`). Exits 1 on a blocking defect.
- `push-module.mjs`: checks the build against the module, sends nothing. With `--upload`, sends it: the module's records become exactly this build's.
- `license.mjs`, `attributions.json`, `OGL.txt`: the description and the License journal, with every book's copyright notice.
- `unresolved-links.json`: links the old modules never connected and that no name matches. For the audit.

A record's `requires` (worked out in the build) is every effect it names and what its data points at, so an import brings them from any book.

The rest filled `data/`, once, in this order. They only read from Realm:

- `pull.mjs`: every old module and its campaign, into `out/raw` (not committed).
- `diff.mjs`, `strays.mjs`: how module and campaign differ, and which records belong to another book (`out/diff.md`, `out/strays.md`).
- `extract.mjs`: writes `data/` from the pulled modules. Running it again overwrites edits made there.
- `convert-reference.mjs`: converts the reference data's Paizo rulebooks into `out/converted`, with the converters in `realmvtt-sf2e/tools/importer` (`REFERENCE_GAME=pf2e`).
- `take-in.mjs`: adds the books we lacked to `data/`. What we have is never replaced, and a record another book has is skipped. It also fills in Treasure Vault and gives Dark Archive the Remaster's text (`out/take-in.json` lists everything).
- `icons.mjs`, `icons.json`: icons. Treasure Vault's were picked by eye; feats, actions, creatures and the like share one per kind, as in every book.
- `audit-content.mjs`: runs the ruleset over every record in `dist/` and lists what breaks. `repair.mjs` (after a build) then mends broken text from the converted data, never its wording.
- `compare-reference.mjs`: what each book has that the reference data doesn't, and the reverse.

The compendium is Paizo's books only. PF2E Animal Companions, PF2E Eidolons and PF2E Psychic Amps are separate modules.
