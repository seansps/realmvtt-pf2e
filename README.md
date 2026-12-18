# Pathfinder Second Edition and Starfinder Second Edition for Realm VTT

The Realm VTT rulesets for **Pathfinder Second Edition** and **Starfinder Second Edition**, built from one set of files.

- Pathfinder Second Edition is the base ruleset (`ruleset.config.json`, skin `skins/pathfinder`).
- Starfinder Second Edition is a variant (`variants/sf2e`): the same sheets and automation with its own name, Starfinder skin, campaign settings and sheet changes. It deploys as a separate ruleset, so it has its own campaigns and modules, and it can import Pathfinder Second Edition content.

## Build

Use [ruleset-compiler](https://github.com/seansps/ruleset-compiler):

```bash
node ../tools/ruleset-compiler/src/cli.js rulesets . --output pf2e.json
```

```bash
node ../tools/ruleset-compiler/src/cli.js rulesets . --variant sf2e --output sf2e.json
```

## Test

```bash
node tests/run-all.js
```

## Deploy

Pushes to `main` deploy both rulesets from GitHub Actions (`.github/workflows/deploy.yml`) with per-ruleset deploy tokens: `REALM_DEPLOY_TOKEN` for Pathfinder and `REALM_DEPLOY_TOKEN_SF2E` for Starfinder, on the `realm-deploy` environment.

See `CLAUDE.md` for how the code is organized and how the Starfinder variant differs.
