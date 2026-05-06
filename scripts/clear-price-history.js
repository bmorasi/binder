#!/usr/bin/env node
require("dotenv").config();
const mongoose = require("mongoose");

const uri = process.env.MONGODB_URI_DEV_CATALOG || process.env.MONGODB_URI_CATALOG;
if (!uri) {
  console.error("Missing MongoDB URI for catalog. Set MONGODB_URI_DEV_CATALOG or MONGODB_URI_CATALOG.");
  process.exit(1);
}

const clearStatus = process.argv.includes("--clear-status");

(async () => {
  const conn = await mongoose.createConnection(uri).asPromise();
  try {
    const db = conn.db;

    const update = clearStatus
      ? { $set: { priceHistory: [], priceStatus: { status: "pending" } } }
      : { $set: { priceHistory: [] } };

    const result = await db.collection("catalog_variants").updateMany({}, update);
    console.log(`Cleared priceHistory for ${result.modifiedCount} variants.`);
    if (clearStatus) console.log("Also reset priceStatus to pending.");
  } finally {
    await conn.close();
  }
})().catch((err) => {
  console.error(err);
  process.exit(1);
});