// Bibliogram gateway: the one API the app talks to.
//
//   Catalog (Books DB)
//     GET  /shelves                          books grouped by genre, for the home page
//     GET  /books/:id                        one book's details
//     GET  /welcome-covers                   decorative covers for the welcome screen
//   Reader (translation service)
//     POST /books/:id/reader                 prepares the book in the translation service → { readerId }
//     GET  /translation/*                    passed through: /translation/books/:readerId/toc, /page, /languages
//   Summaries (summary service)
//     GET  /books/:id/summaries              saved summaries
//     POST /books/:id/summaries/jobs         { type, upTo } → job (or the saved summary at once)
//     GET  /summary-jobs/:jobId              job status + result
//   Recommendations (recommendation service)
//     GET  /books/:id/similar                "more like this"
//     POST /recommend                        { read: { bookId: rating }, favouriteGenres, n }
//   Search
//     GET  /search?q=&genre=                 title, author or subject
//   Users, likes, reading progress, profiles: see users.js
//   Following, people search, community posts: see social.js
//   Direct messages (HTTP + socket.io on the same port): see chat.js
require("dotenv").config({ quiet: true });
const express = require("express");
const helmet = require("helmet");
const { MongoClient } = require("mongodb");
const fs = require("fs");
const http = require("http");
const path = require("path");
const users = require("./users");
const social = require("./social");
const chat = require("./chat");

const PORT = process.env.PORT || 4000;
const TRANSLATION_URL = process.env.TRANSLATION_URL || "http://localhost:5000";
const SUMMARY_URL = process.env.SUMMARY_URL || "http://localhost:8001";
const RECOMMENDATION_URL = process.env.RECOMMENDATION_URL || "http://localhost:8002";

const client = new MongoClient(process.env.BOOKS_MONGO_URI || "mongodb://127.0.0.1:27017");
const db = client.db(process.env.BOOKS_DB || "bibliogram_books");
const books = db.collection("books");

// Users server: accounts, likes, reading progress, activity
const usersClient = new MongoClient(process.env.USERS_MONGO_URI || "mongodb://127.0.0.1:27017");
const usersDb = usersClient.db(process.env.USERS_DB || "bibliogram_users");

// Accounts: Better Auth (auth.mjs). It is an ES module, so it is loaded once at start-up; requests wait for it.
const authReady = import("./auth.mjs").then(({ createAuth }) => createAuth({ usersDb, usersClient }));
const APP_ORIGINS = (process.env.APP_ORIGINS || "http://localhost:8081,http://127.0.0.1:8081")
  .split(",").map((s) => s.trim()).filter(Boolean);

const app = express();
app.set("trust proxy", process.env.TRUST_PROXY === "true"); // behind a load balancer when deployed
app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } })); // avatars are shown by the app's origin
// While developing, the app may run on any port (8081, 8083, ...) on this PC or on the home network
const DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1|\[::1\]|192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+):\d+$/;
const originAllowed = (origin) =>
  APP_ORIGINS.includes(origin) || (process.env.NODE_ENV !== "production" && DEV_ORIGIN.test(origin));

// Only the app's own origins may call the API with the sign-in cookie
app.use((req, res, next) => {
  const origin = req.get("Origin");
  if (origin && originAllowed(origin)) {
    res.set({
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Credentials": "true",
      "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type, Authorization",
      Vary: "Origin",
    });
  }
  if (req.method === "OPTIONS") return res.sendStatus(204);
  // Browsers send Origin on every POST: account actions are accepted only from the app's own pages.
  // (The phone app sends no browser Origin, so it is not affected.)
  if (origin && req.method !== "GET" && !originAllowed(origin) && !/^(bibliogram|exp):\/\//.test(origin)) {
    return res.status(403).json({ error: "Requests from this site are not allowed" });
  }
  next();
});
// Rate limits and the devices list need the visitor's IP. Better Auth reads it from X-Forwarded-For: behind a
// trusted proxy that header is the proxy's; otherwise it is replaced with the real connection address, so a
// client cannot pick its own (and everyone does not end up sharing one limit).
app.use((req, res, next) => {
  if (process.env.TRUST_PROXY !== "true") req.headers["x-forwarded-for"] = req.socket.remoteAddress || "";
  next();
});
// Better Auth reads the raw request body itself, so it comes before express.json()
app.all("/api/auth/*splat", async (req, res, next) => {
  try {
    (await authReady).handler(req, res);
  } catch (err) {
    next(err);
  }
});
// 2 MB: room for a profile picture sent as base64 (PUT /me/avatar)
app.use(express.json({ limit: "2mb" }));

