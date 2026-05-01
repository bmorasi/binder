require("dotenv").config();
const mongoose = require("mongoose");

// Define schemas directly in the script to avoid import issues
const variantSchema = new mongoose.Schema({}, { strict: false });
const printingSchema = new mongoose.Schema({}, { strict: false });
const setSchema = new mongoose.Schema({}, { strict: false });

const CatalogVariant = mongoose.model("CatalogVariant", variantSchema, "catalog_variants");
const CatalogPrinting = mongoose.model("CatalogPrinting", printingSchema, "catalog_printings");
const CatalogSet = mongoose.model("CatalogSet", setSchema, "catalog_sets");

async function run() {
  const uri = process.env.MONGODB_URI_DEV_CATALOG || process.env.MONGODB_URI_CATALOG;
  if (!uri) {
    console.error("Missing MongoDB URI. Set MONGODB_URI_DEV_CATALOG or MONGODB_URI_CATALOG in .env");
    process.exit(1);
  }
  console.log("Connecting to MongoDB...");
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 30000 });
  console.log("Connected.");

  const languages = ["JP", "FR", "DE", "IT", "ES", "PT", "KO", "ZH"];
  for (const lang of languages) {
    const langLower = lang.toLowerCase();
    console.log(`Processing ${lang}...`);
    try {
      // Find all printingKeys with variants in this language
      const printingKeys = await CatalogVariant.distinct("printingKey", { game: "pokemon", language: lang }).maxTimeMS(60000);
      if (!printingKeys.length) {
        console.log(`  No printingKeys for ${lang}`);
        continue;
      }
      console.log(`  Found ${printingKeys.length} printingKeys`);
      // Find setKeys from those printings
      const setKeys = await CatalogPrinting.distinct("setKey", { game: "pokemon", printingKey: { $in: printingKeys } }).maxTimeMS(60000);
      if (!setKeys.length) continue;
      console.log(`  Found ${setKeys.length} setKeys`);
      // Update each set, adding the language if not present
      const result = await CatalogSet.updateMany(
        { setKey: { $in: setKeys } },
        { $addToSet: { languageAvailability: langLower } }
      );
      console.log(`  Added "${langLower}" to ${result.modifiedCount} sets.`);
    } catch (err) {
      console.error(`  Error processing ${lang}:`, err.message);
    }
  }
  await mongoose.disconnect();
  console.log("Done.");
}

run().catch(err => {
  console.error("Fatal error:", err);
  process.exit(1);
});