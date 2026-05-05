const { Router } = require("express");
const { Deck, DeckShare } = require("../lib/db");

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
    description: String(input.description || "").trim(),
    imageUrl: String(input.imageUrl || "").trim(),
    color: String(input.color || "").trim(),
    cost: input.cost != null && Number.isFinite(Number(input.cost)) ? Number(input.cost) : null,
    power: input.power != null && Number.isFinite(Number(input.power)) ? Number(input.power) : null,
    domains: Array.isArray(input.domains) ? input.domains.map((d) => String(d || "").trim()).filter(Boolean) : [],
    section: String(input.section || "").trim().toLowerCase(),
    quantity: Math.max(1, Math.floor(Number(input.quantity) || 1)),
  };
}

function normalizeDeckSection(value = "") {
  return String(value || "").trim().toLowerCase();
}

function deckCardIdentity(card = {}) {
  const apiId = String(card.apiId || "").trim().toLowerCase();
  if (apiId) return `api:${apiId}`;

  const cardId = String(card.cardId || "").trim().toLowerCase();
  if (cardId) return `card:${cardId}`;

  const name = String(card.name || "").trim().toLowerCase();
  const setCode = String(card.setCode || "").trim().toLowerCase();
  const number = String(card.number || "").trim().toLowerCase();
  const typeLine = String(card.typeLine || "").trim().toLowerCase();
  return `fallback:${name}|${setCode}|${number}|${typeLine}`;
}

function normalizeGame(value = "") {
  const raw = String(value || "").trim().toLowerCase();
  if (raw === "pokemon") return "Pokémon";
  if (raw === "pokémon") return "Pokémon";
  if (raw === "one piece") return "One Piece";
  if (raw === "mtg") return "MTG";
  if (raw === "lorcana") return "Lorcana";
  if (raw === "riftbound") return "Riftbound";
  return String(value || "").trim() || "One Piece";
}

