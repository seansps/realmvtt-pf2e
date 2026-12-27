// The compendium is Paizo's books only. Our own add-ons for people who want
// extra automation (PF2E Animal Companions, PF2E Eidolons, PF2E Psychic Amps)
// stay separate modules and never go in here.
//
// Every module that goes into the one content module: its campaign (invite
// code), its published module and the book its records are filed under.
// `invite: null` finds the campaign from the module's own records.

export const RULESET_ID = "67d4f9fbb98576ed3ca8f314";

// The one content module everything here is uploaded to
export const MODULE_ID = "6b3137632d5d019a5ffbc60a";
export const MODULE_SLUG = "pathfinder-2e-compendium";

export const BOOKS = [
  { slug: "player-core", group: "Core Rulebooks", title: "Player Core", invite: "zhMFfKFc", moduleId: "692496f72cc51f13c87931af" },
  { slug: "player-core-2", group: "Core Rulebooks", title: "Player Core 2", invite: "XcLbqAy2", moduleId: "69261ab42cc51f13c8793a28" },
  { slug: "gm-core", group: "Core Rulebooks", title: "GM Core", invite: "73XWcr0w", moduleId: "69278f052cc51f13c8793d41" },
  { slug: "monster-core", group: "Core Rulebooks", title: "Monster Core", invite: "Xw1932p3", moduleId: "692a28e46985874677b56615" },
  { slug: "monster-core-2", group: "Bestiaries and NPCs", title: "Monster Core 2", invite: "oCcYPVRV", moduleId: "6930ce9cf176d8d58125a6a3" },
  { slug: "npc-core", group: "Bestiaries and NPCs", title: "NPC Core", invite: "7dLsjpse", moduleId: "692a6e6bdb3a9b77d3f4d0f5" },
  { slug: "guns-and-gears", group: "Rulebooks", title: "Guns & Gears", invite: "nnWRWtBv", moduleId: "6930abb0f176d8d58125a46e" },
  { slug: "treasure-vault", group: "Rulebooks", title: "Treasure Vault", category: "Pathfinder Treasure Vault (Remastered)", invite: "AA2FRY18", moduleId: "6acea162494b20873365bf53" },
  { slug: "rage-of-elements", group: "Rulebooks", title: "Rage of Elements", invite: "SHP6MSmv", moduleId: "69319afff176d8d58125ad4f" },
  { slug: "secrets-of-magic", group: "Legacy", title: "Secrets of Magic", invite: "3WfQoqvu", moduleId: "6932fabaf176d8d58125b81a" },
  { slug: "impossible-magic", group: "Rulebooks", title: "Impossible Magic", invite: "1JTQXW4U", moduleId: "6ae78887bccfe5a8fe609533" },
  { slug: "dark-archive", group: "Rulebooks", title: "Dark Archive", invite: "yCVoIIh2", moduleId: "6931b916f176d8d58125b523" },
  { slug: "war-of-immortals", group: "Rulebooks", title: "War of Immortals", invite: "j4wZMOZQ", moduleId: "69333118f176d8d58125bac2" },
  { slug: "battlecry", group: "Rulebooks", title: "Battlecry!", invite: "A3Sli1VI", moduleId: "694037875c791559712be842" },
  { slug: "bestiary-3", group: "Legacy", title: "Bestiary 3", invite: "hBwtiATd", moduleId: "6931a5ddf176d8d58125af2a" },
];

export const RECORD_TYPES = [
  "class", "features", "feats", "actions", "spells", "items", "ancestry", "heritage", "backgrounds",
];

// The category a book's own records carry in its campaign. Campaigns also hold
// records from other books; those are left out in favor of the other book's own.
export const categoryOf = (book) => book.category ?? `Pathfinder ${book.title}`;
export const isOwn = (book, record) =>
  (record.category || "").replace(/ - (?:Conditions|Item Effects)$/, "") === categoryOf(book);

// The source list's groups, in the order the import dialog shows them. Legacy
// is what the Remaster replaced: only the "Everything" preset ticks it.
export const GROUPS = ["Core Rulebooks", "Rulebooks", "Bestiaries and NPCs", "Legacy"];
export const CATEGORY_PREFIX = "Pathfinder 2e - ";
export const LICENSE_CATEGORY = `${CATEGORY_PREFIX}License`;
export const moduleCategory = (book) => `${CATEGORY_PREFIX}${book.title}`;

// Books taken from the reference data, not from an old module. The Legacy
// ones are what the Remaster never reprinted.
export const REFERENCE_BOOKS = [
  { slug: "howl-of-the-wild", title: "Howl of the Wild", group: "Rulebooks" },
  { slug: "feybound", title: "Feybound", group: "Rulebooks" },
  { slug: "core-rulebook", title: "Core Rulebook", group: "Legacy" },
  { slug: "advanced-players-guide", title: "Advanced Player's Guide", group: "Legacy" },
  { slug: "gamemastery-guide", title: "Gamemastery Guide", group: "Legacy" },
  { slug: "bestiary", title: "Bestiary", group: "Legacy" },
  { slug: "bestiary-2", title: "Bestiary 2", group: "Legacy" },
  { slug: "book-of-the-dead", title: "Book of the Dead", group: "Legacy" },
];

// Every book in the module
export const ALL_BOOKS = [...BOOKS, ...REFERENCE_BOOKS];

// The reference data's publication titles this module may draw on, by the
// title each book has here. Everything else (Lost Omens, Adventure Paths,
// adventures, Society scenarios, decks, blog posts) stays out.
export const PUBLICATIONS = new Map([
  ...ALL_BOOKS.map((b) => [`Pathfinder ${b.title}`, b.title]),
  ["Pathfinder Treasure Vault (Remastered)", "Treasure Vault"],
  ["Pathfinder Dark Archive (Remastered)", "Dark Archive"],
]);
// Their first printings, for matching what we already have; nothing new is
// taken from them
PUBLICATIONS.set("Pathfinder Treasure Vault", "Treasure Vault (First Printing)");
PUBLICATIONS.set("Pathfinder Dark Archive", "Dark Archive (First Printing)");
