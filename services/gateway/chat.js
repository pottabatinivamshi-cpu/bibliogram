// Direct messages between users, live over socket.io.
//
//   HTTP (history, list)
//     GET  /conversations                    my conversations, newest first, with the other person + unread count
//     POST /conversations     { username }   open (or create) the conversation with someone
//     GET  /conversations/:id/messages?before=ISO   50 at a time, oldest first
//     POST /conversations/:id/messages { text }     send without a socket (same as "message:send")
//     POST /conversations/:id/read           mark as read
//     DELETE /conversations/:id/messages/:messageId   unsend one of your own messages
//     GET  /messages/unread                  total unread, for the badge
//
//   socket.io (signed in with the same session cookie as the HTTP API)
//     client → "message:send" { conversationId, text }, ack → { message } | { error }
//     client → "typing"       { conversationId }
//     server → "message:new"  { conversationId, message }      to both people
//     server → "typing"       { conversationId, userId }       to the other person
//     server → "conversation:read" { conversationId, userId }  to the other person
//     server → "message:deleted" { conversationId, messageId, lastMessage }  to both people
//
// Every socket joins the room "user:<id>", so a message reaches all of a person's open tabs and devices.
const { Server } = require("socket.io");
const { ObjectId } = require("mongodb");

const MESSAGE_MAX = 2000;
const PAGE = 50;