function getDeckRules(game = "", format = "") {
  const normalizedGame = normalizeGame(game);
  const normalizedFormat = String(format || "").trim() || "Standard";

  // One Piece Standard: exactly 50 main + 1 leader + 10 DON, 4-copy limit
  if (normalizedGame === "One Piece") {
    if (normalizedFormat === "Standard" || normalizedFormat === "") {
      return {
        game: normalizedGame,
        format: "Standard",
        mainDeckMin: 50,
        mainDeckMax: 50,
        perCardMax: 4,
        allowLeader: true,
        leaderMin: 1,
        leaderMax: 1,
        allowDon: true,
        donMin: 10,
        donMax: 10,
        perTypeCopyOverrides: [
          { match: "leader", maxCopies: 1 },
          { match: "don", maxCopies: 10 },
        ],
        description: "One Piece Standard: 50 main + 1 leader + 10 DON cards (exactly), 4-copy limit per card",
      };
    }
    return {
      game: normalizedGame,
      format: normalizedFormat,
      mainDeckMin: 50,
      mainDeckMax: 50,
      perCardMax: 4,
      allowLeader: true,
      leaderMin: 1,
      leaderMax: 1,
      allowDon: true,
      donMin: 10,
      donMax: 10,
      perTypeCopyOverrides: [
        { match: "leader", maxCopies: 1 },
        { match: "don", maxCopies: 10 },
      ],
    };
  }

  // Pokémon Standard/Expanded/Unlimited: exactly 60 main, 4-copy limit (basic energy exempt)
  if (normalizedGame === "Pokémon") {
    if (["Standard", "Expanded", "Unlimited", ""].includes(normalizedFormat)) {
      return {
        game: normalizedGame,
        format: normalizedFormat || "Standard",
        mainDeckMin: 60,
        mainDeckMax: 60,
        perCardMax: 4,
        allowLeader: false,
        leaderMin: 0,
        leaderMax: 0,
        allowDon: false,
        donMin: 0,
        donMax: 0,
        perTypeCopyOverrides: [],
        description: `Pokémon ${normalizedFormat || "Standard"}: 60-card deck (exactly), 4-copy limit per card name (basic Energy exempt)`,
        basicEnergyUnlimited: true,
      };
    }
    return {
      game: normalizedGame,
      format: normalizedFormat,
      mainDeckMin: 60,
      mainDeckMax: 60,
      perCardMax: 4,
      allowLeader: false,
      leaderMin: 0,
      leaderMax: 0,
      allowDon: false,
      donMin: 0,
      donMax: 0,
      perTypeCopyOverrides: [],
      basicEnergyUnlimited: true,
    };
  }

  // MTG common formats based on official format pages.
  if (normalizedGame === "MTG") {
    if (normalizedFormat === "Commander" || normalizedFormat === "") {
      return {
        game: normalizedGame,
        format: "Commander",
        mainDeckMin: 99,
        mainDeckMax: 99,
        perCardMax: 1,
        allowLeader: true,
        leaderMin: 1,
        leaderMax: 1,
        allowDon: false,
        donMin: 0,
        donMax: 0,
        perTypeCopyOverrides: [
          { match: "leader", maxCopies: 1 },
          { match: "basic land", maxCopies: Infinity },
        ],
        isSingleton: true,
        requiresColorIdentity: true,
        description: "MTG Commander: 99 main + 1 commander = 100 total, singleton (except basics), color identity constraint",
      };
    }

    if (["Standard", "Pioneer", "Modern", "Pauper", "Legacy", "Vintage"].includes(normalizedFormat)) {
      return {
        game: normalizedGame,
        format: normalizedFormat,
        mainDeckMin: 60,
        mainDeckMax: 250,
        perCardMax: 4,
        allowLeader: false,
        leaderMin: 0,
        leaderMax: 0,
        allowDon: false,
        donMin: 0,
        donMax: 0,
        perTypeCopyOverrides: [],
        description: `MTG ${normalizedFormat}: 60+ main deck cards, 4-copy limit per card (except basic lands)`,
      };
    }
    return {
      game: normalizedGame,
      format: normalizedFormat,
      mainDeckMin: 60,
      mainDeckMax: 250,
      perCardMax: 4,
      allowLeader: false,
      leaderMin: 0,
      leaderMax: 0,
      allowDon: false,
      donMin: 0,
      donMax: 0,
      perTypeCopyOverrides: [],
    };
  }

  // Lorcana constructed formats: 60+ main, 4-copy limit.
  if (normalizedGame === "Lorcana") {
    if (["Core Constructed", "Infinity Constructed", "Standard", ""].includes(normalizedFormat)) {
      return {
        game: normalizedGame,
        format: normalizedFormat || "Core Constructed",
        mainDeckMin: 60,
        mainDeckMax: 250,
        perCardMax: 4,
        allowLeader: false,
        leaderMin: 0,
        leaderMax: 0,
        allowDon: false,
        donMin: 0,
        donMax: 0,
        perTypeCopyOverrides: [],
        description: `Lorcana ${normalizedFormat || "Core Constructed"}: 60+ card deck, 4-copy limit per card name`,
      };
    }
    return {
      game: normalizedGame,
      format: normalizedFormat,
      mainDeckMin: 60,
      mainDeckMax: 60,
      perCardMax: 4,
      allowLeader: false,
      leaderMin: 0,
      leaderMax: 0,
      allowDon: false,
      donMin: 0,
      donMax: 0,
      perTypeCopyOverrides: [],
    };
  }

  // Riftbound Standard: 40 main (including Chosen Champion), 12 rune deck, 3 battlefields, 3-copy limit for non-runes, sideboard 8 or 0
  if (normalizedGame === "Riftbound") {
    if (normalizedFormat === "Standard" || normalizedFormat === "") {
      return {
        game: normalizedGame,
        format: "Standard",
        mainDeckMin: 40,
        mainDeckMax: 40,
        perCardMax: 3,
        allowLeader: true,
        leaderMin: 1,
        leaderMax: 1,
        allowDon: false,
        donMin: 0,
        donMax: 0,
        allowRunes: true,
        runeMin: 12,
        runeMax: 12,
        allowBattlefields: true,
        battlefieldMin: 3,
        battlefieldMax: 3,
        allowSideboard: true,
        sideboardMin: 0,
        sideboardMax: 8,
        sideboardAllowedTotals: [0, 8],
        perTypeCopyOverrides: [
          { match: "leader", maxCopies: 1 },
          { match: "rune", maxCopies: 12 },
        ],
        leaderLabel: "Legend",
        description: "Riftbound Standard: 1 Legend + 40 main deck cards (39 + 1 Chosen Champion), 12 runes total, 3 battlefields, optional 8-card sideboard, 3-copy limit per non-rune card",
      };
    }
    return {
      game: normalizedGame,
      format: normalizedFormat,
      mainDeckMin: 40,
      mainDeckMax: 40,
      perCardMax: 3,
      allowLeader: true,
      leaderMin: 1,
      leaderMax: 1,
      allowDon: false,
      donMin: 0,
      donMax: 0,
      allowRunes: true,
      runeMin: 12,
      runeMax: 12,
      allowBattlefields: true,
      battlefieldMin: 3,
      battlefieldMax: 3,
      allowSideboard: true,
      sideboardMin: 0,
      sideboardMax: 8,
      sideboardAllowedTotals: [0, 8],
      perTypeCopyOverrides: [
        { match: "leader", maxCopies: 1 },
        { match: "rune", maxCopies: 12 },
      ],
      leaderLabel: "Legend",
      description: "Riftbound Standard: 1 Legend + 40 main deck cards (39 + 1 Chosen Champion), 12 runes total, 3 battlefields, optional 8-card sideboard, 3-copy limit per non-rune card",
    };
  }

  // Default fallback
  return {
    game: normalizedGame,
    format: normalizedFormat,
    mainDeckMin: 40,
    mainDeckMax: 250,
    perCardMax: 4,
    allowLeader: false,
    leaderMin: 0,
    leaderMax: 0,
    allowDon: false,
    donMin: 0,
    donMax: 0,
    perTypeCopyOverrides: [],
  };
}

function classifyDeckCard(card = {}, game = "", format = "") {
  const normalizedGame = normalizeGame(game);
  const normalizedFormat = String(format || "").trim() || "Standard";
  const typeText = String(card.typeLine || "").toLowerCase();
  const rarityText = String(card.rarity || "").toLowerCase();
  const section = normalizeDeckSection(card.section);

  if (normalizedGame === "Riftbound") {
    if (section === "sideboard") return "sideboard";
    if (typeText.includes("legend")) return "leader";
    if (section === "rune" || typeText.includes("rune")) return "rune";
    if (section === "battlefield" || typeText.includes("battlefield")) return "battlefield";
    return "main";
  }

  if (normalizedGame === "MTG" && normalizedFormat === "Commander") {
    if (typeText.includes("commander")) return "leader";
  }

  if (typeText.includes("leader")) return "leader";
  if (typeText.includes("don") || rarityText.includes("don")) return "don";
  return "main";
}

