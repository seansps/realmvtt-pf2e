// The module's description and its License journal, which every campaign
// imports: Paizo's Community Use notice, the ORC notice with every ORC book's
// attribution, and the Open Game License with its Section 15.
// attributions.json has each book's copyright notice as the book prints it.

import crypto from "node:crypto";
import fs from "node:fs";
import { LICENSE_CATEGORY } from "./books.mjs";

const read = (name) => fs.readFileSync(new URL(name, import.meta.url), "utf8");
export const ATTRIBUTIONS = JSON.parse(read("attributions.json"));
const OGL_TEXT = read("OGL.txt");

const hex = (key) => crypto.createHash("sha1").update(`pf2e|${key}`).digest("hex").slice(0, 24);
export const LICENSE_JOURNAL_ID = hex("journal|license");

const PRODUCT = "This Realm VTT module";
export const CONTACT = "Contact: realmvtt.com";
export const CUP_NOTICE = `${PRODUCT} uses trademarks and/or copyrights owned by Paizo Inc., used under Paizo's Community Use Policy (paizo.com/licenses/communityuse). We are expressly prohibited from charging you to use or access this content. ${PRODUCT} is not published, endorsed, or specifically approved by Paizo. For more information about Paizo Inc. and Paizo products, visit paizo.com.`;
export const ORC_NOTICE = "This product is licensed under the ORC License located at the Library of Congress at TX 9-307-067 and available online at various locations including paizo.com/orclicense, azoralaw.com/orclicense, and others. All warranties are disclaimed as set forth therein.";
const RESERVED = "Reserved Material elements in this product include all elements designated as Reserved Material under the ORC License, including all trademarks, registered trademarks, proper nouns, artworks, characters, dialogue, locations, organizations, plots, storylines, and trade dress. Paizo, the Paizo golem, Pathfinder, and other trademarks owned by Paizo are property of Paizo Inc.";

const esc = (text) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const p = (text) => `<p>${esc(text)}</p>`;
const lines = (text) => text.split(/\n+/).map((l) => l.trim()).filter(Boolean).map(p).join("");
const link = (url, text) => `<a target="_blank" rel="noopener noreferrer nofollow" href="${url}">${text}</a>`;

const ICON_CREDITS = [
  "<p>This module uses icons and images from sources that <strong>Realm VTT</strong> has obtained licenses to:</p><ul>",
  `<li><p>${link("https://game-icons.net/", "Game-Icons.net")} (${link("https://creativecommons.org/licenses/by/3.0/", "https://creativecommons.org/licenses/by/3.0/")})</p></li>`,
  `<li><p>Icons by Rexard and other artists from ${link("https://www.gamedevmarket.net/member/rexard", "GameDevMarket.net")} (${link("https://www.gamedevmarket.net/terms-conditions#pro-licence", "https://www.gamedevmarket.net/terms-conditions#pro-licence")})</p></li>`,
  `<li><p>Icons from ${link("https://craftpix.net/", "CraftPix.net")} (${link("https://craftpix.net/file-licenses/", "https://craftpix.net/file-licenses/")})</p></li></ul>`,
].join("");

const orc = ATTRIBUTIONS.filter((a) => a.license === "ORC");
const ogl = ATTRIBUTIONS.filter((a) => a.license === "OGL");

export function licenseJournal() {
  const section15 = [...new Set(["Open Game License v 1.0a © 2000, Wizards of the Coast, Inc.", ...ogl.flatMap((a) => [...(a.also || []), a.notice])])];
  const pages = [
    ["Community Use Policy", p(CUP_NOTICE) + p(CONTACT) + ICON_CREDITS],
    ["ORC Notice", `${p(ORC_NOTICE)}<h2>Attribution</h2>${orc.map((a) => p(a.notice)).join("")}<h2>Reserved Material</h2>${p(RESERVED)}`],
    [
      "Open Game License",
      `${p(`These books' game mechanics are Open Game Content under the Open Game License v1.0a: ${ogl.map((a) => a.title.replace(/^Pathfinder /, "")).join(", ")}. Their trademarks, proper names and setting are Product Identity.`)}${lines(OGL_TEXT)}${p("15. COPYRIGHT NOTICE")}${section15.map(p).join("")}`,
    ],
  ];
  return {
    _id: LICENSE_JOURNAL_ID,
    name: "Licenses and Attribution",
    category: LICENSE_CATEGORY,
    pages: pages.map(([name, content], i) => ({ _id: hex(`page|license|${i}`), name, content, pageNumber: i + 1, indent: 0 })),
  };
}

export const DESCRIPTION = [
  "<p>The Pathfinder Second Edition rules and content for Realm VTT, in one module: classes, ancestries, heritages, backgrounds, feats, actions, spells, equipment, creatures, hazards, conditions and effects. <strong>Choose which books to import</strong>, and add more at any time. Books the Remaster replaced are listed under Legacy.</p>",
  "<p><strong>Already using the separate Pathfinder modules in a campaign?</strong> Those records stay and keep working. Import from this module only the books that campaign doesn't have yet, or you will have two copies of each record.</p>",
  "<hr>",
  p(CUP_NOTICE),
  p(CONTACT),
  "<hr>",
  p(ORC_NOTICE),
  `<p>${orc.map((a) => esc(a.title)).join(", ")} are used under the ORC License. ${ogl.map((a) => esc(a.title)).join(", ")} are used under the Open Game License v1.0a. Every book's attribution and the full Open Game License are in the module's <strong>Licenses and Attribution</strong> journal, which every campaign imports.</p>`,
  `<p><strong>Reserved Material:</strong> ${esc(RESERVED)}</p>`,
  "<hr>",
  ICON_CREDITS,
].join("");

// The Player Core cover, as uploaded for the Player Core module
export const PORTRAIT = "/images/004a6705-e783-440a-879d-3d9449c5e038_PC1.jpg";

// Shown to players as imported; creatures stay with the GM
export const RECORD_TYPES_SHARED = {
  actions: true, ancestry: true, backgrounds: true, class: true, effects: true, feats: true,
  features: true, heritage: true, items: true, journals: true, npcs: false, spells: true,
};