module.exports = function chat(app, server, { usersDb, requireUser, publicUser, sessionOf, origins }) {
  const userCol = usersDb.collection("users");
  const conversations = usersDb.collection("conversations");
  const messages = usersDb.collection("messages");

  conversations.createIndex({ key: 1 }, { unique: true });
  conversations.createIndex({ members: 1, updatedAt: -1 });
  messages.createIndex({ conversationId: 1, createdAt: -1 });

  const io = new Server(server, { cors: { origin: origins, credentials: true } });
  const room = (userId) => `user:${userId}`;
  const fail = (res, status, error) => res.status(status).json({ error });
  const oid = (id) => (ObjectId.isValid(id) ? new ObjectId(id) : null);

  const publicMessage = (m) => ({
    id: String(m._id),
    conversationId: String(m.conversationId),
    senderId: m.senderId,
    text: m.text,
    createdAt: m.createdAt,
  });

  // The conversation if userId is in it
  async function memberOf(conversationId, userId) {
    const id = oid(conversationId);
    return id ? conversations.findOne({ _id: id, members: userId }) : null;
  }

  async function sendMessage(senderId, conversationId, rawText) {
    const text = String(rawText || "").trim();
    if (!text) throw new Error("Write a message first");
    if (text.length > MESSAGE_MAX) throw new Error(`Messages can be ${MESSAGE_MAX} characters at most`);
    const conv = await memberOf(conversationId, senderId);
    if (!conv) throw new Error("Conversation not found");
    const other = conv.members.find((m) => m !== senderId);
    const doc = { conversationId: conv._id, senderId, text, createdAt: new Date() };
    const { insertedId } = await messages.insertOne(doc);
    await conversations.updateOne(
      { _id: conv._id },
      {
        $set: { updatedAt: doc.createdAt, lastMessage: { text, senderId, createdAt: doc.createdAt } },
        $inc: { [`unread.${other}`]: 1 },
      }
    );
    const message = publicMessage({ ...doc, _id: insertedId });
    io.to(room(senderId)).to(room(other)).emit("message:new", { conversationId: String(conv._id), message });
    return message;
  }

  // ── HTTP ─────────────────────────────────────────────

  app.get("/conversations", requireUser, async (req, res) => {
    const me = String(req.user._id);
    const list = await conversations.find({ members: me }).sort({ updatedAt: -1 }).limit(100).toArray();
    const others = await userCol
      .find({ _id: { $in: list.map((c) => oid(c.members.find((m) => m !== me))).filter(Boolean) } })
      .toArray();
    const byId = new Map(others.map((u) => [String(u._id), publicUser(u)]));
    res.json(
      list
        .map((c) => ({
          id: String(c._id),
          user: byId.get(c.members.find((m) => m !== me)) || null,
          lastMessage: c.lastMessage || null,
          unread: c.unread?.[me] || 0,
          updatedAt: c.updatedAt,
        }))
        .filter((c) => c.user)
    );
  });

  app.post("/conversations", requireUser, async (req, res) => {
    const me = String(req.user._id);
    const other = await userCol.findOne({ username: String(req.body?.username || "").toLowerCase() });
    if (!other) return fail(res, 404, "User not found");
    const otherId = String(other._id);
    if (otherId === me) return fail(res, 400, "You can't message yourself");
    const members = [me, otherId].sort();
    const now = new Date();
    await conversations.updateOne(
      { key: members.join("|") },
      { $setOnInsert: { key: members.join("|"), members, createdAt: now, updatedAt: now, unread: {} } },
      { upsert: true }
    );
    const conv = await conversations.findOne({ key: members.join("|") });
    res.json({ id: String(conv._id), user: publicUser(other), lastMessage: conv.lastMessage || null, unread: conv.unread?.[me] || 0 });
  });

  app.get("/conversations/:id/messages", requireUser, async (req, res) => {
    const me = String(req.user._id);
    const conv = await memberOf(req.params.id, me);
    if (!conv) return fail(res, 404, "Conversation not found");
    const filter = { conversationId: conv._id };
    const before = req.query.before ? new Date(String(req.query.before)) : null;
    if (before && !isNaN(before)) filter.createdAt = { $lt: before };
    const list = await messages.find(filter).sort({ createdAt: -1 }).limit(PAGE).toArray();
    const other = await userCol.findOne({ _id: oid(conv.members.find((m) => m !== me)) });
    res.json({
      user: other ? publicUser(other) : null,
      messages: list.reverse().map(publicMessage),
      more: list.length === PAGE,
    });
  });

  app.post("/conversations/:id/messages", requireUser, async (req, res) => {
    try {
      res.status(201).json(await sendMessage(String(req.user._id), req.params.id, req.body?.text));
    } catch (err) {
      fail(res, 400, err.message);
    }
  });

  // Unsend: only the sender, like Instagram. Fixes the inbox preview and the other person's unread count.
  app.delete("/conversations/:id/messages/:messageId", requireUser, async (req, res) => {
    const me = String(req.user._id);
    const conv = await memberOf(req.params.id, me);
    const messageId = oid(req.params.messageId);
    if (!conv || !messageId) return fail(res, 404, "Message not found");
    const msg = await messages.findOne({ _id: messageId, conversationId: conv._id });
    if (!msg) return fail(res, 404, "Message not found");
    if (msg.senderId !== me) return fail(res, 403, "You can only unsend your own messages");

    // still unread by them? (it is among my latest `unread` messages) → one fewer unread
    const other = conv.members.find((m) => m !== me);
    const unread = conv.unread?.[other] || 0;
    const stillUnread = unread > 0 &&
      (await messages.find({ conversationId: conv._id, senderId: me }).sort({ createdAt: -1 }).limit(unread).toArray())
        .some((m) => m._id.equals(messageId));

    await messages.deleteOne({ _id: messageId });
    const [latest] = await messages.find({ conversationId: conv._id }).sort({ createdAt: -1 }).limit(1).toArray();
    const lastMessage = latest ? { text: latest.text, senderId: latest.senderId, createdAt: latest.createdAt } : null;
    await conversations.updateOne(
      { _id: conv._id },
      { $set: { lastMessage }, ...(stillUnread ? { $inc: { [`unread.${other}`]: -1 } } : {}) }
    );

    const event = { conversationId: String(conv._id), messageId: String(messageId), lastMessage };
    io.to(room(me)).to(room(other)).emit("message:deleted", event);
    res.json({ deleted: true, ...event });
  });

  app.post("/conversations/:id/read", requireUser, async (req, res) => {
    const me = String(req.user._id);
    const conv = await memberOf(req.params.id, me);
    if (!conv) return fail(res, 404, "Conversation not found");
    await conversations.updateOne({ _id: conv._id }, { $set: { [`unread.${me}`]: 0 } });
    const other = conv.members.find((m) => m !== me);
    io.to(room(other)).emit("conversation:read", { conversationId: String(conv._id), userId: me });
    res.json({ read: true });
  });

  app.get("/messages/unread", requireUser, async (req, res) => {
    const me = String(req.user._id);
    const [r] = await conversations
      .aggregate([{ $match: { members: me } }, { $group: { _id: null, n: { $sum: { $ifNull: [`$unread.${me}`, 0] } } } }])
      .toArray();
    res.json({ unread: r?.n || 0 });
  });

  // ── socket.io ────────────────────────────────────────

  io.use(async (socket, next) => {
    try {
      const s = await sessionOf(socket.handshake.headers);
      if (!s) return next(new Error("Sign in first"));
      socket.data.userId = s.user.id;
      next();
    } catch {
      next(new Error("Sign in first"));
    }
  });

  io.on("connection", (socket) => {
    const me = socket.data.userId;
    socket.join(room(me));

    socket.on("message:send", async ({ conversationId, text } = {}, ack) => {
      try {
        const message = await sendMessage(me, conversationId, text);
        if (typeof ack === "function") ack({ message });
      } catch (err) {
        if (typeof ack === "function") ack({ error: err.message });
      }
    });

    socket.on("typing", async ({ conversationId } = {}) => {
      const conv = await memberOf(conversationId, me);
      if (conv) io.to(room(conv.members.find((m) => m !== me))).emit("typing", { conversationId, userId: me });
    });
  });

  return io;
};
