// ─── Routes: Notifications, notification prefs, app updates ──────────────────

const { Router } = require("express");
const { Notification, NotifPrefs, FriendRequest, Friend, Post, User, AppUpdate } = require("../lib/db");
const { listFriendIds } = require("../lib/social");

const ADMIN_KEY = process.env.ADMIN_KEY || "";

const router = Router();

// ── Quick badge counts ─────────────────────────────────────────────────────────

router.get("/api/notifications", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    const sincePosts   = req.query.sincePosts   ? new Date(String(req.query.sincePosts))   : null;
    const sinceFriends = req.query.sinceFriends ? new Date(String(req.query.sinceFriends)) : null;
    const friendIds    = await listFriendIds(userId);

    const [incomingCount, newPostsCount, newFriends] = await Promise.all([
      FriendRequest.countDocuments({ toUserId: userId, status: "pending" }),
      friendIds.length && sincePosts && !isNaN(+sincePosts)
        ? Post.countDocuments({ userId: { $in: friendIds }, createdAt: { $gt: sincePosts } })
        : Promise.resolve(0),
      sinceFriends && !isNaN(+sinceFriends)
        ? Friend.find({
            $or: [{ userA: userId }, { userB: userId }],
            createdAt: { $gt: sinceFriends },
          }).lean()
        : Promise.resolve([]),
    ]);

    const newFriendIds   = (newFriends || []).map(f => (f.userA === userId ? f.userB : f.userA));
    const newFriendUsers = newFriendIds.length
      ? await User.find({ userId: { $in: newFriendIds } }).lean()
      : [];

    res.json({
      incomingRequests: incomingCount,
      newPosts: newPostsCount,
      newFriends: newFriendUsers.map(u => ({
        userId:         u.userId,
        nickname:       u.nickname       || "",
        profilePicture: u.profilePicture || "",
      })),
      now: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Notification inbox ─────────────────────────────────────────────────────────

router.get("/api/notifications/inbox", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const limit       = Math.min(100, Math.max(1, parseInt(String(req.query.limit || "50"), 10) || 50));
    const items       = await Notification.find({ userId }).sort({ createdAt: -1 }).limit(limit).lean();
    const unreadCount = await Notification.countDocuments({ userId, read: false });
    res.json({ items, unreadCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/notifications/mark-read", async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    const ids    = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    await Notification.updateMany({ userId, _id: { $in: ids } }, { $set: { read: true } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/notifications/mark-all-read", async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    await Notification.updateMany({ userId, read: false }, { $set: { read: true } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/api/notifications/clear-all", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    await Notification.deleteMany({ userId });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Notification preferences ───────────────────────────────────────────────────

router.get("/api/notification-prefs", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const prefs = await NotifPrefs.findOne({ userId }).lean() || {
      userId, friendRequest: true, friendAccepted: true, newPost: true,
      newComment: true, appUpdate: true, conventionUpdate: true,
      followedUsers: [], followedConventions: [],
    };
    res.json(prefs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put("/api/notification-prefs", async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const allowed = ["friendRequest","friendAccepted","newPost","newComment","appUpdate","conventionUpdate","followedUsers","followedConventions"];
    const update  = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) update[key] = req.body[key];
    }
    const prefs = await NotifPrefs.findOneAndUpdate(
      { userId },
      { $set: update },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    res.json(prefs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── App update announcements (admin) ───────────────────────────────────────────

router.get("/api/app-updates", async (req, res) => {
  try {
    const limit = Math.min(20, Math.max(1, parseInt(String(req.query.limit || "10"), 10) || 10));
    const rows  = await AppUpdate.find().sort({ createdAt: -1 }).limit(limit).lean();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/app-updates", async (req, res) => {
  try {
    const authKey = String(req.headers["x-admin-key"] || "").trim();
    if (!ADMIN_KEY || authKey !== ADMIN_KEY) return res.status(403).json({ error: "Forbidden" });
    const version  = String(req.body?.version  || "").trim();
    const title    = String(req.body?.title    || "").trim();
    const body     = String(req.body?.body     || "").trim();
    const notify   = req.body?.notify !== false;
    if (!version || !title) return res.status(400).json({ error: "Missing version or title" });

    const doc = await AppUpdate.create({
      version, title, body, notify,
      authorId: String(req.body?.authorId || ""),
    });

    if (notify) {
      setImmediate(async () => {
        try {
          const { pushNotification: push } = require("../lib/social");
          const { User: UserModel }        = require("../lib/db");
          const optedOut = await NotifPrefs.find({ appUpdate: false }).distinct("userId");
          const users    = await UserModel.find({ userId: { $nin: optedOut } }).select("userId").lean();
          for (const u of users) {
            push(u.userId, "app_update", { version, title, body: body.slice(0, 200), docId: String(doc._id) });
          }
        } catch {}
      });
    }

    res.json(doc.toObject());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