function getPerCardLimit(rules = {}, card = {}) {
  const classification = classifyDeckCard(card, rules.game, rules.format);
  if (Array.isArray(rules.perTypeCopyOverrides)) {
    for (const override of rules.perTypeCopyOverrides) {
      if (!override?.match) continue;
      if (classification === "don" && String(override.match).toLowerCase() === "don") return Number(override.maxCopies || rules.perCardMax || 4);
      if (classification === "leader" && String(override.match).toLowerCase() === "leader") return Number(override.maxCopies || rules.perCardMax || 4);
      if (classification === "rune" && String(override.match).toLowerCase() === "rune") return Number(override.maxCopies || rules.perCardMax || 4);
    }
  }
  return Number(rules.perCardMax || 4);
}

function validateDeck(deck = {}) {
  const cards = Array.isArray(deck.cards) ? deck.cards : [];
  const rules = getDeckRules(deck.game, deck.format);

  let mainDeckCount = 0;
  let leaderCount = 0;
  let donCount = 0;
  let runeCount = 0;
  let battlefieldCount = 0;
  let sideboardCount = 0;
  const copyViolations = [];
  const cardIds = {}; // Track card identity for singleton check

  for (const card of cards) {
    const qty = Math.max(1, Math.floor(Number(card?.quantity) || 1));
    const classification = classifyDeckCard(card, deck.game, deck.format);
    if (classification === "leader") leaderCount += qty;
    else if (classification === "don") donCount += qty;
    else if (classification === "rune") runeCount += qty;
    else if (classification === "battlefield") battlefieldCount += qty;
    else if (classification === "sideboard") sideboardCount += qty;
    else mainDeckCount += qty;

    // Track card identity for singleton enforcement
    const identity = deckCardIdentity(card);
    if (!cardIds[identity]) cardIds[identity] = 0;
    cardIds[identity] += qty;

    const maxCopies = getPerCardLimit(rules, card);
    if (qty > maxCopies && maxCopies !== Infinity) {
      copyViolations.push({
        cardEntryId: String(card?._id || ""),
        name: String(card?.name || card?.apiId || "Unnamed card"),
        quantity: qty,
        maxAllowed: maxCopies,
      });
    }
  }

  const issues = [];

  // Validate main deck size
  if (mainDeckCount < rules.mainDeckMin) {
    issues.push(`Main deck has ${mainDeckCount} cards; minimum is ${rules.mainDeckMin}.`);
  }
  if (mainDeckCount > rules.mainDeckMax) {
    issues.push(`Main deck has ${mainDeckCount} cards; maximum is ${rules.mainDeckMax}.`);
  }

  // Validate leader
  if (rules.allowLeader && leaderCount < rules.leaderMin) {
    issues.push(`${String(rules.leaderLabel || "Commander/Leader")} count is ${leaderCount}; required is ${rules.leaderMin}.`);
  }
  if (rules.allowLeader && leaderCount > rules.leaderMax) {
    issues.push(`${String(rules.leaderLabel || "Commander/Leader")} count is ${leaderCount}; maximum is ${rules.leaderMax}.`);
  }

  // Validate DON
  if (rules.allowDon && donCount < rules.donMin) {
    issues.push(`DON deck has ${donCount} cards; required is ${rules.donMin}.`);
  }
  if (rules.allowDon && donCount > rules.donMax) {
    issues.push(`DON deck has ${donCount} cards; maximum is ${rules.donMax}.`);
  }

  // Validate runes
  if (rules.allowRunes && runeCount < Number(rules.runeMin || 0)) {
    issues.push(`Rune deck has ${runeCount} cards; minimum is ${rules.runeMin}.`);
  }
  if (rules.allowRunes && runeCount > Number(rules.runeMax || 0)) {
    issues.push(`Rune deck has ${runeCount} cards; maximum is ${rules.runeMax}.`);
  }

  // Validate battlefields
  if (rules.allowBattlefields && battlefieldCount < Number(rules.battlefieldMin || 0)) {
    issues.push(`Battlefield deck has ${battlefieldCount} cards; minimum is ${rules.battlefieldMin}.`);
  }
  if (rules.allowBattlefields && battlefieldCount > Number(rules.battlefieldMax || 0)) {
    issues.push(`Battlefield deck has ${battlefieldCount} cards; maximum is ${rules.battlefieldMax}.`);
  }

  // Validate sideboard
  if (rules.allowSideboard) {
    if (sideboardCount < Number(rules.sideboardMin || 0)) {
      issues.push(`Sideboard has ${sideboardCount} cards; minimum is ${rules.sideboardMin}.`);
    }
    if (sideboardCount > Number(rules.sideboardMax || 0)) {
      issues.push(`Sideboard has ${sideboardCount} cards; maximum is ${rules.sideboardMax}.`);
    }
    if (Array.isArray(rules.sideboardAllowedTotals) && rules.sideboardAllowedTotals.length > 0 && !rules.sideboardAllowedTotals.includes(sideboardCount)) {
      issues.push(`Sideboard must contain ${rules.sideboardAllowedTotals.join(" or ")} cards; current is ${sideboardCount}.`);
    }
  }

  // Validate copy limits
  if (copyViolations.length) {
    issues.push(`${copyViolations.length} card entries exceed copy limits.`);
  }

  // Validate singleton for MTG Commander
  if (rules.isSingleton) {
    const singletonViolations = Object.entries(cardIds)
      .filter(([identity, count]) => count > 1 && !identity.includes("basic land"))
      .length;
    if (singletonViolations > 0) {
      issues.push(`${singletonViolations} cards exceed singleton limit (except basic lands).`);
    }
  }

  return {
    rules,
    stats: {
      mainDeckCount,
      leaderCount,
      donCount,
      runeCount,
      battlefieldCount,
      sideboardCount,
      uniqueCards: cards.length,
      totalCopies: mainDeckCount + leaderCount + donCount + runeCount + battlefieldCount + sideboardCount,
    },
    copyViolations,
    issues,
    isValid: issues.length === 0,
  };
}

