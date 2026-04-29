#!/usr/bin/env node
require("dotenv").config();
const mongoose = require("mongoose");

const uri = process.env.MONGODB_URI_DEV_CATALOG || process.env.MONGODB_URI_CATALOG;
if (!uri) { console.error("Missing catalog URI"); process.exit(1); }

(async () => {
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;

  // 1) Find the oracle card for "me03-123"
  const card = await db.collection("catalog_cards").findOne({ canonicalCode: "me03-123" });
  console.log("\n--- catalog_cards document for me03-123 ---");
  console.log(JSON.stringify(card, null, 2));

  // 2) Find any printings for this card
  const printings = await db.collection("catalog_printings")
    .find({ oracleKey: card?.oracleKey })
    .toArray();
  console.log("\n--- catalog_printings ---");
  console.log(JSON.stringify(printings, null, 2));

  // 3) Find variants for those printings
  const pkeys = printings.map(p => p.printingKey);
  const variants = await db.collection("catalog_variants")
    .find({ printingKey: { $in: pkeys } })
    .project({ variantKey: 1, language: 1, variantLabel: 1, rarity: 1 })
    .toArray();
  console.log("\n--- catalog_variants ---");
  console.log(JSON.stringify(variants, null, 2));

  await conn.close();
})().catch(err => { console.error(err); process.exit(1); });