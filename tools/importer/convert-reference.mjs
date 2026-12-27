#!/usr/bin/env node
// Converts the reference data's Pathfinder books (books.mjs PUBLICATIONS) into
// out/converted, with the converters of the Starfinder importer beside this
// repo. Nothing in data/ changes: take-in.mjs decides what goes there.
//   node tools/importer/convert-reference.mjs [--source <reference data>]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PUBLICATIONS } from "./books.mjs";

process.env.REFERENCE_GAME = "pf2e";
const here = path.dirname(fileURLToPath(import.meta.url));
const converters = path.join(here, "..", "..", "..", "realmvtt-sf2e", "tools", "importer");
const { buildStarfinderModule } = await import(pathToFileURL(path.join(converters, "build-module.js")).href);
const { findSourceDir } = await import(pathToFileURL(path.join(converters, "sources.js")).href);

const at = process.argv.indexOf("--source");
const sourceDir = findSourceDir(at > 0 ? process.argv[at + 1] : undefined);
const outDir = path.join(here, "out", "converted");
const report = buildStarfinderModule({ sourceDir, outDir, publications: PUBLICATIONS });
console.log(report.counts, report.iconStats);
console.log(Object.fromEntries(report.categories.map((c) => [c, 1])));