function deckToText(deck = {}) {
  const lines = [];
  lines.push(`# ${String(deck.name || "Untitled Deck")}`);
  lines.push(`# Game: ${String(deck.game || "")}`);
  lines.push(`# Format: ${String(deck.format || "") || "Standard"}`);
  lines.push(`#`);
  for (const card of (Array.isArray(deck.cards) ? deck.cards : [])) {
    const qty = Math.max(1, Math.floor(Number(card.quantity) || 1));
    const id = String(card.apiId || card.cardId || "").trim();
    const suffix = id ? ` [${id}]` : "";
    lines.push(`${qty} ${String(card.name || "Unnamed card")}${suffix}`);
  }
  return lines.join("\n");
}

function parseDeckText(text = "") {
  const lines = String(text || "").split(/\r?\n/);
  const cards = [];
  for (const line of lines) {
    const trimmed = String(line || "").trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const match = trimmed.match(/^(\d+)\s+(.+?)(?:\s+\[([^\]]+)\])?$/);
    if (!match) continue;

    cards.push(sanitizeDeckCard({
      quantity: Number(match[1]),
      name: String(match[2] || "").trim(),
      apiId: String(match[3] || "").trim(),
    }));
  }
  return cards;
}

function decorateDeck(deckDoc = {}) {
  const raw = typeof deckDoc.toObject === "function" ? deckDoc.toObject() : deckDoc;
  const thumbnailPosition = sanitizeThumbnailPosition(raw.thumbnailPosition);
  return {
    ...raw,
    thumbnailPosition,
    validation: validateDeck(raw),
  };
}

function sanitizeThumbnailPosition(value = "") {
  const raw = String(value || "").trim();
  const match = raw.match(/^(-?\d+(?:\.\d+)?)%\s+(-?\d+(?:\.\d+)?)%$/);
  if (!match) return "50% 50%";

  const x = Math.max(0, Math.min(100, Math.round(Number(match[1]) || 50)));
  const y = Math.max(0, Math.min(100, Math.round(Number(match[2]) || 50)));
  return `${x}% ${y}%`;
}

function getDeckPreviewCard(cards = [], game = "", format = "") {
  const list = Array.isArray(cards) ? cards : [];
  const normalizedGame = String(game || "").trim();
  const normalizedFormat = String(format || "Standard").trim() || "Standard";

  const classifyPreviewCard = (card = {}) => {
    const typeText = String(card.typeLine || "").toLowerCase();
    const rarityText = String(card.rarity || "").toLowerCase();
    const sectionText = String(card.section || "").toLowerCase();

    if (normalizedGame === "One Piece") {
      if (typeText.includes("leader")) return "leader";
      if (typeText.includes("don") || rarityText.includes("don")) return "don";
      return "main";
    }

    if (normalizedGame === "Riftbound") {
      if (sectionText === "sideboard") return "sideboard";
      if (typeText.includes("legend")) return "legend";
      if (sectionText === "rune" || typeText.includes("rune")) return "rune";
      return "main";
    }

    if (normalizedGame === "MTG" && normalizedFormat === "Commander") {
      if (typeText.includes("commander") || typeText.includes("leader")) return "commander";
      return "main";
    }

    if (typeText.includes("leader")) return "leader";
    if (typeText.includes("legend")) return "legend";
    if (typeText.includes("commander")) return "commander";
    return "main";
  };

  const preferredTypeOrder = (() => {
    if (normalizedGame === "One Piece") return ["leader"];
    if (normalizedGame === "Riftbound") return ["legend"];
    if (normalizedGame === "MTG" && normalizedFormat === "Commander") return ["commander"];
    return ["leader", "legend", "commander"];
  })();

  const typedCards = list.map((card) => ({ card, type: classifyPreviewCard(card) }));
  for (const preferredType of preferredTypeOrder) {
    const match = typedCards.find((entry) => entry.type === preferredType)?.card;
    if (match) return match;
  }

  const genericLeader = typedCards.find((entry) => ["leader", "legend", "commander"].includes(entry.type))?.card;
  return genericLeader || list.find((card) => String(card?.imageUrl || "").trim()) || list[0] || null;
}

function generateDeckShareCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  for (let i = 0; i < 8; i += 1) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return out;
}

async function createDeckShare(deck = {}) {
  for (let attempts = 0; attempts < 10; attempts += 1) {
    const code = generateDeckShareCode();
    try {
      return await DeckShare.create({
        code,
        userId: String(deck.userId || ""),
        deckId: String(deck._id || ""),
        name: String(deck.name || "Untitled Deck"),
        game: String(deck.game || ""),
        format: String(deck.format || ""),
        description: String(deck.description || ""),
        thumbnailPosition: sanitizeThumbnailPosition(deck.thumbnailPosition),
        cards: Array.isArray(deck.cards) ? deck.cards : [],
      });
    } catch (err) {
      if (String(err?.code) !== "11000") throw err;
    }
  }
  throw new Error("Could not generate a unique share code");
}