// Live password meter for the sign-up and reset forms: the same rules the server enforces on submit (minus the
// breach check, which runs on submit). At most 60 checks a minute per address.
const meterUse = new Map();
app.post("/password-check", async (req, res) => {
  const ip = req.socket.remoteAddress || "";
  const now = Date.now();
  const u = meterUse.get(ip);
  const used = u && now - u.since < 60e3 ? u : { since: now, n: 0 };
  if (++used.n > 60) return res.status(429).json({ error: "Too many checks, slow down" });
  meterUse.set(ip, used);
  if (meterUse.size > 10000) meterUse.clear();
  const { passwordProblem, passwordScore } = await import("./auth.mjs");
  const { password, username, email, name } = req.body || {};
  const hints = [username, email, name, "bibliogram"];
  res.json({ score: await passwordScore(password, hints), problem: await passwordProblem(password, hints, { breachCheck: false }) });
});

// Shown on cards: everything the home page and lists need, nothing more
const CARD = { title: 1, authors: 1, genres: 1, cover: 1 };
const card = (b) => ({
  id: b._id,
  title: b.title,
  authors: (b.authors || []).map((a) => a.name),
  genres: b.genres || [],
  coverUrl: b.cover?.url || null,
});

// Forwards a request to another service and sends back its status + JSON
// (successful bodies optionally reshaped by `map`)
async function forward(res, url, init = {}, map = (body) => body) {
  try {
    const r = await fetch(url, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init.headers || {}) },
    });
    const body = await r.json().catch(() => ({ error: `Bad response from ${new URL(url).origin}` }));
    res.status(r.status).json(r.ok ? map(body) : body);
  } catch (err) {
    res.status(502).json({ error: `Service unavailable: ${new URL(url).origin}`, detail: err.cause?.code || err.message });
  }
}

// ── Catalog ────────────────────────────────────────────

app.get("/health", async (req, res) => {
  res.json({ status: "ok", books: await books.countDocuments() });
});

// Decorative covers for the app's welcome screen (data/scripts/04_welcome_covers.js); not catalog books
const WELCOME_COVERS = path.join(__dirname, "../../data/seed/welcome_covers.json");
app.get("/welcome-covers", (req, res) => {
  try {
    res.json(JSON.parse(fs.readFileSync(WELCOME_COVERS, "utf8")));
  } catch {
    res.json([]); // the app falls back to catalog covers
  }
});

app.get("/shelves", async (req, res) => {
  // Most-published books first: the edition count on Open Library is a good "how well known" signal
  const all = await books
    .aggregate([
      { $project: { ...CARD, editions: { $size: { $ifNull: ["$isbns", []] } } } },
      { $sort: { editions: -1, title: 1 } },
    ])
    .toArray();
  const byGenre = new Map();
  for (const b of all) {
    for (const g of b.genres || []) {
      if (!byGenre.has(g)) byGenre.set(g, []);
      byGenre.get(g).push(card(b));
    }
  }
  // Books with a real cover first in every shelf, biggest shelves first
  const shelves = [...byGenre.entries()]
    .map(([genre, list]) => ({
      genre,
      count: list.length,
      books: [...list.filter((b) => b.coverUrl), ...list.filter((b) => !b.coverUrl)],
    }))
    .sort((a, b) => b.count - a.count);
  res.json({ total: all.length, shelves });
});

app.get("/books/:id", async (req, res) => {
  const b = await books.findOne({ _id: req.params.id });
  if (!b) return res.status(404).json({ error: `No book ${req.params.id}` });
  res.json({
    ...card(b),
    description: b.description,
    subjects: b.subjects || [],
    language: b.language,
    publicationYear: b.publicationYear,
    chapterCount: b.text?.chapterCount ?? null,
    wordCount: b.text?.wordCount ?? null,
    textReady: b.text?.status === "ready",
    sourceUrl: b.source?.url,
  });
});

// ── Reader (translation service) ───────────────────────

