#!/usr/bin/env node
require("dotenv").config();
const mongoose = require("mongoose");

const uri = process.env.MONGODB_URI_DEV_CATALOG || process.env.MONGODB_URI_CATALOG;
if (!uri) {
  console.error("Missing catalog URI. Set MONGODB_URI_DEV_CATALOG or MONGODB_URI_CATALOG.");
  process.exit(1);
}

(async () => {
  const conn = await mongoose.createConnection(uri).asPromise();
  const db = conn.db;

  // 1) Find the Oracle card for "Rosa's Encouragement" (should be "rosa's encouragement")
  const card = await db.collection("catalog_cards").findOne({
    game: "pokemon",
    canonicalName: { $regex: /encouragement/i },
  });
  console.log("\n--- catalog_cards matching 'encouragement' ---");
  console.log(JSON.stringify(card, null, 2));

  if (card) {
    // 2) Print all printings for this card
    const printings = await db.collection("catalog_printings")
      .find({ oracleKey: card.oracleKey })
      .toArray();
    console.log("\n--- catalog_printings ---");
    console.log(JSON.stringify(printings, null, 2));

    // 3) Print all variants for those printings
    if (printings.length) {
      const pkeys = printings.map(p => p.printingKey);
      const variants = await db.collection("catalog_variants")
        .find({ printingKey: { $in: pkeys } })
        .project({ variantKey: 1, language: 1, rarity: 1, variantLabel: 1, artVersion: 1 })
        .toArray();
      console.log("\n--- catalog_variants ---");
      console.log(JSON.stringify(variants, null, 2));
    }
  } else {
    console.log("Card not found. Checking for any ME03 set documents...");
    const set = await db.collection("catalog_sets").findOne({ setCode: "me03" });
    console.log("set:", set);
    const allCardsInSet = await db.collection("catalog_cards")
      .find({ oracleKey: { $regex: /me03/ } })
      .limit(5).toArray();
    console.log("cards with me03 in oracleKey:", allCardsInSet);
  }

  await conn.close();
  process.exit(0);
})().catch(err => {
  console.error(err);
  process.exit(1);
});