function parsePositiveInt(value, fallback, { min = 1, max = 100 } = {}) {
  const parsed = Math.floor(Number(value));
  if (!Number.isFinite(parsed)) return fallback;
  return Math.max(min, Math.min(max, parsed));
}

function buildDeckMetaMatch(req) {
  const match = {};
  const game = String(req.query?.game || "").trim();
  const format = String(req.query?.format || "").trim();
  const sinceDays = Number(req.query?.sinceDays);

  if (game) match.game = normalizeGame(game);
  if (format) match.format = format;
  if (Number.isFinite(sinceDays) && sinceDays > 0) {
    const floorMs = Date.now() - (Math.floor(sinceDays) * 24 * 60 * 60 * 1000);
    match.updatedAt = { $gte: new Date(floorMs) };
  }

  return match;
}

async function buildGlobalDeckMeta(match = {}, options = {}) {
  const topCardLimit = parsePositiveInt(options.topCardLimit, 20, { min: 1, max: 100 });
  const topTypeLimit = parsePositiveInt(options.topTypeLimit, 20, { min: 1, max: 100 });

  const [summaryRows, gameRows, formatRows, topCards, topTypeLines] = await Promise.all([
    Deck.aggregate([
      { $match: match },
      {
        $project: {
          userId: 1,
          cardCount: {
            $sum: {
              $map: {
                input: { $ifNull: ["$cards", []] },
                as: "card",
                in: { $max: [1, { $ifNull: ["$$card.quantity", 1] }] },
              },
            },
          },
          uniqueEntries: { $size: { $ifNull: ["$cards", []] } },
        },
      },
      {
        $group: {
          _id: null,
          deckCount: { $sum: 1 },
          userIds: { $addToSet: "$userId" },
          totalCopies: { $sum: "$cardCount" },
          totalEntries: { $sum: "$uniqueEntries" },
        },
      },
    ]),
    Deck.aggregate([
      { $match: match },
      {
        $project: {
          game: { $ifNull: ["$game", "Unknown"] },
          userId: 1,
          cardCount: {
            $sum: {
              $map: {
                input: { $ifNull: ["$cards", []] },
                as: "card",
                in: { $max: [1, { $ifNull: ["$$card.quantity", 1] }] },
              },
            },
          },
        },
      },
      {
        $group: {
          _id: "$game",
          deckCount: { $sum: 1 },
          userIds: { $addToSet: "$userId" },
          totalCopies: { $sum: "$cardCount" },
        },
      },
      { $sort: { deckCount: -1, _id: 1 } },
    ]),
    Deck.aggregate([
      { $match: match },
      {
        $group: {
          _id: {
            game: { $ifNull: ["$game", "Unknown"] },
            format: { $ifNull: ["$format", ""] },
          },
          deckCount: { $sum: 1 },
        },
      },
      { $sort: { deckCount: -1, "_id.game": 1, "_id.format": 1 } },
      { $limit: 100 },
    ]),
    Deck.aggregate([
      { $match: match },
      { $unwind: { path: "$cards", preserveNullAndEmptyArrays: false } },
      {
        $project: {
          deckId: "$_id",
          game: { $ifNull: ["$game", "Unknown"] },
          format: { $ifNull: ["$format", ""] },
          name: { $ifNull: ["$cards.name", ""] },
          imageUrl: { $ifNull: ["$cards.imageUrl", ""] },
          typeLine: { $ifNull: ["$cards.typeLine", ""] },
          quantity: { $max: [1, { $ifNull: ["$cards.quantity", 1] }] },
          key: {
            $concat: [
              { $toLower: { $ifNull: ["$cards.apiId", ""] } },
              "|",
              { $toLower: { $ifNull: ["$cards.cardId", ""] } },
              "|",
              { $toLower: { $ifNull: ["$cards.name", ""] } },
              "|",
              { $toLower: { $ifNull: ["$cards.setCode", ""] } },
              "|",
              { $toLower: { $ifNull: ["$cards.number", ""] } },
              "|",
              { $toLower: { $ifNull: ["$cards.typeLine", ""] } },
            ],
          },
        },
      },
      {
        $group: {
          _id: {
            key: "$key",
            deckId: "$deckId",
            game: "$game",
            format: "$format",
            name: "$name",
            imageUrl: "$imageUrl",
            typeLine: "$typeLine",
          },
          deckCopies: { $sum: "$quantity" },
        },
      },
      {
        $group: {
          _id: {
            key: "$_id.key",
            game: "$_id.game",
            format: "$_id.format",
            name: "$_id.name",
            imageUrl: "$_id.imageUrl",
            typeLine: "$_id.typeLine",
          },
          deckCount: { $sum: 1 },
          totalCopies: { $sum: "$deckCopies" },
        },
      },
      { $sort: { deckCount: -1, totalCopies: -1 } },
      { $limit: topCardLimit },
    ]),
    Deck.aggregate([
      { $match: match },
      { $unwind: { path: "$cards", preserveNullAndEmptyArrays: false } },
      {
        $project: {
          game: { $ifNull: ["$game", "Unknown"] },
          format: { $ifNull: ["$format", ""] },
          typeLine: {
            $trim: {
              input: {
                $ifNull: ["$cards.typeLine", "Unknown"],
              },
            },
          },
          quantity: { $max: [1, { $ifNull: ["$cards.quantity", 1] }] },
        },
      },
      {
        $group: {
          _id: {
            game: "$game",
            format: "$format",
            typeLine: "$typeLine",
          },
          totalCopies: { $sum: "$quantity" },
          cardEntries: { $sum: 1 },
        },
      },
      { $sort: { totalCopies: -1, cardEntries: -1 } },
      { $limit: topTypeLimit },
    ]),
  ]);

  const summary = summaryRows[0] || {
    deckCount: 0,
    userIds: [],
    totalCopies: 0,
    totalEntries: 0,
  };

  return {
    generatedAt: new Date().toISOString(),
    summary: {
      deckCount: Number(summary.deckCount || 0),
      userCount: Array.isArray(summary.userIds) ? summary.userIds.length : 0,
      totalCardCopies: Number(summary.totalCopies || 0),
      totalCardEntries: Number(summary.totalEntries || 0),
    },
    byGame: gameRows.map((row) => ({
      game: String(row._id || "Unknown"),
      deckCount: Number(row.deckCount || 0),
      userCount: Array.isArray(row.userIds) ? row.userIds.length : 0,
      totalCardCopies: Number(row.totalCopies || 0),
    })),
    byFormat: formatRows.map((row) => ({
      game: String(row?._id?.game || "Unknown"),
      format: String(row?._id?.format || ""),
      deckCount: Number(row.deckCount || 0),
    })),
    topCards: topCards.map((row) => ({
      key: String(row?._id?.key || ""),
      game: String(row?._id?.game || "Unknown"),
      format: String(row?._id?.format || ""),
      name: String(row?._id?.name || "Unnamed card"),
      imageUrl: String(row?._id?.imageUrl || ""),
      typeLine: String(row?._id?.typeLine || ""),
      deckCount: Number(row.deckCount || 0),
      totalCopies: Number(row.totalCopies || 0),
    })),
    topTypeLines: topTypeLines.map((row) => ({
      game: String(row?._id?.game || "Unknown"),
      format: String(row?._id?.format || ""),
      typeLine: String(row?._id?.typeLine || "Unknown"),
      totalCopies: Number(row.totalCopies || 0),
      cardEntries: Number(row.cardEntries || 0),
    })),
  };
}

