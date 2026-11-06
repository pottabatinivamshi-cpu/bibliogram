// Adds what the seed JSON lacks, from the Open Library API (no key needed):
//   cover.url        https://covers.openlibrary.org/b/id/<cover_i>-L.jpg
//   isbns            every edition's ISBN: the link to the Book-Crossing data the recommender was trained on
//   publicationYear  first_publish_year, when the seed has none
//   description      the work's own description, when Open Library has one
//
//   node 02_enrich_openlibrary.js            books not looked up yet
//   node 02_enrich_openlibrary.js --force    every book again
//   node 02_enrich_openlibrary.js --missing  only books that still have no cover
//   node 02_enrich_openlibrary.js --gutenberg-covers   books still without one: Gutenberg's own cover image
//
// About one request a second, as Open Library asks of scripts.
const { connectBooksDb } = require("./db");

const OL = "https://openlibrary.org";
const HEADERS = { "User-Agent": "Bibliogram/0.1 (book reader student project)" };
const FIELDS = "key,title,author_name,cover_i,first_publish_year,isbn,edition_count";
const force = process.argv.includes("--force");
const missing = process.argv.includes("--missing");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJson(url) {
  for (let attempt = 1; ; attempt++) {
    let status;
    try {
      const res = await fetch(url, { headers: HEADERS });
      if (res.ok) return res.json();
      status = res.status;
    } catch (err) {
      status = err.cause?.code || err.message;   // network timeout: worth another try
    }
    if (attempt === 3 || status === 404) throw new Error(`${status} ${url}`);
    await sleep(3000 * attempt);
  }
}

const norm = (s) => s.toLowerCase().replace(/[^a-z0-9 ]/g, "").trim();

// "Moby Dick; Or, The Whale" -> "Moby Dick", "Whose Body? A Lord Peter Wimsey Novel" -> "Whose Body?"
const shortTitle = (t) => t.split(/[;:]|(?<=\?)\s|, or\b/i)[0].trim();

// Returns the work plus a cover for it. Translated classics are often filed under their original title
// ("Jenseits von Gut und Böse"), so the English-titled work found may have no cover while another English
// entry of the same book does; that cover is used then.
async function search(book) {
  const author = book.authors[0]?.sortName.split(",")[0] || "";
  // the short title first: "Moby Dick; Or, The Whale" finds odd editions, "Moby Dick" finds the work
  for (const title of [...new Set([shortTitle(book.title), book.title])]) {
    // the work with the most editions is almost always the real one, not a study guide or an excerpt
    const q = new URLSearchParams({ title, author, sort: "editions", fields: FIELDS, limit: "20" });
    const { docs } = await getJson(`${OL}/search.json?${q}`);
    await sleep(1000);
    const matches = docs.filter((d) => norm(d.title).startsWith(norm(shortTitle(book.title)).slice(0, 12)));
    if (matches.length) {
      const doc = matches[0];
      return { doc, coverId: doc.cover_i || matches.find((d) => d.cover_i)?.cover_i || null };
    }
  }
  return null;
}

// Many works have no cover of their own while some of their editions do
async function editionCover(workKey) {
  const { entries } = await getJson(`${OL}${workKey}/editions.json?limit=50`);
  await sleep(1000);
  return entries.map((e) => (e.covers || []).find((c) => c > 0)).find(Boolean) || null;
}

function descriptionOf(work) {
  const d = work.description;
  const text = typeof d === "string" ? d : d?.value;
  return text ? text.split(/\n-{3,}|\n\s*\(\[source\]/)[0].trim() : null;
}

// Fallback for books Open Library has no cover for: Gutenberg's own cover image, usually a scan of the
// original printed cover. Only used where the image really exists.
async function gutenbergCovers(col) {
  const books = await col.find({ "cover.url": null, "source.name": "Project Gutenberg" }).toArray();
  console.log(`${books.length} book(s) without a cover: trying Project Gutenberg's cover images`);
  let found = 0;
  for (const [n, book] of books.entries()) {
    const url = `https://www.gutenberg.org/cache/epub/${book.source.id}/pg${book.source.id}.cover.medium.jpg`;
    try {
      const res = await fetch(url, { method: "HEAD", headers: HEADERS });
      const ok = res.ok && (res.headers.get("content-type") || "").startsWith("image/");
      if (ok) {
        await col.updateOne({ _id: book._id }, { $set: { cover: { url, source: "gutenberg" }, updatedAt: new Date() } });
        found++;
      }
      console.log(`[${n + 1}/${books.length}] ${book.title}: ${ok ? "cover" : "none"}`);
    } catch (err) {
      console.log(`[${n + 1}/${books.length}] ${book.title}: failed (${err.message})`);
    }
    await sleep(500);
  }
  console.log(`\nGutenberg covers added: ${found}`);
}

async function main() {
  const { client, db } = await connectBooksDb();
  const col = db.collection("books");
  if (process.argv.includes("--gutenberg-covers")) {
    await gutenbergCovers(col);
    return client.close();
  }
  const query = force ? {} : missing ? { "cover.url": null } : { "openLibrary.checkedAt": { $exists: false } };
  const books = await col.find(query).toArray();
  console.log(`${books.length} book(s) to look up on Open Library`);

  let covers = 0;
  for (const [n, book] of books.entries()) {
    const label = `[${n + 1}/${books.length}] ${book.title}`;
    try {
      const found = await search(book);
      if (!found) {
        await col.updateOne({ _id: book._id }, { $set: { openLibrary: { checkedAt: new Date(), found: false } } });
        console.log(`${label}: not found`);
        continue;
      }
      const { doc } = found;
      const coverId = found.coverId || (await editionCover(doc.key));
      const set = {
        openLibrary: { checkedAt: new Date(), found: true, workKey: doc.key, coverId },
        isbns: [...new Set(doc.isbn || [])],
        updatedAt: new Date(),
      };
      if (coverId && book.cover?.source !== "seed") {
        set.cover = { url: `https://covers.openlibrary.org/b/id/${coverId}-L.jpg`, source: "openlibrary" };
        covers++;
      }
      if (!book.publicationYear && doc.first_publish_year) set.publicationYear = doc.first_publish_year;

      const work = await getJson(`${OL}${doc.key}.json`);
      await sleep(1000);
      const description = descriptionOf(work);
      if (description) set.description = description;

      await col.updateOne({ _id: book._id }, { $set: set });
      console.log(`${label}: ${coverId ? "cover" : "no cover"}, ${set.isbns.length} ISBNs${description ? ", description" : ""}`);
    } catch (err) {
      console.log(`${label}: failed (${err.message}), will retry next run`);
    }
  }

  const total = await col.countDocuments();
  const withCover = await col.countDocuments({ "cover.url": { $ne: null } });
  console.log(`\nCovers found this run: ${covers}. Books with a cover: ${withCover}/${total}`);
  await client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
