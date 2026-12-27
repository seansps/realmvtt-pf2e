// Puts another version's links (rolls, saves, conditions, spells, effects)
// into our text without changing a word: each link goes on the same words
// where ours has them. An effect's link that ours has no words for goes in a
// line at the end, as in every other book.

const LINK = /<record-link\b[^>]*>([\s\S]*?)<\/record-link>/g;
const decode = (s) => s.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&#39;|&#x27;|&rsquo;|\u2019/g, "'").replace(/&nbsp;|\u00a0/g, " ").replace(/\u2011/g, "-");
const same = (s) => s.replace(/\u2019/g, "'").replace(/\u00a0/g, " ").replace(/\u2011/g, "-").toLowerCase();
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

export function linkText(html, from) {
  const parts = html.split(/(<record-link\b[\s\S]*?<\/record-link>|<[^>]+>)/);
  const missed = [];
  let added = 0;
  const existing = new Set([...html.matchAll(LINK)].map((m) => same(decode(m[1]))));
  const seen = new Set();
  for (const m of from.matchAll(LINK)) {
    const label = decode(m[1]).trim();
    const key = same(label);
    if (!label || existing.has(key) || seen.has(m[0])) continue;
    seen.add(m[0]);
    const word = new RegExp(`(?<![a-z0-9])${esc(key)}(?![a-z0-9])`);
    let done = false;
    for (let i = 0; i < parts.length && !done; i++) {
      if (parts[i].startsWith("<")) continue;
      const at = same(parts[i]).search(word);
      if (at < 0) continue;
      const words = parts[i].slice(at, at + key.length);
      const link = m[0].replace(m[1], () => words);
      parts.splice(i, 1, parts[i].slice(0, at), link, parts[i].slice(at + key.length));
      done = true;
      added++;
    }
    if (!done) {
      if (/&quot;type&quot;:\s*&quot;effects&quot;/.test(m[0]) && !/conditions?/.test(label) && /^(?:effect|spell effect|item effect|light|aura|stance|vision)\b/i.test(label)) {
        parts.push(`\n<p>${m[0]}</p>`);
        added++;
      } else missed.push(label);
    }
  }
  return { html: parts.join(""), added, missed };
}