router.get("/api/decks", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const decks = await Deck.find({ userId }).sort({ lastOpenedAt: -1, updatedAt: -1 }).lean();
  res.json(decks.map(decorateDeck));
});

router.get("/api/decks/browse", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    const game = String(req.query?.game || "").trim();
    const format = String(req.query?.format || "").trim();
    const search = String(req.query?.q || "").trim();
    const limit = parsePositiveInt(req.query?.limit, 24, { min: 1, max: 60 });
    const query = {};

    if (userId) query.userId = { $ne: userId };
    if (game) query.game = game;
    if (format) query.format = format;
    if (search) {
      const regex = new RegExp(search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
      query.$or = [
        { name: regex },
        { game: regex },
        { format: regex },
        { code: regex },
      ];
    }

    const shares = await DeckShare.find(query).sort({ createdAt: -1 }).limit(limit).lean();
    res.json(shares.map((share) => {
      const cards = Array.isArray(share.cards) ? share.cards : [];
      const previewCard = getDeckPreviewCard(cards, share.game, share.format);
      return {
        code: String(share.code || ""),
        deckId: String(share.deckId || ""),
        userId: String(share.userId || ""),
        name: String(share.name || "Untitled Deck"),
        game: String(share.game || ""),
        format: String(share.format || ""),
        description: String(share.description || ""),
        thumbnailPosition: sanitizeThumbnailPosition(share.thumbnailPosition),
        createdAt: share.createdAt,
        cardCount: cards.reduce((sum, card) => sum + Math.max(1, Number(card?.quantity) || 1), 0),
        previewImageUrl: String(previewCard?.imageUrl || ""),
      };
    }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/decks/rules", async (req, res) => {
  const game = String(req.query?.game || "One Piece");
  const format = String(req.query?.format || "");
  res.json(getDeckRules(game, format));
});

const _metaCache = new Map(); // key → { payload, expiresAt }
const META_CACHE_TTL_MS = 60_000;

router.get("/api/decks/meta/global", async (req, res) => {
  try {
    const game = String(req.query?.game || "").trim();
    const format = String(req.query?.format || "").trim();
    const sinceDays = Number(req.query?.sinceDays) > 0 ? Math.floor(Number(req.query?.sinceDays)) : 0;
    const topCards = Number(req.query?.topCards) > 0 ? Math.floor(Number(req.query?.topCards)) : 0;
    const topTypes = Number(req.query?.topTypes) > 0 ? Math.floor(Number(req.query?.topTypes)) : 0;
    const cacheKey = `${game}|${format}|${sinceDays}|${topCards}|${topTypes}`;

    const cached = _metaCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return res.json(cached.payload);
    }

    const match = buildDeckMetaMatch(req);
    const data = await buildGlobalDeckMeta(match, {
      topCardLimit: req.query?.topCards,
      topTypeLimit: req.query?.topTypes,
    });

    const payload = {
      filters: {
        game: game || "all",
        format: format || "all",
        sinceDays: sinceDays || null,
      },
      ...data,
    };

    _metaCache.set(cacheKey, { payload, expiresAt: Date.now() + META_CACHE_TTL_MS });
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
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
    lastOpenedAt: req.body?.lastOpenedAt ? new Date(req.body.lastOpenedAt) : new Date(),
    thumbnailPosition: sanitizeThumbnailPosition(req.body?.thumbnailPosition),
    faceCardEntryId: String(req.body?.faceCardEntryId || "").trim(),
    cards: [],
  });

  res.status(201).json(decorateDeck(deck));
});

