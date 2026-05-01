// ─── Routes: Users, Account linking, Lists, List logos ───────────────────────

const path   = require("path");
const { randomUUID } = require("crypto");
const { Router } = require("express");
const { User, LinkCode, ListModel } = require("../lib/db");
const { uploadToR2, listLogoUpload } = require("../lib/r2");

const router = Router();

const ADMIN_KEY        = process.env.ADMIN_KEY || "";
const LINK_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I

// ── User profiles ──────────────────────────────────────────────────────────────

router.post("/api/users/upsert", async (req, res) => {
  try {
    const userId   = String(req.body.userId   || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const nickname       = String(req.body.nickname       || "").trim();
    const profilePicture = String(req.body.profilePicture || "");
    const user = await User.findOneAndUpdate(
      { userId },
      { userId, nickname, nicknameLower: nickname.toLowerCase(), profilePicture },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    const today = new Date().toISOString().slice(0, 10);
    const scansUsedToday = user.scanDate === today ? (user.scanCount || 0) : 0;
    const scansLimit = user.plan === 'premium' ? 100 : 3;
    res.json({
      userId: user.userId,
      nickname: user.nickname,
      profilePicture: user.profilePicture,
      plan: user.plan || 'free',
      scansUsedToday,
      scansLimit,
      scansRemaining: Math.max(0, scansLimit - scansUsedToday),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/users/search", async (req, res) => {
  try {
    const q         = String(req.query.q         || "").trim().toLowerCase();
    const excludeId = String(req.query.excludeId || "");
    if (!q) return res.json([]);
    const safe   = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const filter = { nicknameLower: { $regex: safe } };
    if (excludeId) filter.userId = { $ne: excludeId };
    const users = await User.find(filter).limit(20).lean();
    res.json(users.map(u => ({ userId: u.userId, nickname: u.nickname, profilePicture: u.profilePicture })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/users/:userId", async (req, res) => {
  try {
    const userId = String(req.params.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    const user = await User.findOneAndUpdate(
      { userId },
      {
        $setOnInsert: {
          userId,
          nickname: "",
          nicknameLower: "",
          profilePicture: "",
          plan: "free",
          scanCount: 0,
          scanDate: "",
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();

    const today = new Date().toISOString().slice(0, 10);
    const scansUsedToday = user.scanDate === today ? (user.scanCount || 0) : 0;
    const scansLimit = user.plan === 'premium' ? 100 : 3;
    res.json({
      userId: user.userId,
      nickname: user.nickname,
      profilePicture: user.profilePicture,
      plan: user.plan || 'free',
      scansUsedToday,
      scansLimit,
      scansRemaining: Math.max(0, scansLimit - scansUsedToday),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Account linking ────────────────────────────────────────────────────────────

router.post("/api/account/link-code", async (req, res) => {
  try {
    const userId = String(req.body.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    let code;
    for (let attempt = 0; attempt < 10; attempt++) {
      code = Array.from(
        { length: 8 },
        () => LINK_CODE_CHARS[Math.floor(Math.random() * LINK_CODE_CHARS.length)]
      ).join("");
      if (!(await LinkCode.findOne({ code }))) break;
    }
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await LinkCode.create({ code, userId, expiresAt });
    res.json({ code, expiresAt });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/account/adopt", async (req, res) => {
  try {
    const code = String(req.body.code || "").trim().toUpperCase();
    if (!code) return res.status(400).json({ error: "Missing code" });
    const entry = await LinkCode.findOne({ code, used: false });
    if (!entry) return res.status(404).json({ error: "Code not found or already used" });
    if (entry.expiresAt < new Date()) {
      await LinkCode.deleteOne({ _id: entry._id });
      return res.status(410).json({ error: "Code has expired" });
    }
    await LinkCode.updateOne({ _id: entry._id }, { used: true });
    res.json({ userId: entry.userId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Lists ──────────────────────────────────────────────────────────────────────

router.put("/api/lists", async (req, res) => {
  try {
    const userId = String(req.body.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const lists   = Array.isArray(req.body.lists) ? req.body.lists : [];
    const ops     = [];
    const keepIds = [];
    for (const raw of lists) {
      const listId = String(raw?.listId || raw?.id || "").trim();
      if (!listId) continue;
      keepIds.push(listId);
      ops.push({
        updateOne: {
          filter: { userId, listId },
          update: {
            $set: {
              userId,
              listId,
              name:       String(raw?.name      || ""),
              isPrivate:  !!raw?.isPrivate,
              isWishlist: !!raw?.isWishlist,
              logoUrl:    String(raw?.logoUrl   || ""),
            },
          },
          upsert: true,
        },
      });
    }
    if (ops.length) await ListModel.bulkWrite(ops, { ordered: false });
    await ListModel.deleteMany({ userId, listId: { $nin: keepIds } });
    const out = await ListModel.find({ userId }).lean();
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/lists", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const out = await ListModel.find({ userId }).lean();
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/list-logo", listLogoUpload.single("logo"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const userId = req.body.userId || "unknown";
    const ext    = path.extname(req.file.originalname) || ".jpg";
    const key    = `listlogo-${userId}-${randomUUID()}${ext}`;
    const publicUrl = await uploadToR2(req.file.buffer, key, req.file.mimetype);
    res.json({ logoUrl: publicUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PUT /api/admin/users/:userId/plan
router.put("/api/admin/users/:userId/plan", async (req, res) => {
  const authKey = String(req.headers["x-admin-key"] || "").trim();
  if (!ADMIN_KEY || authKey !== ADMIN_KEY) return res.status(403).json({ error: "Forbidden" });

  const { userId } = req.params;
  const { plan } = req.body;
  if (!['free', 'premium'].includes(plan)) return res.status(400).json({ error: "Invalid plan" });

  const user = await User.findOneAndUpdate(
    { userId },
    { $set: { plan } },
    { new: true, upsert: true }
  ).lean();
  res.json(user);
});

module.exports = router;
