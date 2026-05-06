#!/usr/bin/env node

require("dotenv").config();
const mongoose = require("mongoose");
const { buildCatalogKeysFromLegacyCard } = require("../lib/catalogKeys");

const SOURCE_URI = process.env.MONGODB_URI_DEV || process.env.MONGODB_URI || "mongodb://localhost:27017/tcg-vault";
const IS_PROD = process.argv.includes("--prod");
const TARGET_URI = IS_PROD
  ? (process.env.MONGODB_URI_CATALOG || "")
  : (process.env.MONGODB_URI_DEV_CATALOG || process.env.MONGODB_URI_CATALOG || "");
const DRY_RUN = process.argv.includes("--dry-run");

if (!TARGET_URI) {
  console.error("\nError: no target MongoDB URI. Set MONGODB_URI_DEV_CATALOG (dev) or MONGODB_URI_CATALOG (prod), or pass --prod.\n");
  process.exit(1);
}

function compactObject(value) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined && entry !== null && entry !== ""));
}

function compactUpdate(value) {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined));
}

function redactMongoUri(uri) {
  return String(uri || "").replace(/:\/\/.*@/, "://***@");
}

function buildSetDoc(card, keys) {
  return compactObject({
    game: keys.game,
    setKey: `${keys.game}:${String(card.setCode || card.set || "unknown").toLowerCase()}`,
    setCode: String(card.setCode || "").trim(),
    setName: String(card.set || "").trim(),
    languageAvailability: keys.language ? [keys.language] : [],
    providerSetIds: compactObject({
      optcgSetId: keys.game === "onepiece" ? String(card.setCode || "").trim() : undefined,
    }),
  });
}