app.post("/books/:id/reader", async (req, res) => {
  const b = await books.findOne({ _id: req.params.id }, { projection: { source: 1 } });
  if (!b) return res.status(404).json({ error: `No book ${req.params.id}` });
  try {
    const r = await fetch(`${TRANSLATION_URL}/catalog-books`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ catalogId: b._id, textUrl: b.source.textUrl }),
    });
    const body = await r.json();
    if (!r.ok) return res.status(r.status).json(body);
    res.json({ readerId: body.bookId, title: body.title });
  } catch (err) {
    res.status(502).json({ error: "Translation service unavailable", detail: err.cause?.code || err.message });
  }
});

// Read-only pass-through, so the reader keeps using the translation API's own routes
app.get(/^\/translation\/(.*)$/, (req, res) => {
  const query = new URLSearchParams(req.query).toString();
  forward(res, `${TRANSLATION_URL}/${req.params[0]}${query ? `?${query}` : ""}`);
});

// ── Summaries ──────────────────────────────────────────

app.get("/books/:id/summaries", (req, res) => {
  const query = new URLSearchParams(req.query).toString();
  forward(res, `${SUMMARY_URL}/summaries/${encodeURIComponent(req.params.id)}${query ? `?${query}` : ""}`);
});

app.post("/books/:id/summaries/jobs", (req, res) => {
  forward(res, `${SUMMARY_URL}/summaries/${encodeURIComponent(req.params.id)}/jobs`, {
    method: "POST",
    body: JSON.stringify(req.body || {}),
  });
});

app.get("/summary-jobs/:jobId", (req, res) => {
  forward(res, `${SUMMARY_URL}/jobs/${encodeURIComponent(req.params.jobId)}`);
});

// ── Search ─────────────────────────────────────────────

const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

app.get("/search", async (req, res) => {
  const q = String(req.query.q || "").trim().slice(0, 80);
  const genre = String(req.query.genre || "");
  const filter = {};
  if (q) {
    const re = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ title: re }, { "authors.name": re }, { subjects: re }];
  }
  if (genre) filter.genres = genre;
  if (!q && !genre) return res.json({ results: [] });
  const results = await books
    .aggregate([
      { $match: filter },
      { $project: { ...CARD, editions: { $size: { $ifNull: ["$isbns", []] } } } },
      { $sort: { editions: -1, title: 1 } },
      { $limit: 50 },
    ])
    .toArray();
  res.json({ results: results.map(card) });
});

// ── Recommendations ────────────────────────────────────

// The recommendation service calls a book's id "bookId"; the app uses "id" everywhere
const withId = ({ bookId, ...rest }) => ({ id: bookId, ...rest });
const forwardRecommend = (res, body) =>
  forward(res, `${RECOMMENDATION_URL}/recommend`, { method: "POST", body: JSON.stringify(body) },
    (r) => (r.recommendations ? { ...r, recommendations: r.recommendations.map(withId) } : r));

const sessionOf = async (headers) => (await authReady).getSession(headers);
const accounts = users(app, { usersDb, books, card, CARD, forwardRecommend, sessionOf });
social(app, { usersDb, books, ...accounts });
// socket.io shares the HTTP server with Express (same port)
const server = http.createServer(app);
chat(app, server, { usersDb, sessionOf, origins: (origin, cb) => cb(null, !origin || originAllowed(origin)), ...accounts });

app.get("/books/:id/similar", (req, res) => {
  forward(res, `${RECOMMENDATION_URL}/similar/${encodeURIComponent(req.params.id)}?n=${Number(req.query.n) || 8}`, {},
    (body) => (Array.isArray(body) ? body.map(withId) : body));
});

app.post("/recommend", (req, res) => forwardRecommend(res, req.body || {}));

app.use((req, res) => res.status(404).json({ error: `No route ${req.method} ${req.path}` }));

// Express 5 passes errors thrown in async routes here
app.use((err, req, res, next) => {
  // request errors (body too large, bad JSON) keep their status; anything else is a 500
  if (err.status >= 400 && err.status < 500) {
    return res.status(err.status).json({ error: err.status === 413 ? "Too large (2 MB at most)" : "Bad request" });
  }
  console.error(err);
  res.status(500).json({ error: "Something went wrong" });
});

Promise.all([client.connect(), usersClient.connect(), authReady]).then(() => {
  server.listen(PORT, () => console.log(`Gateway on http://localhost:${PORT} (HTTP + socket.io)`));
});
