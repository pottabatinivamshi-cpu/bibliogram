// Loads data/seed/*.json into the Books DB `books` collection.
//
//   node 01_import_books.js                       (default: ../seed/bibliogram_books_100.json)
//   node 01_import_books.js ../seed/other.json
//
// Safe to re-run: books are matched on their Gutenberg id. Catalog fields from the JSON are refreshed;
// what later scripts added (cover, ISBNs, description, downloaded text) is kept.
const fs = require("fs");
const path = require("path");
const { connectBooksDb } = require("./db");

const file = path.resolve(__dirname, process.argv[2] || "../seed/bibliogram_books_100.json");

// "Austen, Jane" -> "Jane Austen"; "Forster, E. M. (Edward Morgan)" -> "E. M. Forster";
// "Tolstoy, Leo, graf" -> "Leo Tolstoy"; "Augustine, of Hippo, Saint" -> "Augustine of Hippo"
function displayName(raw) {
  const parts = raw.replace(/\s*\([^)]*\)/g, "").split(",").map((p) => p.trim()).filter(Boolean);
  if (parts.length < 2) return parts[0] || raw;
  const [last, first] = parts;
  return /^[a-z]/.test(first) ? `${last} ${first}` : `${first} ${last}`;
}

// The JSON's "description" is a list of Library of Congress subject headings, not a blurb
function subjects(description) {
  return (description || "").split(/,\s*(?=[A-Z])/).map((s) => s.trim()).filter(Boolean);
}

// Gutenberg's catalog marks a subtitle with "$b" ("Peter Pan : $b [Peter and Wendy]"): turn it into plain text
function cleanTitle(title) {
  return String(title || "")
    .replace(/\s*:?\s*\$b\s*(?=\[)/g, " ")
    .replace(/\s*:?\s*\$b\s*/g, ": ")
    .replace(/\s*\$[a-z]\s*/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function toBook(b) {
  if (b.source !== "Project Gutenberg") throw new Error(`unsupported source "${b.source}" for "${b.title}"`);
  return {
    _id: `gutenberg-${b.sourceId}`,
    title: cleanTitle(b.title),
    authors: b.authors.map((a) => ({ name: displayName(a), sortName: a })),
    subjects: subjects(b.description),
    genres: b.genres,
    language: b.language,
    source: { name: b.source, id: b.sourceId, url: b.sourceUrl, textUrl: b.textUrl, textFormat: b.textFormat },
  };
}

async function main() {
  const books = JSON.parse(fs.readFileSync(file, "utf8"));
  console.log(`Read ${books.length} books from ${path.basename(file)}`);
  const { client, db } = await connectBooksDb();
  const col = db.collection("books");

  await col.createIndex({ "source.id": 1 }, { unique: true });
  await col.createIndex({ genres: 1 });
  await col.createIndex({ title: "text", "authors.name": "text" }, { name: "search" });
  await db.collection("book_chapters").createIndex({ bookId: 1, number: 1 }, { unique: true });

  const now = new Date();
  const ops = books.map((raw) => {
    const book = toBook(raw);
    const { _id, ...fields } = book;
    const set = { ...fields, updatedAt: now };
    if (raw.publicationYear) set.publicationYear = raw.publicationYear;
    if (raw.coverUrl) set.cover = { url: raw.coverUrl, source: "seed" };
    const onInsert = {
      createdAt: now,
      description: null,
      isbns: [],
      text: { status: "pending" },
      ...(raw.publicationYear ? {} : { publicationYear: null }),
      ...(raw.coverUrl ? {} : { cover: { url: null, source: null } }),
    };
    return { updateOne: { filter: { _id }, update: { $set: set, $setOnInsert: onInsert }, upsert: true } };
  });

  const res = await col.bulkWrite(ops, { ordered: false });
  console.log(`Inserted ${res.upsertedCount}, updated ${res.modifiedCount}, unchanged ${books.length - res.upsertedCount - res.modifiedCount}`);
  console.log(`books collection now has ${await col.countDocuments()} books`);
  await client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
