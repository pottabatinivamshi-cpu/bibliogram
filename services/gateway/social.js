// Following, people search and the community feed.
//
//   People
//     GET    /people?q=                         search users by username or display name
//     POST   /users/:username/follow   DELETE   follow / unfollow (instant, like a public Instagram account)
//     GET    /users/:username/followers  /following
//   Community
//     GET    /community?scope=following|everyone&before=ISO   posts and book reviews, newest first
//                                        (reading activity stays on profiles, not in Community)
//     GET    /users/:username/posts             one person's written posts
//     POST   /posts                     { text, bookId? }  or a review: { type: "review", text, bookId, rating: 1-5 }
//     DELETE /posts/:id                 own posts only
//     GET    /posts/:id                 one post with its comments
//     POST   /posts/:id/like   DELETE   heart a post
//     POST   /posts/:id/comments        { text }
//
// Every list of people carries isFollowing for the signed-in user, so the app can show Follow / Following.
const { ObjectId } = require("mongodb");

const PAGE = 30;
const POST_MAX = 1000;
const COMMENT_MAX = 500;

module.exports = function social(app, { usersDb, books, requireUser, publicUser, cards }) {
  const userCol = usersDb.collection("users");
  const follows = usersDb.collection("follows");
  const posts = usersDb.collection("posts");
  const postLikes = usersDb.collection("post_likes");
  const comments = usersDb.collection("comments");

  follows.createIndex({ followerId: 1, followeeId: 1 }, { unique: true });
  follows.createIndex({ followeeId: 1 });
  posts.createIndex({ createdAt: -1 });
  posts.createIndex({ userId: 1, createdAt: -1 });
  postLikes.createIndex({ postId: 1, userId: 1 }, { unique: true });
  comments.createIndex({ postId: 1, createdAt: 1 });

  const fail = (res, status, error) => res.status(status).json({ error });
  const escapeRegex = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const oid = (id) => (ObjectId.isValid(id) ? new ObjectId(id) : null);

  // { id → public user } for a list of user ids
  async function usersById(ids) {
    const list = await userCol.find({ _id: { $in: [...new Set(ids)].map(oid).filter(Boolean) } }).toArray();
    return new Map(list.map((u) => [String(u._id), publicUser(u)]));
  }

  // Which of these users the viewer follows
  async function followingSet(viewerId, ids) {
    if (!viewerId) return new Set();
    const rows = await follows.find({ followerId: viewerId, followeeId: { $in: ids } }).toArray();
    return new Set(rows.map((r) => r.followeeId));
  }

  async function peopleList(viewerId, users) {
    const ids = users.map((u) => String(u._id));
    const [mine, counts] = await Promise.all([
      followingSet(viewerId, ids),
      follows.aggregate([{ $match: { followeeId: { $in: ids } } }, { $group: { _id: "$followeeId", n: { $sum: 1 } } }]).toArray(),
    ]);
    const followers = new Map(counts.map((c) => [c._id, c.n]));
    return users.map((u) => ({
      ...publicUser(u),
      followers: followers.get(String(u._id)) || 0,
      isFollowing: mine.has(String(u._id)),
      isMe: viewerId === String(u._id),
    }));
  }

  async function findUser(req, res) {
    const u = await userCol.findOne({ username: String(req.params.username).toLowerCase() });
    if (!u) fail(res, 404, `No user @${req.params.username}`);
    return u;
  }

  // ── people ───────────────────────────────────────────

  app.get("/people", async (req, res) => {
    const q = String(req.query.q || "").trim().slice(0, 40);
    if (!q) return res.json({ results: [] });
    const re = new RegExp(escapeRegex(q.replace(/^@/, "")), "i");
    const users = await userCol.find({ $or: [{ username: re }, { displayName: re }] }).limit(30).toArray();
    res.json({ results: await peopleList(req.userId, users) });
  });

  app.post("/users/:username/follow", requireUser, async (req, res) => {
    const target = await findUser(req, res);
    if (!target) return;
    const followerId = String(req.user._id);
    const followeeId = String(target._id);
    if (followerId === followeeId) return fail(res, 400, "You can't follow yourself");
    await follows.updateOne(
      { followerId, followeeId },
      { $setOnInsert: { followerId, followeeId, createdAt: new Date() } },
      { upsert: true }
    );
    res.json({ isFollowing: true, followers: await follows.countDocuments({ followeeId }) });
  });

  app.delete("/users/:username/follow", requireUser, async (req, res) => {
    const target = await findUser(req, res);
    if (!target) return;
    const followeeId = String(target._id);
    await follows.deleteOne({ followerId: String(req.user._id), followeeId });
    res.json({ isFollowing: false, followers: await follows.countDocuments({ followeeId }) });
  });

  for (const [path, mine, theirs] of [
    ["followers", "followeeId", "followerId"],
    ["following", "followerId", "followeeId"],
  ]) {
    app.get(`/users/:username/${path}`, async (req, res) => {
      const u = await findUser(req, res);
      if (!u) return;
      const rows = await follows.find({ [mine]: String(u._id) }).sort({ createdAt: -1 }).limit(200).toArray();
      const people = await userCol.find({ _id: { $in: rows.map((r) => oid(r[theirs])).filter(Boolean) } }).toArray();
      const order = new Map(rows.map((r, i) => [r[theirs], i]));
      people.sort((a, b) => order.get(String(a._id)) - order.get(String(b._id)));
      res.json(await peopleList(req.userId, people));
    });
  }

  // ── community ────────────────────────────────────────

  // Posts and reviews in the shape the feed shows
  async function hydratePosts(list, viewerId) {
    const ids = list.map((p) => p._id);
    const [authors, bookCards, liked, likeCounts, commentCounts] = await Promise.all([
      usersById(list.map((p) => p.userId)),
      cards(list.map((p) => p.bookId).filter(Boolean)),
      viewerId ? postLikes.find({ postId: { $in: ids }, userId: viewerId }).toArray() : [],
      postLikes.aggregate([{ $match: { postId: { $in: ids } } }, { $group: { _id: "$postId", n: { $sum: 1 } } }]).toArray(),
      comments.aggregate([{ $match: { postId: { $in: ids } } }, { $group: { _id: "$postId", n: { $sum: 1 } } }]).toArray(),
    ]);
    const likedSet = new Set(liked.map((l) => String(l.postId)));
    const likes = new Map(likeCounts.map((c) => [String(c._id), c.n]));
    const commentsN = new Map(commentCounts.map((c) => [String(c._id), c.n]));
    return list
      .map((p) => ({
        kind: "post",
        id: String(p._id),
        postType: p.type === "review" ? "review" : "post",
        rating: p.type === "review" ? p.rating : null,
        user: authors.get(p.userId) || null,
        text: p.text,
        book: p.bookId ? bookCards.get(p.bookId) || null : null,
        createdAt: p.createdAt,
        likeCount: likes.get(String(p._id)) || 0,
        liked: likedSet.has(String(p._id)),
        commentCount: commentsN.get(String(p._id)) || 0,
      }))
      .filter((p) => p.user);
  }

  app.get("/community", async (req, res) => {
    const scope = req.query.scope === "following" ? "following" : "everyone";
    const before = req.query.before ? new Date(String(req.query.before)) : null;
    const filter = {};
    if (before && !isNaN(before)) filter.createdAt = { $lt: before };
    if (scope === "following") {
      if (!req.userId) return fail(res, 401, "Sign in to see people you follow");
      const rows = await follows.find({ followerId: req.userId }).toArray();
      // your own posts too, as on Instagram
      filter.userId = { $in: [req.userId, ...rows.map((r) => r.followeeId)] };
    }
    const list = await posts.find(filter).sort({ createdAt: -1 }).limit(PAGE).toArray();
    const items = await hydratePosts(list, req.userId);
    res.json({ items, next: items.length === PAGE ? items[items.length - 1].createdAt : null });
  });

  // A profile's own written posts
  app.get("/users/:username/posts", async (req, res) => {
    const u = await findUser(req, res);
    if (!u) return;
    const list = await posts.find({ userId: String(u._id) }).sort({ createdAt: -1 }).limit(60).toArray();
    res.json(await hydratePosts(list, req.userId));
  });

  app.post("/posts", requireUser, async (req, res) => {
    const text = String(req.body?.text || "").trim();
    if (!text) return fail(res, 400, "Write something first");
    if (text.length > POST_MAX) return fail(res, 400, `Posts can be ${POST_MAX} characters at most`);
    const bookId = req.body?.bookId ? String(req.body.bookId) : null;
    if (bookId && !(await books.countDocuments({ _id: bookId }))) return fail(res, 404, `No book ${bookId}`);
    const review = req.body?.type === "review";
    const rating = Number(req.body?.rating);
    if (review && !bookId) return fail(res, 400, "Choose the book you are reviewing");
    if (review && !(Number.isInteger(rating) && rating >= 1 && rating <= 5)) return fail(res, 400, "Give the book 1 to 5 stars");
    const doc = {
      userId: String(req.user._id),
      text,
      bookId,
      ...(review ? { type: "review", rating } : {}),
      createdAt: new Date(),
    };
    const { insertedId } = await posts.insertOne(doc);
    res.status(201).json((await hydratePosts([{ ...doc, _id: insertedId }], doc.userId))[0]);
  });

  app.get("/posts/:id", async (req, res) => {
    const p = oid(req.params.id) && (await posts.findOne({ _id: oid(req.params.id) }));
    if (!p) return fail(res, 404, "Post not found");
    const [post] = await hydratePosts([p], req.userId);
    const list = await comments.find({ postId: p._id }).sort({ createdAt: 1 }).limit(300).toArray();
    const authors = await usersById(list.map((c) => c.userId));
    res.json({
      post,
      comments: list
        .map((c) => ({ id: String(c._id), user: authors.get(c.userId) || null, text: c.text, createdAt: c.createdAt }))
        .filter((c) => c.user),
    });
  });

  app.delete("/posts/:id", requireUser, async (req, res) => {
    const id = oid(req.params.id);
    const r = id ? await posts.deleteOne({ _id: id, userId: String(req.user._id) }) : { deletedCount: 0 };
    if (!r.deletedCount) return fail(res, 404, "Post not found");
    await Promise.all([postLikes.deleteMany({ postId: id }), comments.deleteMany({ postId: id })]);
    res.json({ deleted: true });
  });

  async function likeState(postId, userId) {
    const [likeCount, mine] = await Promise.all([
      postLikes.countDocuments({ postId }),
      postLikes.countDocuments({ postId, userId }),
    ]);
    return { likeCount, liked: mine > 0 };
  }

  app.post("/posts/:id/like", requireUser, async (req, res) => {
    const postId = oid(req.params.id);
    if (!postId || !(await posts.countDocuments({ _id: postId }))) return fail(res, 404, "Post not found");
    const userId = String(req.user._id);
    await postLikes.updateOne({ postId, userId }, { $setOnInsert: { postId, userId, createdAt: new Date() } }, { upsert: true });
    res.json(await likeState(postId, userId));
  });

  app.delete("/posts/:id/like", requireUser, async (req, res) => {
    const postId = oid(req.params.id);
    if (!postId) return fail(res, 404, "Post not found");
    const userId = String(req.user._id);
    await postLikes.deleteOne({ postId, userId });
    res.json(await likeState(postId, userId));
  });

  app.post("/posts/:id/comments", requireUser, async (req, res) => {
    const postId = oid(req.params.id);
    if (!postId || !(await posts.countDocuments({ _id: postId }))) return fail(res, 404, "Post not found");
    const text = String(req.body?.text || "").trim();
    if (!text) return fail(res, 400, "Write a comment first");
    if (text.length > COMMENT_MAX) return fail(res, 400, `Comments can be ${COMMENT_MAX} characters at most`);
    const doc = { postId, userId: String(req.user._id), text, createdAt: new Date() };
    const { insertedId } = await comments.insertOne(doc);
    res.status(201).json({ id: String(insertedId), user: publicUser(req.user), text, createdAt: doc.createdAt });
  });
};
