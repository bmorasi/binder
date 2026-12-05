// ─── Routes: Users, Account linking, Lists, List logos ───────────────────────

const path   = require("path");
const { randomUUID } = require("crypto");
const { Router } = require("express");
const {
  User,
  LinkCode,
  ListModel,
  Card,
  CollectionSnapshot,
  NotifPrefs,
  Notification,
  Deck,
  DeckShare,
  Share,
  Post,
  Convention,
  LegacyClaim,
} = require("../lib/db");
const { uploadToR2, listLogoUpload } = require("../lib/r2");
const { resolveUserId, requireAuth } = require("../lib/auth");

const { isAdminRequest } = require("../lib/moderation");

const { deriveStackKey } = require("../lib/cardStack");
const router = Router();

const LINK_CODE_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // no 0/O/1/I
const FREE_LIST_LIMIT = Math.max(1, Number(process.env.FREE_LIST_LIMIT || 25));
const PREMIUM_LIST_LIMIT = Math.max(FREE_LIST_LIMIT, Number(process.env.PREMIUM_LIST_LIMIT || 250));

function normalizeListName(value) {
  return String(value || "").trim().toLowerCase();
}

function getPlanListLimit(plan) {
  return String(plan || "free").toLowerCase() === "premium" ? PREMIUM_LIST_LIMIT : FREE_LIST_LIMIT;
}

function dedupeSelectedListCount(candidates = [], selectedKeys = []) {
  const picked = new Set(selectedKeys);
  const names = new Set();
  for (const candidate of candidates) {
    if (!picked.has(candidate.key)) continue;
    const norm = normalizeListName(candidate.name);
    if (!norm) continue;
    names.add(norm);
  }
  return names.size;
}

function buildListSelectionCandidates({ sourceLists = [], targetLists = [], sourceCounts = {}, targetCounts = {} }) {
  const targetNameSet = new Set(targetLists.map((list) => normalizeListName(list.name)).filter(Boolean));

  const candidates = [];
  for (const list of targetLists) {
    candidates.push({
      key: `target:${String(list.listId || "")}`,
      source: "target",
      listId: String(list.listId || ""),
      name: String(list.name || ""),
      isWishlist: !!list.isWishlist,
      isPrivate: !!list.isPrivate,
      logoUrl: String(list.logoUrl || ""),
      cardCount: Number(targetCounts[String(list.listId || "")] || 0),
      preselected: true,
    });
  }

  for (const list of sourceLists) {
    const sourceName = normalizeListName(list.name);
    candidates.push({
      key: `source:${String(list.listId || "")}`,
      source: "source",
      listId: String(list.listId || ""),
      name: String(list.name || ""),
      isWishlist: !!list.isWishlist,
      isPrivate: !!list.isPrivate,
      logoUrl: String(list.logoUrl || ""),
      cardCount: Number(sourceCounts[String(list.listId || "")] || 0),
      // If the target account already has a list with this name, we default to
      // skipping this one to avoid duplicates.
      preselected: sourceName ? !targetNameSet.has(sourceName) : false,
    });
  }

  return candidates;
}

function sanitizeUserSettings(input = {}) {
  const raw = input && typeof input === "object" ? input : {};
  const out = {};

  if (typeof raw.tab === "string") out.tab = raw.tab.slice(0, 40);
  if (typeof raw.activeList === "string") out.activeList = raw.activeList.slice(0, 120);
  if (typeof raw.targetList === "string") out.targetList = raw.targetList.slice(0, 120);
  if (typeof raw.theme === "string") out.theme = raw.theme.slice(0, 40);
  if (typeof raw.currency === "string") out.currency = raw.currency.slice(0, 16).toLowerCase();
  if (["auto", "cardmarket", "tcgplayer"].includes(raw.priceSource)) out.priceSource = raw.priceSource;
  if (typeof raw.tutorialDone === "boolean") out.tutorialDone = raw.tutorialDone;

  if (Array.isArray(raw.manualLists)) {
    out.manualLists = raw.manualLists.slice(0, 200).map((item) => ({
      id: String(item?.id || "").slice(0, 120),
      name: String(item?.name || "").slice(0, 120),
      isPrivate: !!item?.isPrivate,
      isWishlist: !!item?.isWishlist,
      logoUrl: String(item?.logoUrl || "").slice(0, 500),
    }));
  }

  if (raw.customTheme && typeof raw.customTheme === "object") {
    const custom = {};
    for (const [k, v] of Object.entries(raw.customTheme)) {
      const key = String(k || "").slice(0, 40);
      const val = String(v || "").slice(0, 40);
      if (key) custom[key] = val;
    }
    out.customTheme = custom;
  }

  return out;
}

