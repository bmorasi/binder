#!/usr/bin/env node

require("dotenv").config();
const mongoose = require("mongoose");

// Languages to sync (TCGdex locale codes + our storage language codes)
const LANGUAGES = [
  { tcgdex: "en", lang: "EN", name: "English" },
  { tcgdex: "ja", lang: "JP", name: "Japanese" },
  { tcgdex: "fr", lang: "FR", name: "French" },
  { tcgdex: "de", lang: "DE", name: "German" },
  { tcgdex: "it", lang: "IT", name: "Italian" },
  { tcgdex: "es", lang: "ES", name: "Spanish" },
  { tcgdex: "pt", lang: "PT", name: "Portuguese" },
  { tcgdex: "ko", lang: "KO", name: "Korean" },
  { tcgdex: "zh-tw", lang: "ZH", name: "Chinese (Taiwan)" },
];

async function fetchSets(locale) {
  const url = `https://api.tcgdex.net/v2/${locale}/sets/`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${locale}`);
  return res.json();
}

function normalizeSet(set, localeInfo) {
  const { lang, tcgdex } = localeInfo;
  return {
    setKey: `pokemon:${set.id}`,
    game: "pokemon",
    setCode: set.id,
    setName: set.name,
    releaseDate: set.releaseDate ? new Date(set.releaseDate) : null,
    setLogo: set.logo ? `${set.logo}.webp` : "",
    languageAvailability: [lang.toLowerCase()],
    providerSetIds: {
      tcgdexId: set.id,
    },
  };
}

async function run() {
  const uri = process.env.MONGODB_URI_DEV_CATALOG || process.env.MONGODB_URI_CATALOG;
  if (!uri) {
    console.error("Missing MongoDB URI. Set MONGODB_URI_DEV_CATALOG or MONGODB_URI_CATALOG in .env");
    process.exit(1);
  }

  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;
  const collection = db.collection("catalog_sets");

  console.log("Connected. Starting Pokémon foreign set sync...");

  for (const localeInfo of LANGUAGES) {
    console.log(`\nProcessing ${localeInfo.name} (${localeInfo.tcgdex})...`);
    let sets;
    try {
      sets = await fetchSets(localeInfo.tcgdex);
    } catch (err) {
      console.error(`  Failed to fetch ${localeInfo.tcgdex}:`, err.message);
      continue;
    }
    console.log(`  Fetched ${sets.length} sets.`);

    let upserted = 0, updated = 0;
    for (const set of sets) {
      const normalized = normalizeSet(set, localeInfo);
      const filter = { setKey: normalized.setKey };
      const update = {
        $set: {
          game: normalized.game,
          setCode: normalized.setCode,
          // Always update name and releaseDate from this language (latest overrides)
          setName: normalized.setName,
          releaseDate: normalized.releaseDate,
          setLogo: normalized.setLogo,
          providerSetIds: normalized.providerSetIds,
        },
        $addToSet: { languageAvailability: { $each: [localeInfo.lang.toLowerCase()] } },
        $setOnInsert: { createdAt: new Date() },
      };
      const result = await collection.updateOne(filter, update, { upsert: true });
      if (result.upsertedCount) upserted++;
      else if (result.modifiedCount) updated++;
    }
    console.log(`  Upserted: ${upserted}, Modified: ${updated}`);
  }

  console.log("\nSync completed.");
  await conn.close();
}

run().catch(err => {
  console.error("Fatal error:", err);
  process.exit(1);
});