function buildCardDoc(card, keys) {
  return compactObject({
    game: keys.game,
    oracleKey: keys.oracleKey,
    canonicalCode: String(card.apiId || "").trim(),
    canonicalName: String(card.name || "").trim(),
    normalizedName: String(card.name || "").trim().toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
    rarityHint: String(card.rarity || "").trim(),
    cardType: String(card.typeLine || "").trim(),
    names: keys.language ? { [keys.language]: String(card.name || "").trim() } : {},
    effects: keys.language ? { [keys.language]: String(card.description || "").trim() } : {},
    imageUrls: keys.language && card.imageUrl ? { [keys.language]: String(card.imageUrl).trim() } : {},
    providerIds: compactObject({
      externalId: String(card.apiId || "").trim() || undefined,
      optcgId: keys.game === "onepiece" ? String(card.apiId || "").trim() : undefined,
    }),
    aliases: Array.from(new Set([String(card.name || "").replace(/\s+/g, ".")].filter(Boolean))),
    searchTokens: Array.from(new Set([
      String(card.apiId || "").toLowerCase(),
      String(card.name || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim(),
    ].filter(Boolean))),
  });
}

function buildPrintingDoc(card, keys, setDoc) {
  return compactObject({
    game: keys.game,
    printingKey: keys.printingKey,
    oracleKey: keys.oracleKey,
    setKey: setDoc.setKey,
    number: keys.number,
    images: card.imageUrl ? { normal: String(card.imageUrl).trim() } : {},
    providerPrintIds: compactObject({
      externalId: String(card.apiId || "").trim() || undefined,
      optcgCardId: keys.game === "onepiece" ? String(card.apiId || "").trim() : undefined,
    }),
    metadata: compactObject({
      localId: String(card.localId || card.card_set_id || keys.number || "").trim(),
      cardSetId: String(card.cardSetId || card.card_set_id || card.localId || "").trim(),
      appearanceSetCode: String(card.appearanceSetCode || card.set_id || card.setCode || "").trim(),
      originSetCode: String(card.originSetCode || "").trim(),
      isReprint: card.isReprint ? true : undefined,
      variantGroupKey: String(card.variantGroupKey || "").trim(),
      typeLine: String(card.typeLine || "").trim(),
    }),
  });
}

function buildVariantDoc(card, keys) {
  return compactObject({
    game: keys.game,
    variantKey: keys.variantKey,
    printingKey: keys.printingKey,
    language: keys.language,
    finish: card.foil ? "foil" : "normal",
    rarity: String(card.rarity || "").trim() || "unknown",
    edition: "standard",
    artVersion: card.artVariant ? card.artVariant.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") : "v1",
    artVariantLabel: String(card.artVariant || "").trim(),
    variantLabel: [String(keys.language || "en").toUpperCase(), card.foil ? "Foil" : "Normal", card.artVariant || ""].filter(Boolean).join(" "),
    displayOrder: 10,
    imageOverride: card.imageUrl ? { normal: String(card.imageUrl).trim() } : {},
    price: {
      sources: {},
    },
    priceStatus: {
      status: "pending",
    },
  });
}

async function migrate() {
  console.log("\n── Catalog Migration (dev) ───────────────────────────────");
  console.log("  Source :", redactMongoUri(SOURCE_URI));
  console.log("  Target :", redactMongoUri(TARGET_URI));
  console.log("  Mode   :", DRY_RUN ? "dry-run" : "write");
  console.log("──────────────────────────────────────────────────────────\n");

  let sourceConn = null;
  let targetConn = null;
  try {
    sourceConn = await mongoose.createConnection(SOURCE_URI).asPromise();
    targetConn = await mongoose.createConnection(TARGET_URI).asPromise();

    const sourceCards = await sourceConn.db.collection("cards").find({}).toArray();
    console.log(`  Found ${sourceCards.length} legacy cards in source.\n`);

    const seenSets = new Set();
    const seenCards = new Set();
    const seenPrintings = new Set();
    const seenVariants = new Set();

    let writtenSets = 0;
    let writtenCards = 0;
    let writtenPrintings = 0;
    let writtenVariants = 0;

    for (const card of sourceCards) {
    const keys = buildCatalogKeysFromLegacyCard(card);
    const setDoc = buildSetDoc(card, keys);
    const cardDoc = buildCardDoc(card, keys);
    const printingDoc = buildPrintingDoc(card, keys, setDoc);
    const variantDoc = buildVariantDoc(card, keys);
    const isEnglish = keys.language === "en";

    if (!DRY_RUN) {
      await targetConn.db.collection("catalog_sets").updateOne(
        { setKey: setDoc.setKey },
        compactUpdate({
          $set: compactObject({
            game: setDoc.game,
            setCode: setDoc.setCode,
            setName: setDoc.setName,
            providerSetIds: setDoc.providerSetIds,
            updatedAt: new Date(),
          }),
          $setOnInsert: { createdAt: new Date() },
          $addToSet: setDoc.languageAvailability?.length ? { languageAvailability: { $each: setDoc.languageAvailability } } : undefined,
        }),
        { upsert: true }
      );
    }
    if (!seenSets.has(setDoc.setKey)) writtenSets += 1;
    seenSets.add(setDoc.setKey);

    if (!DRY_RUN) {
      await targetConn.db.collection("catalog_cards").updateOne(
        { oracleKey: cardDoc.oracleKey },
        {
          $set: compactObject({
            game: cardDoc.game,
            ...(isEnglish ? {
              canonicalCode: cardDoc.canonicalCode,
              canonicalName: cardDoc.canonicalName,
              normalizedName: cardDoc.normalizedName,
              rarityHint: cardDoc.rarityHint,
              cardType: cardDoc.cardType,
              providerIds: cardDoc.providerIds,
              aliases: cardDoc.aliases,
              searchTokens: cardDoc.searchTokens,
            } : {}),
            [`names.${keys.language}`]: card.name,
            [`effects.${keys.language}`]: card.description || "",
            ...(card.imageUrl ? { [`imageUrls.${keys.language}`]: card.imageUrl } : {}),
            updatedAt: new Date(),
          }),
          $setOnInsert: {
            createdAt: new Date(),
            ...(!isEnglish ? {
              canonicalCode: cardDoc.canonicalCode,
              canonicalName: cardDoc.canonicalName,
              normalizedName: cardDoc.normalizedName,
              rarityHint: cardDoc.rarityHint,
              cardType: cardDoc.cardType,
              providerIds: cardDoc.providerIds,
              aliases: cardDoc.aliases,
              searchTokens: cardDoc.searchTokens,
            } : {}),
          },
        },
        { upsert: true }
      );
    }
    if (!seenCards.has(cardDoc.oracleKey)) writtenCards += 1;
    seenCards.add(cardDoc.oracleKey);

    if (!DRY_RUN) {
      await targetConn.db.collection("catalog_printings").updateOne(
        { printingKey: printingDoc.printingKey },
        {
          $set: compactObject({
            game: printingDoc.game,
            oracleKey: printingDoc.oracleKey,
            setKey: printingDoc.setKey,
            number: printingDoc.number,
            images: printingDoc.images,
            providerPrintIds: printingDoc.providerPrintIds,
            metadata: printingDoc.metadata,
            updatedAt: new Date(),
          }),
          $setOnInsert: { createdAt: new Date() },
        },
        { upsert: true }
      );
    }
    if (!seenPrintings.has(printingDoc.printingKey)) writtenPrintings += 1;
    seenPrintings.add(printingDoc.printingKey);

    if (!DRY_RUN) {
      await targetConn.db.collection("catalog_variants").updateOne(
        { variantKey: variantDoc.variantKey },
        {
          $set: compactObject({
            game: variantDoc.game,
            printingKey: variantDoc.printingKey,
            language: variantDoc.language,
            finish: variantDoc.finish,
            rarity: variantDoc.rarity,
            edition: variantDoc.edition,
            artVersion: variantDoc.artVersion,
            artVariantLabel: variantDoc.artVariantLabel,
            variantLabel: variantDoc.variantLabel,
            displayOrder: variantDoc.displayOrder,
            imageOverride: variantDoc.imageOverride,
            price: variantDoc.price,
            priceStatus: variantDoc.priceStatus,
            updatedAt: new Date(),
          }),
          $setOnInsert: { createdAt: new Date() },
        },
        { upsert: true }
      );
    }
    if (!seenVariants.has(variantDoc.variantKey)) writtenVariants += 1;
    seenVariants.add(variantDoc.variantKey);
    }

    console.log("  Summary");
    console.log(`    sets      : ${writtenSets}`);
    console.log(`    cards     : ${writtenCards}`);
    console.log(`    printings : ${writtenPrintings}`);
    console.log(`    variants  : ${writtenVariants}`);
    console.log("\n  ✔ Migration complete.\n");
  } finally {
    await Promise.allSettled([
      sourceConn ? sourceConn.close() : Promise.resolve(),
      targetConn ? targetConn.close() : Promise.resolve(),
    ]);
  }
}

migrate().catch((err) => {
  console.error("Fatal error:", err);
  process.exit(1);
});