async function cleanupLocalAccountData(userId) {
  const id = String(userId || "").trim();
  if (!id) return;
  await Promise.all([
    Card.deleteMany({ userId: id }),
    ListModel.deleteMany({ userId: id }),
    CollectionSnapshot.deleteMany({ userId: id }),
    Notification.deleteMany({ userId: id }),
    NotifPrefs.deleteMany({ userId: id }),
    LinkCode.deleteMany({ userId: id }),
    User.deleteOne({ userId: id }),
  ]);
}

// ── User profiles ──────────────────────────────────────────────────────────────

router.post("/api/users/upsert", async (req, res) => {
  try {
    const userId   = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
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

router.get("/api/users/settings", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    const user = await User.findOneAndUpdate(
      { userId },
      {
        $setOnInsert: {
          userId,
          nickname: "",
          nicknameLower: "",
          profilePicture: "",
          settings: {},
          plan: "free",
          scanCount: 0,
          scanDate: "",
        },
      },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    ).lean();

    res.json({ userId, settings: sanitizeUserSettings(user?.settings || {}), isAdmin: user?.isAdmin === true && !req.principal?.isAnonymous });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.put("/api/users/settings", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    const settings = sanitizeUserSettings(req.body.settings || {});
    const size = Buffer.byteLength(JSON.stringify(settings), "utf8");
    if (size > 120000) {
      return res.status(413).json({ error: "Settings payload too large" });
    }

    const user = await User.findOneAndUpdate(
      { userId },
      {
        $set: { settings },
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

    res.json({ userId, settings: sanitizeUserSettings(user?.settings || {}) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Account linking ────────────────────────────────────────────────────────────

router.post("/api/account/link-code", async (req, res) => {
  try {
    const userId = resolveUserId(req);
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

// Move data created under an old anonymous browser/device ID onto the verified
// account making this request. One-time per legacy ID; refuses if the verified
// account already holds data (use link-code merge for that case).
router.post("/api/account/claim-legacy", requireAuth, async (req, res) => {
  try {
    const userId = req.principal.userId;
    const legacyId = String(req.body?.legacyId || "").trim();
    if (!legacyId || legacyId.length > 128 || legacyId === userId) {
      return res.status(400).json({ error: "Invalid legacyId" });
    }
    if (await LegacyClaim.findOne({ legacyId }).lean()) {
      return res.status(409).json({ error: "Legacy ID already claimed" });
    }
    const [cards, lists, decks] = await Promise.all([
      Card.countDocuments({ userId }),
      ListModel.countDocuments({ userId }),
      Deck.countDocuments({ userId }),
    ]);
    if (cards || lists || decks) {
      return res.status(409).json({ error: "Account already has data" });
    }

    // Reserve the claim first (unique index) so concurrent requests can't both run.
    try {
      await LegacyClaim.create({ legacyId, userId });
    } catch (err) {
      if (err?.code === 11000) return res.status(409).json({ error: "Legacy ID already claimed" });
      throw err;
    }

    // The new account may have an auto-created empty profile row.
    await User.deleteOne({ userId });

    const targets = [
      ["cards", Card], ["lists", ListModel], ["decks", Deck], ["deckShares", DeckShare],
      ["shares", Share], ["users", User], ["snapshots", CollectionSnapshot],
      ["posts", Post], ["notifications", Notification], ["conventions", Convention],
    ];
    const moved = {};
    for (const [label, Model] of targets) {
      const result = await Model.updateMany({ userId: legacyId }, { $set: { userId } });
      moved[label] = result.modifiedCount || 0;
    }
    await LegacyClaim.updateOne({ legacyId }, { $set: { moved } });
    res.json({ ok: true, userId, moved });
  } catch (err) {
    console.error("[claim-legacy]", err.message);
    res.status(500).json({ error: "Could not claim legacy data" });
  }
});

router.post("/api/account/adopt", async (req, res) => {
  try {
    const code = String(req.body.code || "").trim().toUpperCase();
    const fromUserId = resolveUserId(req);
    const keepListKeys = Array.isArray(req.body.keepListKeys) ? req.body.keepListKeys.map((v) => String(v || "").trim()) : null;
    if (!code) return res.status(400).json({ error: "Missing code" });
    const entry = await LinkCode.findOne({ code, used: false });
    if (!entry) return res.status(404).json({ error: "Code not found or already used" });
    if (entry.expiresAt < new Date()) {
      await LinkCode.deleteOne({ _id: entry._id });
      return res.status(410).json({ error: "Code has expired" });
    }

    let settings = {};
    if (fromUserId && fromUserId !== entry.userId) {
      const [fromUser, targetUser, sourceLists, targetLists] = await Promise.all([
        User.findOne({ userId: fromUserId }).lean(),
        User.findOne({ userId: entry.userId }).lean(),
        ListModel.find({ userId: fromUserId }).lean(),
        ListModel.find({ userId: entry.userId }).lean(),
      ]);

      const [sourceCountsAgg, targetCountsAgg] = await Promise.all([
        Card.aggregate([
          { $match: { userId: fromUserId } },
          { $group: { _id: "$listId", count: { $sum: 1 } } },
        ]),
        Card.aggregate([
          { $match: { userId: entry.userId } },
          { $group: { _id: "$listId", count: { $sum: 1 } } },
        ]),
      ]);

      const sourceCounts = Object.fromEntries(sourceCountsAgg.map((row) => [String(row._id || ""), Number(row.count || 0)]));
      const targetCounts = Object.fromEntries(targetCountsAgg.map((row) => [String(row._id || ""), Number(row.count || 0)]));

      const candidates = buildListSelectionCandidates({ sourceLists, targetLists, sourceCounts, targetCounts });
      const defaultKeys = candidates.filter((c) => c.preselected).map((c) => c.key);
      const selectedKeys = keepListKeys && keepListKeys.length ? keepListKeys : defaultKeys;
      const listLimit = getPlanListLimit(targetUser?.plan || "free");
      const selectedCount = dedupeSelectedListCount(candidates, selectedKeys);

      if ((!keepListKeys || !keepListKeys.length) && selectedCount > listLimit) {
        return res.status(409).json({
          error: "List selection required",
          requiresListSelection: true,
          userId: entry.userId,
          limit: listLimit,
          selectedCount,
          candidates,
        });
      }

      if (selectedCount > listLimit) {
        return res.status(400).json({
          error: `You selected ${selectedCount} lists, but your plan allows ${listLimit}.`,
          requiresListSelection: true,
          userId: entry.userId,
          limit: listLimit,
          selectedCount,
          candidates,
        });
      }

      const fromSettings = sanitizeUserSettings(fromUser?.settings || {});
      const targetSettings = sanitizeUserSettings(targetUser?.settings || {});
      const hasTargetSettings = Object.keys(targetSettings).length > 0;

      if (!hasTargetSettings && Object.keys(fromSettings).length > 0) {
        await User.updateOne({ userId: entry.userId }, { $set: { settings: fromSettings } }, { upsert: true });
        settings = fromSettings;
      } else {
        settings = targetSettings;
      }

      const selected = new Set(selectedKeys);
      const selectedTargets = targetLists.filter((list) => selected.has(`target:${String(list.listId || "")}`));
      const selectedSources = sourceLists.filter((list) => selected.has(`source:${String(list.listId || "")}`));

      const usedListIds = new Set(selectedTargets.map((list) => String(list.listId || "")).filter(Boolean));
      const destinationByName = new Map();
      const destinationLists = [];
      const sourceListToDestination = new Map();

      for (const list of selectedTargets) {
        const norm = normalizeListName(list.name);
        if (!norm) continue;
        const record = {
          userId: entry.userId,
          listId: String(list.listId || ""),
          name: String(list.name || ""),
          isPrivate: !!list.isPrivate,
          isWishlist: !!list.isWishlist,
          logoUrl: String(list.logoUrl || ""),
        };
        destinationByName.set(norm, record);
        destinationLists.push(record);
      }

      for (const list of selectedSources) {
        const norm = normalizeListName(list.name);
        if (!norm) continue;
        const existing = destinationByName.get(norm);
        if (existing) {
          sourceListToDestination.set(String(list.listId || ""), { listId: existing.listId, name: existing.name });
          continue;
        }

        let nextId = String(list.listId || "").trim();
        if (!nextId || usedListIds.has(nextId)) {
          nextId = randomUUID();
        }
        usedListIds.add(nextId);

        const record = {
          userId: entry.userId,
          listId: nextId,
          name: String(list.name || ""),
          isPrivate: !!list.isPrivate,
          isWishlist: !!list.isWishlist,
          logoUrl: String(list.logoUrl || ""),
        };
        destinationByName.set(norm, record);
        destinationLists.push(record);
        sourceListToDestination.set(String(list.listId || ""), { listId: nextId, name: record.name });
      }

      const keepIds = destinationLists.map((list) => list.listId);
      const listOps = destinationLists.map((list) => ({
        updateOne: {
          filter: { userId: entry.userId, listId: list.listId },
          update: { $set: list },
          upsert: true,
        },
      }));
      if (listOps.length) await ListModel.bulkWrite(listOps, { ordered: false });
      await ListModel.deleteMany({ userId: entry.userId, listId: { $nin: keepIds } });

      // Migrate cards from selected source lists into destination lists.
      const sourceCards = await Card.find({
        userId: fromUserId,
        listId: { $in: Array.from(sourceListToDestination.keys()) },
      }).lean();

      const targetCards = await Card.find({ userId: entry.userId, listId: { $in: keepIds } }).lean();
      const targetCardMap = new Map();
      for (const card of targetCards) {
        targetCardMap.set(`${String(card.listId || "")}|${String(card.cardId || "")}|${deriveStackKey(card)}`, card);
      }

      const updates = [];
      const inserts = [];
      for (const sourceCard of sourceCards) {
        const mapTarget = sourceListToDestination.get(String(sourceCard.listId || ""));
        if (!mapTarget) continue;
        const key = `${mapTarget.listId}|${String(sourceCard.cardId || "")}|${deriveStackKey(sourceCard)}`;
        const existing = targetCardMap.get(key);
        const qtyToAdd = Math.max(1, Number(sourceCard.quantity) || 1);
        if (existing) {
          updates.push({
            updateOne: {
              filter: { _id: existing._id },
              update: { $set: { quantity: Math.max(1, Number(existing.quantity) || 1) + qtyToAdd } },
            },
          });
          continue;
        }

        const payload = { ...sourceCard };
        delete payload._id;
        payload.userId = entry.userId;
        payload.listId = mapTarget.listId;
        payload.list = mapTarget.name;
        payload.stackKey = deriveStackKey(payload);
        inserts.push({ insertOne: { document: payload } });
        targetCardMap.set(key, payload);
      }

      if (updates.length) await Card.bulkWrite(updates, { ordered: false });
      if (inserts.length) await Card.bulkWrite(inserts, { ordered: false });

      await cleanupLocalAccountData(fromUserId);
    } else {
      const targetUser = await User.findOne({ userId: entry.userId }).lean();
      settings = sanitizeUserSettings(targetUser?.settings || {});
    }

    await LinkCode.updateOne({ _id: entry._id }, { used: true });

    res.json({ userId: entry.userId, settings });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Lists ──────────────────────────────────────────────────────────────────────

router.put("/api/lists", async (req, res) => {
  try {
    const userId = resolveUserId(req);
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
    const userId = resolveUserId(req);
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
    const userId = resolveUserId(req) || "unknown";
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
  if (!(await isAdminRequest(req))) return res.status(403).json({ error: "Forbidden" });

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
