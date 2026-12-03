// ─── Routes: Friends + friend requests ───────────────────────────────────────

const { Router } = require("express");
const { Friend, FriendRequest, User, Card, ListModel } = require("../lib/db");
const { areFriends, sortPair, listFriendIds, pushNotification } = require("../lib/social");
const { publishRealtime } = require("../lib/realtimeBridge");
const { resolveUserId } = require("../lib/auth");
const { requireAccount, isBlockedEitherWay } = require("../lib/moderation");

const router = Router();

router.post("/api/friends/request", requireAccount, async (req, res) => {
  try {
    const fromUserId = resolveUserId(req);
    const toUserId   = String(req.body.toUserId   || "").trim();
    if (!fromUserId) return res.status(401).json({ error: "Authentication required" });
    if (!toUserId) return res.status(400).json({ error: "Missing user ids" });
    if (fromUserId === toUserId)  return res.status(400).json({ error: "Cannot friend yourself" });
    if (await areFriends(fromUserId, toUserId)) return res.status(400).json({ error: "Already friends" });
    if (await isBlockedEitherWay(fromUserId, toUserId)) return res.status(403).json({ error: "You can't send a request to this user" });

    const existing = await FriendRequest.findOne({
      status: "pending",
      $or: [
        { fromUserId, toUserId },
        { fromUserId: toUserId, toUserId: fromUserId },
      ],
    });
    if (existing) return res.status(400).json({ error: "Request already exists" });

    const doc    = await FriendRequest.create({ fromUserId, toUserId, status: "pending" });
    const sender = await User.findOne({ userId: fromUserId }).lean();
    await publishRealtime({ event: "notif:refresh", room: toUserId, payload: {} });
    pushNotification(toUserId, "friend_request", {
      fromUserId,
      fromNickname:        sender?.nickname        || "",
      fromProfilePicture:  sender?.profilePicture  || "",
      requestId: String(doc._id),
    });
    res.status(201).json(doc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/friends/respond", requireAccount, async (req, res) => {
  try {
    const requestId = String(req.body.requestId || "");
    const userId    = resolveUserId(req);
    const accept    = !!req.body.accept;
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    if (!requestId) return res.status(400).json({ error: "Missing parameters" });

    // Atomically transition status from "pending" → accepted/declined.
    // The status:"pending" filter ensures only one concurrent response wins.
    const newStatus = accept ? "accepted" : "declined";
    const doc = await FriendRequest.findOneAndUpdate(
      { _id: requestId, toUserId: userId, status: "pending" },
      { $set: { status: newStatus } },
      { returnDocument: "after" },
    );

    if (!doc) {
      // Distinguish between "not found / wrong recipient" and "already handled".
      const existing = await FriendRequest.findById(requestId).lean();
      if (!existing) return res.status(404).json({ error: "Request not found" });
      if (existing.toUserId !== userId) return res.status(403).json({ error: "Not the recipient" });
      return res.status(400).json({ error: "Request already handled" });
    }

    if (accept) {
      const [a, b] = sortPair(doc.fromUserId, doc.toUserId);
      await Friend.updateOne({ userA: a, userB: b }, { $setOnInsert: { userA: a, userB: b } }, { upsert: true });
      const accepter = await User.findOne({ userId }).lean();
      await publishRealtime({ event: "notif:refresh", room: doc.fromUserId, payload: {} });
      pushNotification(doc.fromUserId, "friend_accepted", {
        byUserId:        userId,
        byNickname:      accepter?.nickname       || "",
        byProfilePicture:accepter?.profilePicture || "",
      });
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/friends", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const friends   = await Friend.find({ $or: [{ userA: userId }, { userB: userId }] }).lean();
    const friendIds = friends.map(f => (f.userA === userId ? f.userB : f.userA));
    const users     = await User.find({ userId: { $in: friendIds } }).lean();
    const map       = new Map(users.map(u => [u.userId, u]));
    res.json(friendIds.map(id => {
      const u = map.get(id) || {};
      return { userId: id, nickname: u.nickname || "", profilePicture: u.profilePicture || "" };
    }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/friends/requests", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const [incoming, outgoing] = await Promise.all([
      FriendRequest.find({ toUserId:   userId, status: "pending" }).sort({ createdAt: -1 }).lean(),
      FriendRequest.find({ fromUserId: userId, status: "pending" }).sort({ createdAt: -1 }).lean(),
    ]);
    const otherIds = Array.from(new Set([
      ...incoming.map(r => r.fromUserId),
      ...outgoing.map(r => r.toUserId),
    ]));
    const users = await User.find({ userId: { $in: otherIds } }).lean();
    const map   = new Map(users.map(u => [u.userId, u]));
    const decorate = (r, peerId) => {
      const u = map.get(peerId) || {};
      return {
        _id: r._id, fromUserId: r.fromUserId, toUserId: r.toUserId, status: r.status,
        peerId, nickname: u.nickname || "", profilePicture: u.profilePicture || "",
        createdAt: r.createdAt,
      };
    };
    res.json({
      incoming: incoming.map(r => decorate(r, r.fromUserId)),
      outgoing: outgoing.map(r => decorate(r, r.toUserId)),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/api/friends/requests/:requestId", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const doc    = await FriendRequest.findById(req.params.requestId);
    if (!doc) return res.status(404).json({ error: "Request not found" });
    if (doc.fromUserId !== userId && doc.toUserId !== userId) return res.status(403).json({ error: "Not allowed" });
    await FriendRequest.deleteOne({ _id: doc._id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/api/friends/:friendId", async (req, res) => {
  try {
    const userId   = resolveUserId(req);
    const friendId = req.params.friendId;
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    if (!friendId) return res.status(400).json({ error: "Missing parameters" });
    const [a, b] = sortPair(userId, friendId);
    await Friend.deleteOne({ userA: a, userB: b });
    await FriendRequest.deleteMany({
      $or: [
        { fromUserId: userId, toUserId: friendId },
        { fromUserId: friendId, toUserId: userId },
      ],
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/friends/:friendId/lists", async (req, res) => {
  try {
    const viewerId = resolveUserId(req);
    const friendId = req.params.friendId;
    if (!viewerId) return res.status(401).json({ error: "Authentication required" });
    if (!friendId) return res.status(400).json({ error: "Missing parameters" });
    if (!(await areFriends(viewerId, friendId))) return res.status(403).json({ error: "Not friends" });

    const [user, lists, cards] = await Promise.all([
      User.findOne({ userId: friendId }).lean(),
      ListModel.find({ userId: friendId, isPrivate: { $ne: true } }).lean(),
      Card.find({ userId: friendId }).sort({ createdAt: -1 }).lean(),
    ]);
    const publicListIds = new Set(lists.map(l => l.listId));
    const visibleCards  = cards.filter(c => publicListIds.has(String(c.listId)));
    res.json({
      user: user
        ? { userId: user.userId, nickname: user.nickname, profilePicture: user.profilePicture }
        : { userId: friendId, nickname: "", profilePicture: "" },
      lists,
      cards: visibleCards,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