router.get("/api/decks/:id", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const deck = await Deck.findOne({ _id: req.params.id, userId }).lean();
  if (!deck) return res.status(404).json({ error: "Deck not found" });

  res.json(decorateDeck(deck));
});

router.patch("/api/decks/:id", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const patch = {};
  if (req.body?.name != null) patch.name = String(req.body.name || "").trim();
  if (req.body?.game != null) patch.game = String(req.body.game || "").trim();
  if (req.body?.format != null) patch.format = String(req.body.format || "").trim();
  if (req.body?.description != null) patch.description = String(req.body.description || "").trim();
  if (req.body?.lastOpenedAt != null) {
    const parsed = new Date(req.body.lastOpenedAt);
    patch.lastOpenedAt = Number.isNaN(parsed.getTime()) ? new Date() : parsed;
  }
  if (req.body?.thumbnailPosition != null) patch.thumbnailPosition = sanitizeThumbnailPosition(req.body.thumbnailPosition);
  if (req.body?.faceCardEntryId != null) patch.faceCardEntryId = String(req.body.faceCardEntryId || "").trim();

  if (patch.name != null && !patch.name) {
    return res.status(400).json({ error: "Deck name is required" });
  }

  const deck = await Deck.findOneAndUpdate(
    { _id: req.params.id, userId },
    { $set: patch },
    { new: true }
  );

  if (!deck) return res.status(404).json({ error: "Deck not found" });
  res.json(decorateDeck(deck));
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

  const nextIdentity = deckCardIdentity(nextCard);
  const existing = deck.cards.find((entry) => deckCardIdentity(entry) === nextIdentity);

  if (existing) {
    const nextQuantity = Math.max(1, Number(existing.quantity || 1) + nextCard.quantity);
    const maxCopies = getPerCardLimit(getDeckRules(deck.game, deck.format), existing);
    if (nextQuantity > maxCopies) {
      return res.status(400).json({ error: `This card exceeds the copy limit for this deck (${maxCopies}).` });
    }
    existing.quantity = nextQuantity;
  } else {
    const maxCopies = getPerCardLimit(getDeckRules(deck.game, deck.format), nextCard);
    if (nextCard.quantity > maxCopies) {
      return res.status(400).json({ error: `This card exceeds the copy limit for this deck (${maxCopies}).` });
    }
    deck.cards.push(nextCard);
  }

  await deck.save();
  res.json(decorateDeck(deck));
});

router.patch("/api/decks/:id/cards/:cardEntryId", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const deck = await Deck.findOne({ _id: req.params.id, userId });
  if (!deck) return res.status(404).json({ error: "Deck not found" });

  const cardEntry = deck.cards.id(req.params.cardEntryId);
  if (!cardEntry) return res.status(404).json({ error: "Card entry not found" });

  if (req.body?.quantity != null) {
    const nextQuantity = Math.max(1, Math.floor(Number(req.body.quantity) || 1));
    const maxCopies = getPerCardLimit(getDeckRules(deck.game, deck.format), cardEntry);
    // Allow decrements even if the card is already over the limit; only block increases beyond the limit
    if (nextQuantity > maxCopies && nextQuantity >= cardEntry.quantity) {
      return res.status(400).json({ error: `This card exceeds the copy limit for this deck (${maxCopies}).` });
    }
    cardEntry.quantity = nextQuantity;
  }

  if (req.body?.section != null) {
    const targetSection = normalizeDeckSection(req.body.section);
    const normalizedGame = normalizeGame(deck.game);
    const intrinsicType = classifyDeckCard({ ...cardEntry.toObject(), section: "" }, deck.game, deck.format);

    if (normalizedGame === "Riftbound") {
      const allowed = ["main", "legend", "rune", "battlefield", "sideboard"];
      if (!allowed.includes(targetSection)) {
        return res.status(400).json({ error: "Invalid section for Riftbound deck." });
      }
      if (targetSection === "sideboard" && (intrinsicType === "leader" || intrinsicType === "rune")) {
        return res.status(400).json({ error: "Legend and Rune cards cannot be moved to sideboard." });
      }
      if (targetSection === "legend" && intrinsicType !== "leader") {
        return res.status(400).json({ error: "Only Legend cards can be moved to the Legend section." });
      }
      if (targetSection === "rune" && intrinsicType !== "rune") {
        return res.status(400).json({ error: "Only Rune cards can be moved to the Rune section." });
      }
      if (targetSection === "battlefield" && intrinsicType !== "battlefield") {
        return res.status(400).json({ error: "Only Battlefield cards can be moved to the Battlefield section." });
      }
      if (targetSection === "main" && intrinsicType === "leader") {
        return res.status(400).json({ error: "Legend cards must stay in the Legend section." });
      }
      if (targetSection === "main" && intrinsicType === "rune") {
        return res.status(400).json({ error: "Rune cards must stay in the Rune section." });
      }
      if (targetSection === "main" && intrinsicType === "battlefield") {
        return res.status(400).json({ error: "Battlefield cards must stay in the Battlefield section." });
      }
      cardEntry.section = targetSection;
    } else {
      cardEntry.section = "";
    }
  }

  await deck.save();
  res.json(decorateDeck(deck));
});

