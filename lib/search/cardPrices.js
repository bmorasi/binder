// Builds the per-source price tables and history for one card from its catalog variants.
const { toFiniteNumber } = require("./numbers");
const { escapeRegex } = require("./text");
const { decodeHistory } = require("../priceHistory");
const { toCatalogGameKey } = require("../catalogKeys");
const { getCatalogModels } = require("../catalogStore");

function normalizeCardPriceName(value = "") {
  return String(value || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function slugifyCardPriceVariant(value = "") {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function buildCardPriceVariantName(variant = {}, existing = {}) {
  const compactLabel = String(variant.variantLabel || "").replace(/^[A-Z]{2}\s+/, "").trim();
  const base =
    slugifyCardPriceVariant(
      compactLabel
      || variant.artVariantLabel
      || variant.finish
      || variant.variantKey
      || "normal"
    )
    || "normal";

  if (!existing[base]) return base;

  const disambiguator = slugifyCardPriceVariant(
    variant.printingNumber
    || variant.localId
    || variant.cardSetId
    || variant.printingKey
    || ""
  );
  if (disambiguator) {
    const candidate = `${base}-${disambiguator}`;
    if (!existing[candidate]) return candidate;
  }

  let index = 2;
  let key = `${base}-${index}`;
  while (existing[key]) {
    index += 1;
    key = `${base}-${index}`;
  }
  return key;
}

function normalizePriceFields(raw = {}) {
  const out = {};
  for (const [key, value] of Object.entries(raw || {})) {
    const parsed = toFiniteNumber(value);
    if (parsed !== null) out[key] = parsed;
  }
  return out;
}

function assignLatestTimestamp(currentValue, nextValue) {
  const currentTime = currentValue ? new Date(currentValue).getTime() : 0;
  const nextTime = nextValue ? new Date(nextValue).getTime() : 0;
  return nextTime > currentTime ? nextValue : currentValue;
}

function buildCardPriceHistorySource(variants = []) {
  const history = { variants: {}, currency: "", updatedAt: null, source: "" };

  for (const variant of variants) {
    const rawHistory = decodeHistory(variant.priceHistory);
    const points = rawHistory
      .map((entry) => {
        const market = toFiniteNumber(entry?.market);
        const recordedAt = entry?.recordedAt ? new Date(entry.recordedAt).toISOString() : "";
        if (market === null || !recordedAt) return null;
        return { recordedAt, market };
      })
      .filter(Boolean)
      .sort((a, b) => new Date(a.recordedAt).getTime() - new Date(b.recordedAt).getTime())
      .slice(-100);

    if (points.length < 1) continue;

    const variantName = buildCardPriceVariantName(variant, history.variants);
    history.variants[variantName] = points;

    const latestEntry = rawHistory
      .map((entry) => ({
        source: String(entry?.source || ""),
        currency: String(entry?.currency || "").toUpperCase(),
        recordedAt: entry?.recordedAt ? new Date(entry.recordedAt).toISOString() : "",
      }))
      .filter((entry) => entry.recordedAt)
      .sort((a, b) => new Date(b.recordedAt).getTime() - new Date(a.recordedAt).getTime())[0];

    if (latestEntry?.currency && !history.currency) history.currency = latestEntry.currency;
    if (latestEntry?.source && !history.source) history.source = latestEntry.source;
    history.updatedAt = assignLatestTimestamp(history.updatedAt, latestEntry?.recordedAt || points[points.length - 1]?.recordedAt || null);
  }

  return Object.keys(history.variants).length ? history : null;
}

function buildCardPriceSnapshotSources(variants = []) {
  const sources = {};

  for (const variant of variants) {
    const sourcePayloads = variant?.price?.sources;
    if (!sourcePayloads || typeof sourcePayloads !== "object") continue;

    for (const [sourceName, payload] of Object.entries(sourcePayloads)) {
      if (!payload || typeof payload !== "object") continue;

      const numericFields = normalizePriceFields(payload);
      if (!Object.keys(numericFields).length) continue;

      if (!sources[sourceName]) {
        sources[sourceName] = { variants: {}, currency: "", updatedAt: null };
      }

      const variantName = buildCardPriceVariantName(variant, sources[sourceName].variants);
      sources[sourceName].variants[variantName] = numericFields;

      const currency = String(payload.currency || "").toUpperCase();
      if (currency && !sources[sourceName].currency) sources[sourceName].currency = currency;
      sources[sourceName].updatedAt = assignLatestTimestamp(
        sources[sourceName].updatedAt,
        payload.updatedAt ? new Date(payload.updatedAt).toISOString() : variant?.price?.updatedAt ? new Date(variant.price.updatedAt).toISOString() : null
      );
    }
  }

  return Object.fromEntries(
    Object.entries(sources).filter(([, value]) => Object.keys(value.variants || {}).length)
  );
}

async function loadCardPriceVariants({ game = "", name = "", apiId = "", setCode = "" } = {}) {
  const gameKey = toCatalogGameKey(game);
  const { CatalogSet, CatalogCard, CatalogPrinting, CatalogVariant } = getCatalogModels(gameKey);
  const fullApiId = String(apiId || "").trim();
  const cleanApiId = fullApiId.split("@")[0].trim();
  const cleanName = String(name || "").trim();
  const cleanSetCode = String(setCode || "").trim();

  let printings = [];

  if (cleanApiId) {
    printings = await CatalogPrinting.find({
      game: gameKey,
      $or: [
        { printingKey: cleanApiId },
        { "providerPrintIds.externalId": cleanApiId },
        { "providerPrintIds.apiId": cleanApiId },
        { "providerPrintIds.scryfallId": cleanApiId },
        { "providerPrintIds.cardId": cleanApiId },
        { "providerPrintIds.optcgCardId": cleanApiId },
      ],
    }, {
      printingKey: 1,
      oracleKey: 1,
    }).lean();
  }

  if (!printings.length && cleanName && cleanSetCode) {
    const setDoc = await CatalogSet.findOne({
      game: gameKey,
      $or: [
        { setCode: cleanSetCode },
        { setCode: cleanSetCode.toUpperCase() },
        { setCode: cleanSetCode.toLowerCase() },
        { setKey: `${gameKey}:${cleanSetCode.toLowerCase()}` },
      ],
    }, {
      setKey: 1,
    }).lean();

    if (!setDoc?.setKey) return [];

    const normalizedName = normalizeCardPriceName(cleanName);
    const nameRegex = new RegExp(`^${escapeRegex(cleanName)}$`, "i");
    const alias = cleanName.replace(/\s+/g, ".");

    const cards = await CatalogCard.find({
      game: gameKey,
      $or: [
        { normalizedName },
        { canonicalName: nameRegex },
        { aliases: alias },
      ],
    }, {
      oracleKey: 1,
    }).lean();

    const oracleKeys = Array.from(new Set(cards.map((card) => String(card.oracleKey || "")).filter(Boolean)));
    if (!oracleKeys.length) return [];

    printings = await CatalogPrinting.find({
      game: gameKey,
      setKey: setDoc.setKey,
      oracleKey: { $in: oracleKeys },
    }, {
      printingKey: 1,
    }).lean();
  }

  const printingKeys = Array.from(new Set(printings.map((printing) => String(printing.printingKey || "")).filter(Boolean)));
  if (!printingKeys.length) return [];

  const printingByKey = new Map(
    printings.map((printing) => [String(printing.printingKey || ""), printing])
  );

  const variants = await CatalogVariant.find({
    printingKey: { $in: printingKeys },
  }, {
    variantKey: 1,
    variantLabel: 1,
    artVariantLabel: 1,
    finish: 1,
    language: 1,
    edition: 1,
    artVersion: 1,
    printingKey: 1,
    providerVariantIds: 1,
    price: 1,
    priceStatus: 1,
    priceHistory: 1,
    category: 1,
    displayOrder: 1,
  }).sort({
    displayOrder: 1,
    language: 1,
    finish: 1,
    edition: 1,
    artVersion: 1,
  }).lean();

  const hydratedVariants = variants.map((variant) => {
    const printing = printingByKey.get(String(variant.printingKey || "")) || {};
    const providerApiId = String(
      printing.providerPrintIds?.optcgCardId
      || printing.providerPrintIds?.externalId
      || printing.providerPrintIds?.apiId
      || printing.providerPrintIds?.scryfallId
      || printing.providerPrintIds?.cardId
      || printing.printingKey
      || ""
    ).trim();
    const cardLanguage = String(variant.language || "en").toUpperCase();
    const variantTag = [variant.finish, variant.rarity, variant.edition, variant.artVersion]
      .map((value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, ""))
      .filter(Boolean)
      .join("-");
    const publicApiId = variant.variantKey
      ? `${providerApiId}@${cardLanguage}${variantTag ? `|${variantTag}` : ""}`
      : providerApiId;

    return {
      ...variant,
      publicApiId,
      printingNumber: String(printing.number || printing.metadata?.localId || "").trim(),
      localId: String(printing.metadata?.localId || "").trim(),
      cardSetId: String(printing.metadata?.cardSetId || "").trim(),
    };
  });

  if (fullApiId.includes("@")) {
    const exactMatch = hydratedVariants.filter((variant) => String(variant.publicApiId || "") === fullApiId);
    if (exactMatch.length) return exactMatch;
  }

  return hydratedVariants;
}

module.exports = { buildCardPriceHistorySource, buildCardPriceSnapshotSources, loadCardPriceVariants };
