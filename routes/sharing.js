// ─── Routes: Share codes + profile picture upload ─────────────────────────────

const path   = require("path");
const { randomUUID } = require("crypto");
const { Router } = require("express");
const { randomUUID: uuidv4 } = require("crypto");
const { Card, Share, ListModel } = require("../lib/db");
const { uploadToR2, deleteFromR2, profilePictureUpload } = require("../lib/r2");

const { resolveUserId } = require("../lib/auth");

const router = Router();

router.post("/api/share", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    const list      = String(req.body.list || "wishlist");
    const listId    = String(req.body.listId || "");
    const shareType = req.body.type === "live" ? "live"
                    : req.body.type === "profile" ? "profile"
                    : "snapshot";
    const code = uuidv4().replace(/-/g, "").slice(0, 6).toUpperCase();

    if (shareType === "profile") {
      const privateLists = Array.isArray(req.body.privateLists) ? req.body.privateLists : [];
      const nickname     = String(req.body.nickname || "");
      const existingProfileShare = await Share.findOne({ userId, type: "profile" }).sort({ createdAt: -1 });
      const profilePicture = existingProfileShare?.profilePicture || "";

      const normalizeToken = (v) => String(v || "").trim().toLowerCase();
      const privateSet     = new Set(privateLists.map(normalizeToken).filter(Boolean));
      const allUserCards   = await Card.find({ userId }).sort({ list: 1, createdAt: -1 }).lean();
      const profileCards   = allUserCards.filter((card) => {
        if (!privateSet.size) return true;
        return !privateSet.has(normalizeToken(card.listId)) && !privateSet.has(normalizeToken(card.list));
      });

      const share = await Share.create({ code, list: "", listId: "", userId, type: "profile", cards: profileCards, privateLists, nickname, profilePicture });
      return res.status(201).json({ code: share.code, type: share.type });
    }

    if (shareType === "live") {
      const share = await Share.create({ code, list, listId, userId, type: "live", cards: [] });
      return res.status(201).json({ code: share.code, type: share.type, list: share.list, listId: share.listId });
    }

    const filter = { userId, list };
    if (listId) filter.listId = listId;
    const cards = await Card.find(filter).lean();
    if (!cards.length) return res.status(400).json({ error: `${list} is empty` });
    const share = await Share.create({ code, list, listId, userId, type: "snapshot", cards });
    res.status(201).json({ code: share.code, type: share.type, count: cards.length, list: share.list, listId: share.listId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/profile-picture", profilePictureUpload.single("profilePicture"), async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(400).json({ error: "User ID required" });
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    const oldShares = await Share.find({ userId, type: "profile" });
    for (const share of oldShares) {
      if (share.profilePicture) await deleteFromR2(share.profilePicture);
    }

    const ext       = path.extname(req.file.originalname) || ".jpg";
    const key       = `profile-${userId}-${randomUUID()}${ext}`;
    const publicUrl = await uploadToR2(req.file.buffer, key, req.file.mimetype);

    await Share.updateMany({ userId, type: "profile" }, { $set: { profilePicture: publicUrl } });
    res.json({ profilePicture: publicUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/share/:code", async (req, res) => {
  try {
    const share = await Share.findOne({ code: req.params.code.toUpperCase() });
    if (!share) return res.status(404).json({ error: "Share code not found" });
    res.json(share);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/share/:code/lists", async (req, res) => {
  try {
    const share = await Share.findOne({ code: req.params.code.toUpperCase() });
    if (!share || share.type !== "profile") return res.status(404).json({ error: "Profile share not found" });

    const normalizeToken = (v) => String(v || "").trim().toLowerCase();
    const privateSet = new Set(
      (Array.isArray(share.privateLists) ? share.privateLists : [])
        .map(normalizeToken).filter(Boolean)
    );
    const rows = await ListModel.find({ userId: share.userId }).lean();
    const filtered = rows
      .filter((l) => !l.isPrivate)
      .filter((l) => {
        const idTok   = normalizeToken(l.listId);
        const nameTok = normalizeToken(l.name);
        return !privateSet.has(idTok) && !privateSet.has(nameTok);
      })
      .map((l) => ({
        listId:     String(l.listId || ""),
        name:       String(l.name   || ""),
        isWishlist: !!l.isWishlist,
        logoUrl:    String(l.logoUrl || ""),
      }));
    res.json(filtered);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/share/:code/cards", async (req, res) => {
  try {
    const share = await Share.findOne({ code: req.params.code.toUpperCase() });
    if (!share || (share.type !== "live" && share.type !== "profile")) {
      return res.status(404).json({ error: "Shared cards not found" });
    }

    const normalizeToken = (v) => String(v || "").trim().toLowerCase();

    if (share.type === "live") {
      const filter = { userId: share.userId, list: share.list };
      if (share.listId) filter.listId = share.listId;
      const cards = await Card.find(filter).sort({ list: 1, createdAt: -1 }).lean();
      return res.json(cards);
    }

    // Profile share
    let cards = share.userId
      ? await Card.find({ userId: share.userId }).sort({ list: 1, createdAt: -1 }).lean()
      : [];
    if (!cards.length && Array.isArray(share.cards) && share.cards.length) {
      cards = [...share.cards];
    }

    const privateSet = new Set(
      (Array.isArray(share.privateLists) ? share.privateLists : []).map(normalizeToken).filter(Boolean)
    );
    const filteredCards = cards.filter((card) => {
      if (!privateSet.size) return true;
      return !privateSet.has(normalizeToken(card.listId)) && !privateSet.has(normalizeToken(card.list));
    });

    if (!Array.isArray(share.cards) || share.cards.length !== filteredCards.length) {
      await Share.updateOne({ _id: share._id }, { $set: { cards: filteredCards } });
    }

    res.json(filteredCards);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/share/:code/cards", async (req, res) => {
  try {
    const share = await Share.findOne({ code: req.params.code.toUpperCase() });
    if (!share || share.type !== "live") return res.status(404).json({ error: "Live share not found" });

    const { name, game, set, setCode, rarity, imageUrl, typeLine, notes, language, priority, apiId, number, description } = req.body;
    if (!String(name || "").trim()) return res.status(400).json({ error: "Card name is required" });

    const card = await Card.create({
      name:     String(name).trim(),
      game:     String(game || "MTG"),
      set:      String(set || ""),
      setCode:  String(setCode || ""),
      rarity:   String(rarity || ""),
      imageUrl: String(imageUrl || ""),
      typeLine: String(typeLine || ""),
      notes:    String(notes || ""),
      language: String(language || "EN"),
      priority: ["high","medium","low"].includes(priority) ? priority : "medium",
      apiId:    String(apiId || ""),
      number:   String(number || ""),
      description: String(description || ""),
      list:     share.list,
      listId:   share.listId || share.list,
      userId:   share.userId,
      quantity: 1,
      condition:"NM",
    });
    res.status(201).json(card);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/api/share/:code/cards/:cardId", async (req, res) => {
  try {
    const share = await Share.findOne({ code: req.params.code.toUpperCase() });
    if (!share || share.type !== "live") return res.status(404).json({ error: "Live share not found" });
    const card = await Card.findOneAndDelete({ _id: req.params.cardId, userId: share.userId });
    if (!card) return res.status(404).json({ error: "Card not found" });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