router.delete("/api/decks/:id/cards/:cardEntryId", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const deck = await Deck.findOne({ _id: req.params.id, userId });
  if (!deck) return res.status(404).json({ error: "Deck not found" });

  const cardEntry = deck.cards.id(req.params.cardEntryId);
  if (!cardEntry) return res.status(404).json({ error: "Card entry not found" });

  if (String(deck.faceCardEntryId || "") === String(req.params.cardEntryId || "")) {
    deck.faceCardEntryId = "";
  }

  cardEntry.deleteOne();
  await deck.save();
  res.json(decorateDeck(deck));
});

router.get("/api/decks/:id/validate", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const deck = await Deck.findOne({ _id: req.params.id, userId }).lean();
  if (!deck) return res.status(404).json({ error: "Deck not found" });

  res.json(validateDeck(deck));
});

router.get("/api/decks/:id/export", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const deck = await Deck.findOne({ _id: req.params.id, userId }).lean();
  if (!deck) return res.status(404).json({ error: "Deck not found" });

  const format = String(req.query?.format || "json").toLowerCase();
  const payload = decorateDeck(deck);
  if (format === "text" || format === "txt") {
    return res.json({
      format: "text",
      filename: `${String(deck.name || "deck").replace(/[^a-z0-9-_]+/gi, "-").toLowerCase() || "deck"}.txt`,
      content: deckToText(deck),
    });
  }

  return res.json({
    format: "json",
    filename: `${String(deck.name || "deck").replace(/[^a-z0-9-_]+/gi, "-").toLowerCase() || "deck"}.json`,
    content: JSON.stringify(payload, null, 2),
  });
});

router.post("/api/decks/:id/import", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const deck = await Deck.findOne({ _id: req.params.id, userId });
  if (!deck) return res.status(404).json({ error: "Deck not found" });

  const mode = String(req.body?.mode || "merge").toLowerCase(); // 'merge' | 'replace'
  const importFormat = String(req.body?.format || "json").toLowerCase();

  let incomingCards = [];
  if (importFormat === "text" || importFormat === "txt") {
    incomingCards = parseDeckText(String(req.body?.content || ""));
  } else {
    const raw = req.body?.content;
    const parsed = typeof raw === "string" ? JSON.parse(raw) : (raw || {});
    incomingCards = Array.isArray(parsed.cards) ? parsed.cards.map(sanitizeDeckCard) : [];
  }

  if (mode === "replace") {
    deck.cards = [];
  }

  for (const incoming of incomingCards) {
    const identity = deckCardIdentity(incoming);
    const existing = deck.cards.find((c) => deckCardIdentity(c) === identity);
    if (existing) {
      existing.quantity = mode === "replace"
        ? incoming.quantity
        : Math.max(1, Number(existing.quantity || 1) + Number(incoming.quantity || 1));
    } else {
      deck.cards.push(sanitizeDeckCard(incoming));
    }
  }

  await deck.save();
  res.json(decorateDeck(deck));
});

router.post("/api/decks/import", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const importFormat = String(req.body?.format || "json").toLowerCase();
  const game = normalizeGame(String(req.body?.game || "One Piece"));
  const format = String(req.body?.deckFormat || req.body?.formatName || "Standard").trim();
  const name = String(req.body?.name || "Imported Deck").trim() || "Imported Deck";

  let cards = [];
  let description = String(req.body?.description || "").trim();
  let thumbnailPosition = String(req.body?.thumbnailPosition || "").trim();
  let faceCardEntryId = String(req.body?.faceCardEntryId || "").trim();

  if (importFormat === "text" || importFormat === "txt") {
    cards = parseDeckText(String(req.body?.content || ""));
  } else {
    const raw = req.body?.content;
    const parsed = typeof raw === "string" ? JSON.parse(raw) : (raw || {});
    cards = Array.isArray(parsed.cards) ? parsed.cards.map(sanitizeDeckCard) : [];
    if (!description) description = String(parsed.description || "").trim();
    if (!thumbnailPosition) thumbnailPosition = String(parsed.thumbnailPosition || "").trim();
    if (!faceCardEntryId) faceCardEntryId = String(parsed.faceCardEntryId || "").trim();
  }

  thumbnailPosition = sanitizeThumbnailPosition(thumbnailPosition);

  const deck = await Deck.create({
    userId,
    name,
    game,
    format,
    description,
    thumbnailPosition,
    faceCardEntryId,
    cards,
  });

  res.status(201).json(decorateDeck(deck));
});

router.post("/api/decks/:id/share", async (req, res) => {
  const userId = resolveUserId(req);
  if (!userId) return res.status(400).json({ error: "Missing userId" });

  const deck = await Deck.findOne({ _id: req.params.id, userId }).lean();
  if (!deck) return res.status(404).json({ error: "Deck not found" });

  const share = await createDeckShare(deck);
  res.status(201).json({
    code: share.code,
    url: `/api/deck-share/${share.code}`,
    deckId: String(deck._id || ""),
  });
});

router.get("/api/deck-share/:code", async (req, res) => {
  const code = String(req.params.code || "").trim().toUpperCase();
  if (!code) return res.status(400).json({ error: "Missing share code" });

  const share = await DeckShare.findOne({ code }).lean();
  if (!share) return res.status(404).json({ error: "Shared deck not found" });

  const deck = {
    _id: String(share.deckId || ""),
    name: share.name,
    game: share.game,
    format: share.format,
    description: share.description,
    thumbnailPosition: sanitizeThumbnailPosition(share.thumbnailPosition),
    cards: Array.isArray(share.cards) ? share.cards : [],
  };

  res.json({
    code,
    sharedAt: share.createdAt,
    deck: {
      ...deck,
      validation: validateDeck(deck),
    },
  });
});

module.exports = router;
