const { Router } = require("express");
const { Deck } = require("../lib/db");

const router = Router();

function resolveUserId(req) {
  return String(req.clientId || req.query.userId || req.body?.userId || "").trim();
}

function sanitizeDeckCard(input = {}) {
  return {
    apiId: String(input.apiId || "").trim(),
    cardId: String(input.cardId || "").trim(),
    name: String(input.name || "").trim(),
    set: String(input.set || "").trim(),
    setCode: String(input.setCode || "").trim(),
    number: String(input.number || "").trim(),
    rarity: String(input.rarity || "").trim(),
    typeLine: String(input.typeLine || "").trim(),
    imageUrl: String(input.imageUrl || "").trim(),
    quantity: Math.max(1, Math.floor(Number(input.quantity) || 1)),
  };
}

router.get("/api/decks", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const decks = await Deck.find({ userId }).sort({ updatedAt: -1 }).lean();
  res.json(decks);
});

router.post("/api/decks", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const name = String(req.body?.name || "").trim();
  if (!name) return res.status(400).json({ error: "Deck name is required" });

  const deck = await Deck.create({
    userId,
    name,
    game: String(req.body?.game || "One Piece").trim() || "One Piece",
    format: String(req.body?.format || "").trim(),
    description: String(req.body?.description || "").trim(),
    cards: [],
  });

  res.status(201).json(deck);
});

router.get("/api/decks/:id", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const deck = await Deck.findOne({ _id: req.params.id, userId }).lean();
  if (!deck) return res.status(404).json({ error: "Deck not found" });

  res.json(deck);
});

router.patch("/api/decks/:id", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const patch = {};
  if (req.body?.name != null) patch.name = String(req.body.name || "").trim();
  if (req.body?.game != null) patch.game = String(req.body.game || "").trim();
  if (req.body?.format != null) patch.format = String(req.body.format || "").trim();
  if (req.body?.description != null) patch.description = String(req.body.description || "").trim();

  if (patch.name != null && !patch.name) {
    return res.status(400).json({ error: "Deck name is required" });
  }

  const deck = await Deck.findOneAndUpdate(
    { _id: req.params.id, userId },
    { $set: patch },
    { new: true }
  );

  if (!deck) return res.status(404).json({ error: "Deck not found" });
  res.json(deck);
});

router.delete("/api/decks/:id", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const deleted = await Deck.findOneAndDelete({ _id: req.params.id, userId });
  if (!deleted) return res.status(404).json({ error: "Deck not found" });

  res.json({ ok: true });
});

router.post("/api/decks/:id/cards", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const deck = await Deck.findOne({ _id: req.params.id, userId });
  if (!deck) return res.status(404).json({ error: "Deck not found" });

  const nextCard = sanitizeDeckCard(req.body || {});
  if (!nextCard.name && !nextCard.apiId && !nextCard.cardId) {
    return res.status(400).json({ error: "Card payload is missing required identity" });
  }

  const existing = deck.cards.find((entry) => {
    const sameApiId = nextCard.apiId && String(entry.apiId || "") === nextCard.apiId;
    const sameCardId = nextCard.cardId && String(entry.cardId || "") === nextCard.cardId;
    return sameApiId || sameCardId;
  });

  if (existing) {
    existing.quantity = Math.max(1, Number(existing.quantity || 1) + nextCard.quantity);
  } else {
    deck.cards.push(nextCard);
  }

  await deck.save();
  res.json(deck);
});

router.patch("/api/decks/:id/cards/:cardEntryId", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const deck = await Deck.findOne({ _id: req.params.id, userId });
  if (!deck) return res.status(404).json({ error: "Deck not found" });

  const cardEntry = deck.cards.id(req.params.cardEntryId);
  if (!cardEntry) return res.status(404).json({ error: "Card entry not found" });

  if (req.body?.quantity != null) {
    cardEntry.quantity = Math.max(1, Math.floor(Number(req.body.quantity) || 1));
  }

  await deck.save();
  res.json(deck);
});

router.delete("/api/decks/:id/cards/:cardEntryId", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const deck = await Deck.findOne({ _id: req.params.id, userId });
  if (!deck) return res.status(404).json({ error: "Deck not found" });

  const cardEntry = deck.cards.id(req.params.cardEntryId);
  if (!cardEntry) return res.status(404).json({ error: "Card entry not found" });

  cardEntry.deleteOne();
  await deck.save();
  res.json(deck);
});

module.exports = router;
