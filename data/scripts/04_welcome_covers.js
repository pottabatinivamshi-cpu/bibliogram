// Looks up the covers shown on the app's welcome screen (decoration only: these books are not in the catalog)
// and writes data/seed/welcome_covers.json. Re-run after editing TITLES.
//
//   node 04_welcome_covers.js
//
// Uses the same Open Library search as 02_enrich_openlibrary.js, about one request a second.
const fs = require("fs");
const path = require("path");

const OL = "https://openlibrary.org";
const HEADERS = { "User-Agent": "Bibliogram/0.1 (book reader student project)" };
const OUT = path.join(__dirname, "../seed/welcome_covers.json");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Fantasy / YA titles with striking covers, as in the design reference.
// A third value pins an Open Library cover id, for books whose most common cover is a poor scan
// (An Ember in the Ashes: the default one is an almost black rectangle).
const TITLES = [
  ["Harry Potter and the Philosopher's Stone", "Rowling"],
  ["A Game of Thrones", "Martin"],
  ["A Good Girl's Guide to Murder", "Jackson"],
  ["Curse of Shadows and Thorns", "Andrews"],
  ["Ruler of the World", "Rutherford"],
  ["Throne of Glass", "Maas"],
  ["A Court of Thorns and Roses", "Maas"],
  ["Fourth Wing", "Yarros"],
  ["Six of Crows", "Bardugo"],
  ["Shadow and Bone", "Bardugo"],
  ["The Name of the Wind", "Rothfuss"],
  ["The Final Empire", "Sanderson"],
  ["The Cruel Prince", "Black"],
  ["An Ember in the Ashes", "Tahir", 12670720],
  ["Caraval", "Garber"],
  ["Red Queen", "Aveyard"],
  ["The Night Circus", "Morgenstern"],
  ["Children of Blood and Bone", "Adeyemi"],
  ["The Priory of the Orange Tree", "Shannon"],
  ["Circe", "Miller"],
  ["The Song of Achilles", "Miller"],
  ["Serpent & Dove", "Mahurin"],
  ["The Invisible Life of Addie LaRue", "Schwab"],
  ["House of Earth and Blood", "Maas"],
  ["The Hobbit", "Tolkien"],
  ["The Lightning Thief", "Riordan"],
  ["The Hunger Games", "Collins"],
  ["Legendborn", "Deonn"],
];

async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (res.ok) return res.json();
      if (attempt === 3) throw new Error(`${res.status} ${url}`);
    } catch (err) {
      if (attempt === 3) throw err;
    }
    await sleep(3000 * attempt);
  }
}

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();

async function cover(title, author, pinned) {
  const q = new URLSearchParams({ title, author, sort: "editions", fields: "key,title,author_name,cover_i", limit: "10" });
  const { docs } = await getJson(`${OL}/search.json?${q}`);
  const want = norm(title.split(":")[0]).slice(0, 14);
  const hit = docs.find((d) => (pinned || d.cover_i) && norm(d.title).startsWith(want));
  const id = pinned || hit?.cover_i;
  return hit
    ? { title: hit.title, author: (hit.author_name || [])[0] || author, coverUrl: `https://covers.openlibrary.org/b/id/${id}-L.jpg` }
    : null;
}

(async () => {
  const out = [];
  for (const [title, author, pinned] of TITLES) {
    try {
      const c = await cover(title, author, pinned);
      console.log(`${c ? "✓" : "–"} ${title}`);
      if (c) out.push(c);
    } catch (err) {
      console.log(`✗ ${title}: ${err.message}`);
    }
    await sleep(1000);
  }
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2) + "\n");
  console.log(`\n${out.length} covers → ${path.relative(process.cwd(), OUT)}`);
})();
