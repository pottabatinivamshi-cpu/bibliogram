// Users, likes, reading progress and the activity feed shown as posts on profiles.
//
//   Account (sign-up, sign-in, passwords, sessions: Better Auth under /api/auth/*, see auth.mjs)
//     GET    /me                                                            → { user, account, stats }
//     PATCH  /me                     { displayName, bio, role, favouriteGenres }
//   Books
//     POST   /books/:id/like  /  DELETE /books/:id/like
//     POST   /me/progress            { bookId, chapter, chapterTitle, totalChapters, completed }
//     GET    /me/recommendations     For You from the user's likes, reading and favourite genres
//   Profiles (public)
//     GET    /users/:username                     → { user, stats }
//     GET    /users/:username/feed?genre=         posts: started / read chapters / finished / liked
//     GET    /users/:username/reading?genre=      every book with its chapters read
//     GET    /users/:username/likes?genre=        liked books
//
// Activity posts are written as things happen, so a profile reads one collection:
//   started  - first chapter opened        chapters - chapters finished that day (one post per book per day)
//   finished - every chapter read          liked    - heart pressed
const { Binary, ObjectId } = require("mongodb");

const AVATAR_MAX_BYTES = 1.5 * 1024 * 1024;
// first bytes of each allowed image type
const IMAGE_TYPES = [
  { type: "image/jpeg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: "image/png", test: (b) => b.subarray(0, 4).toString("hex") === "89504e47" },
  { type: "image/webp", test: (b) => b.subarray(0, 4).toString() === "RIFF" && b.subarray(8, 12).toString() === "WEBP" },
];

const ROLES = ["reader", "author"];
const NO_EMAIL_DOMAIN = "legacy.bibliogram.invalid"; // placeholder email of accounts from before sign-up asked for one

module.exports = function users(app, { usersDb, books, card, CARD, forwardRecommend, sessionOf }) {
  const userCol = usersDb.collection("users");
  const likes = usersDb.collection("likes");
  const progress = usersDb.collection("progress");
  const activity = usersDb.collection("activity");
  const follows = usersDb.collection("follows"); // written by social.js

  userCol.createIndex({ username: 1 }, { unique: true });
  userCol.createIndex({ email: 1 }, { unique: true, sparse: true });
  likes.createIndex({ userId: 1, bookId: 1 }, { unique: true });
  likes.createIndex({ bookId: 1 });
  progress.createIndex({ userId: 1, bookId: 1 }, { unique: true });
  activity.createIndex({ userId: 1, createdAt: -1 });

  // ── helpers ──────────────────────────────────────────

  const publicUser = (u) => ({
    id: String(u._id),
    username: u.username,
    displayName: u.displayName,
    role: u.role,
    bio: u.bio || "",
    favouriteGenres: u.favouriteGenres || [],
    createdAt: u.createdAt,
    // versioned, so a new photo is never served from an old cache
    avatarPath: u.avatarVersion ? `/users/${u.username}/avatar?v=${u.avatarVersion}` : null,
  });

  // Only for the account's owner (GET /me): never part of publicUser
  const privateAccount = (u) => {
    const placeholder = !u.email || u.email.endsWith(`@${NO_EMAIL_DOMAIN}`);
    return { email: placeholder ? null : u.email, emailVerified: !placeholder && Boolean(u.emailVerified), needsEmail: placeholder };
  };

  const cleanGenres = (g) =>
    Array.isArray(g) ? [...new Set(g.filter((x) => typeof x === "string").map((x) => x.trim()).filter(Boolean))].slice(0, 12) : [];

  const fail = (res, status, error) => res.status(status).json({ error });

  // Every request: read the session if there is one (req.userId), never reject here.
  // Only requests that carry a session cookie are looked up.
  app.use(async (req, res, next) => {
    if (!String(req.headers.cookie || "").includes("session_token")) return next();
    try {
      const s = await sessionOf(req.headers);
      if (s) req.userId = s.user.id;
    } catch {
      /* expired or revoked session: treated as signed out */
    }
    next();
  });

  const requireUser = async (req, res, next) => {
    if (!req.userId) return fail(res, 401, "Sign in first");
    req.user = await userCol.findOne({ _id: new ObjectId(req.userId) });
    if (!req.user) return fail(res, 401, "Account not found, sign in again");
    next();
  };

  // Book cards for a list of ids, as a map
  async function cards(bookIds) {
    const list = await books.find({ _id: { $in: [...new Set(bookIds)] } }, { projection: CARD }).toArray();
    return new Map(list.map((b) => [b._id, card(b)]));
  }

  const byGenre = (genre) => (item) => !genre || (item.book && item.book.genres.includes(genre));

  async function stats(userId) {
    const [reading, finished, liked, chapters, followers, following] = await Promise.all([
      progress.countDocuments({ userId }),
      progress.countDocuments({ userId, finishedAt: { $ne: null } }),
      likes.countDocuments({ userId }),
      progress.aggregate([{ $match: { userId } }, { $group: { _id: null, n: { $sum: { $size: { $ifNull: ["$chaptersRead", []] } } } } }]).toArray(),
      follows.countDocuments({ followeeId: userId }),
      follows.countDocuments({ followerId: userId }),
    ]);
    return {
      booksStarted: reading,
      booksFinished: finished,
      likes: liked,
      chaptersRead: chapters[0]?.n || 0,
      followers,
      following,
    };
  }

  async function findProfile(req, res) {
    const u = await userCol.findOne({ username: String(req.params.username).toLowerCase() });
    if (!u) fail(res, 404, `No user @${req.params.username}`);
    return u;
  }

  app.get("/me", requireUser, async (req, res) => {
    res.json({ user: publicUser(req.user), account: privateAccount(req.user), stats: await stats(String(req.user._id)) });
  });

  // ── profile picture (stored in Mongo, so it works on any server) ──

  const avatars = usersDb.collection("avatars");
  avatars.createIndex({ userId: 1 }, { unique: true });

  // { data: base64 } of a JPEG, PNG or WebP; the app crops and shrinks it to 400×400 first
  app.put("/me/avatar", requireUser, async (req, res) => {
    const raw = String(req.body?.data || "").replace(/^data:[^,]*,/, "");
    const bytes = Buffer.from(raw, "base64");
    if (!bytes.length) return fail(res, 400, "No image");
    if (bytes.length > AVATAR_MAX_BYTES) return fail(res, 413, "Image too large (1.5 MB at most)");
    const kind = IMAGE_TYPES.find((t) => t.test(bytes));
    if (!kind) return fail(res, 415, "Use a JPEG, PNG or WebP image");
    const userId = String(req.user._id);
    const now = new Date();
    await avatars.updateOne(
      { userId },
      { $set: { userId, contentType: kind.type, data: new Binary(bytes), updatedAt: now } },
      { upsert: true }
    );
    await userCol.updateOne({ _id: req.user._id }, { $set: { avatarVersion: now.getTime() } });
    res.json({ user: publicUser({ ...req.user, avatarVersion: now.getTime() }) });
  });

  app.delete("/me/avatar", requireUser, async (req, res) => {
    await avatars.deleteOne({ userId: String(req.user._id) });
    await userCol.updateOne({ _id: req.user._id }, { $unset: { avatarVersion: "" } });
    const { avatarVersion, ...rest } = req.user; // eslint-disable-line no-unused-vars
    res.json({ user: publicUser(rest) });
  });

  app.get("/users/:username/avatar", async (req, res) => {
    const u = await userCol.findOne({ username: String(req.params.username).toLowerCase() }, { projection: { _id: 1 } });
    const a = u && (await avatars.findOne({ userId: String(u._id) }));
    if (!a) return res.status(404).end();
    res.set({ "Content-Type": a.contentType, "Cache-Control": "public, max-age=31536000, immutable" });
    res.send(Buffer.from(a.data.buffer));
  });

  app.patch("/me", requireUser, async (req, res) => {
    const set = {};
    const { displayName, bio, role, favouriteGenres } = req.body || {};
    if (displayName !== undefined) set.displayName = String(displayName).trim().slice(0, 40) || req.user.username;
    if (bio !== undefined) set.bio = String(bio).trim().slice(0, 200);
    if (role !== undefined) {
      if (!ROLES.includes(role)) return fail(res, 400, "Role must be reader or author");
      set.role = role;
    }
    if (favouriteGenres !== undefined) set.favouriteGenres = cleanGenres(favouriteGenres);
    await userCol.updateOne({ _id: req.user._id }, { $set: set });
    res.json({ user: publicUser({ ...req.user, ...set }) });
  });

  // ── likes ────────────────────────────────────────────

  app.post("/books/:id/like", requireUser, async (req, res) => {
    const bookId = req.params.id;
    if (!(await books.countDocuments({ _id: bookId }))) return fail(res, 404, `No book ${bookId}`);
    const userId = String(req.user._id);
    const r = await likes.updateOne(
      { userId, bookId },
      { $setOnInsert: { userId, bookId, createdAt: new Date() } },
      { upsert: true }
    );
    if (r.upsertedCount) await activity.insertOne({ userId, bookId, type: "liked", createdAt: new Date() });
    res.json({ liked: true, likeCount: await likes.countDocuments({ bookId }) });
  });

  app.delete("/books/:id/like", requireUser, async (req, res) => {
    const userId = String(req.user._id);
    const bookId = req.params.id;
    await likes.deleteOne({ userId, bookId });
    await activity.deleteMany({ userId, bookId, type: "liked" });
    res.json({ liked: false, likeCount: await likes.countDocuments({ bookId }) });
  });

  // Like count + "liked by me" for the details page
  app.get("/books/:id/likes", async (req, res) => {
    const bookId = req.params.id;
    const [likeCount, mine] = await Promise.all([
      likes.countDocuments({ bookId }),
      req.userId ? likes.countDocuments({ userId: req.userId, bookId }) : 0,
    ]);
    res.json({ likeCount, liked: mine > 0 });
  });

  // ── reading progress ─────────────────────────────────

  app.post("/me/progress", requireUser, async (req, res) => {
    const userId = String(req.user._id);
    const { bookId, chapterTitle } = req.body || {};
    const chapter = Number(req.body?.chapter);
    const totalChapters = Number(req.body?.totalChapters);
    const completed = Boolean(req.body?.completed);
    if (!(await books.countDocuments({ _id: bookId }))) return fail(res, 404, `No book ${bookId}`);
    if (!Number.isInteger(chapter) || !Number.isInteger(totalChapters) || chapter < 1 || chapter > totalChapters) {
      return fail(res, 400, "chapter must be 1..totalChapters");
    }
    const now = new Date();
    const title = String(chapterTitle || `Chapter ${chapter}`).slice(0, 120);

    const before = await progress.findOneAndUpdate(
      { userId, bookId },
      {
        $set: { currentChapter: chapter, currentChapterTitle: title, totalChapters, updatedAt: now },
        $setOnInsert: { userId, bookId, startedAt: now, finishedAt: null, chapterTitles: {} },
        ...(completed ? { $addToSet: { chaptersRead: chapter } } : {}),
      },
      { upsert: true, returnDocument: "before" }
    );
    if (!before) await activity.insertOne({ userId, bookId, type: "started", chapter, chapterTitle: title, createdAt: now });

    const newlyRead = completed && !(before?.chaptersRead || []).includes(chapter);
    if (newlyRead) {
      await progress.updateOne({ userId, bookId }, { $set: { [`chapterTitles.${chapter}`]: title } });
      // one "chapters" post per book per day, growing as chapters are finished
      const day = now.toISOString().slice(0, 10);
      await activity.updateOne(
        { userId, bookId, type: "chapters", day },
        { $push: { chapters: { number: chapter, title } }, $set: { createdAt: now } },
        { upsert: true }
      );
    }

    const after = await progress.findOne({ userId, bookId });
    const chaptersRead = after.chaptersRead || [];
    if (!after.finishedAt && chaptersRead.length >= totalChapters) {
      await progress.updateOne({ userId, bookId }, { $set: { finishedAt: now } });
      await activity.insertOne({ userId, bookId, type: "finished", createdAt: now });
    }
    res.json({ chaptersRead: chaptersRead.length, totalChapters, finished: chaptersRead.length >= totalChapters });
  });

  app.get("/me/recommendations", requireUser, async (req, res) => {
    const userId = String(req.user._id);
    const [liked, read] = await Promise.all([likes.find({ userId }).toArray(), progress.find({ userId }).toArray()]);
    // liked = 5, finished = 4, started = 0 (read, not rated), as the recommender expects
    const ratings = {};
    for (const p of read) ratings[p.bookId] = p.finishedAt ? 4 : 0;
    for (const l of liked) ratings[l.bookId] = 5;
    forwardRecommend(res, { read: ratings, favouriteGenres: req.user.favouriteGenres || [], n: Number(req.query.n) || 12 });
  });

  // ── profiles ─────────────────────────────────────────

  app.get("/users/:username", async (req, res) => {
    const u = await findProfile(req, res);
    if (!u) return;
    const userId = String(u._id);
    const isFollowing = req.userId && req.userId !== userId
      ? (await follows.countDocuments({ followerId: req.userId, followeeId: userId })) > 0
      : false;
    res.json({ user: publicUser(u), stats: await stats(userId), isFollowing });
  });

  app.get("/users/:username/feed", async (req, res) => {
    const u = await findProfile(req, res);
    if (!u) return;
    const userId = String(u._id);
    const posts = await activity.find({ userId }).sort({ createdAt: -1 }).limit(60).toArray();
    const [bookCards, reading] = await Promise.all([
      cards(posts.map((p) => p.bookId)),
      progress.find({ userId, bookId: { $in: posts.map((p) => p.bookId) } }).toArray(),
    ]);
    const progressOf = new Map(reading.map((p) => [p.bookId, p]));
    res.json(
      posts
        .map((p) => {
          const pr = progressOf.get(p.bookId);
          return {
            id: String(p._id),
            type: p.type,
            createdAt: p.createdAt,
            book: bookCards.get(p.bookId) || null,
            chapter: p.chapter ?? null,
            chapterTitle: p.chapterTitle ?? null,
            chapters: (p.chapters || []).sort((a, b) => a.number - b.number),
            progress: pr ? { chaptersRead: (pr.chaptersRead || []).length, totalChapters: pr.totalChapters } : null,
          };
        })
        .filter((p) => p.book)
        .filter(byGenre(req.query.genre))
    );
  });

  app.get("/users/:username/reading", async (req, res) => {
    const u = await findProfile(req, res);
    if (!u) return;
    const list = await progress.find({ userId: String(u._id) }).sort({ updatedAt: -1 }).toArray();
    const bookCards = await cards(list.map((p) => p.bookId));
    res.json(
      list
        .map((p) => ({
          book: bookCards.get(p.bookId) || null,
          totalChapters: p.totalChapters,
          chaptersRead: (p.chaptersRead || []).sort((a, b) => a - b),
          chapterTitles: p.chapterTitles || {},
          currentChapter: p.currentChapter,
          currentChapterTitle: p.currentChapterTitle,
          startedAt: p.startedAt,
          updatedAt: p.updatedAt,
          finishedAt: p.finishedAt,
        }))
        .filter((p) => p.book)
        .filter(byGenre(req.query.genre))
    );
  });

  app.get("/users/:username/likes", async (req, res) => {
    const u = await findProfile(req, res);
    if (!u) return;
    const list = await likes.find({ userId: String(u._id) }).sort({ createdAt: -1 }).toArray();
    const bookCards = await cards(list.map((l) => l.bookId));
    res.json(
      list
        .map((l) => ({ book: bookCards.get(l.bookId) || null, likedAt: l.createdAt }))
        .filter((l) => l.book)
        .filter(byGenre(req.query.genre))
    );
  });

  // Shared with social.js and chat.js
  return { requireUser, publicUser, cards };
};
