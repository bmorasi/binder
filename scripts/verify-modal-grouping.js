#!/usr/bin/env node

require("dotenv").config();

if (!process.env.NODE_ENV) process.env.NODE_ENV = process.argv.includes("--prod") ? "production" : "development";
process.env.CATALOG_SEARCH_READS_ENABLED = "1";

const express = require("express");
const http = require("http");
const {
  connectDB,
  coreConn,
  socialConn,
  catalogConn,
  CatalogCard,
  CatalogPrinting,
  CatalogVariant,
} = require("../lib/db");
const searchRoutes = require("../routes/search");

const PORT = Number(process.env.CATALOG_MODAL_VERIFY_PORT || 4318);

const GAME_LABELS = {
  onepiece: "One Piece",
  mtg: "MTG",
  pokemon: "Pokémon",
  lorcana: "Lorcana",
  riftbound: "Riftbound",
};

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    http.get(url, (res) => {
      let body = "";
      res.on("data", (chunk) => {
        body += chunk;
      });
      res.on("end", () => {
        if ((res.statusCode || 0) < 200 || (res.statusCode || 0) >= 300) {
          const snippet = String(body || "").slice(0, 200);
          reject(new Error(`HTTP ${res.statusCode || "unknown"} from ${url}${snippet ? `: ${snippet}` : ""}`));
          return;
        }
        try {
          resolve(JSON.parse(body));
        } catch (err) {
          reject(new Error(`Failed to parse JSON from ${url}: ${err.message}`));
        }
      });
    }).on("error", reject);
  });
}

function extractItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.results)) return payload.results;
  return [];
}

async function closeConnections() {
  await Promise.allSettled([coreConn.close(), socialConn.close(), catalogConn.close()]);
}

async function findGroupingCandidate() {
  const candidates = await CatalogVariant.aggregate([
    { $group: { _id: "$printingKey", count: { $sum: 1 } } },
    { $match: { count: { $gt: 1 }, _id: { $ne: "" } } },
    { $sort: { count: -1 } },
    { $limit: 30 },
  ]);

  for (const candidate of candidates) {
    const printing = await CatalogPrinting.findOne({ printingKey: candidate._id }).lean();
    if (!printing?.oracleKey || !printing?.game) continue;
    const card = await CatalogCard.findOne({ oracleKey: printing.oracleKey }).lean();
    const canonicalName = String(card?.canonicalName || "").trim();
    const gameLabel = GAME_LABELS[String(printing.game || "").toLowerCase()] || printing.game;
    if (!canonicalName || !gameLabel) continue;
    return {
      game: printing.game,
      gameLabel,
      printingKey: printing.printingKey,
      oracleKey: printing.oracleKey,
      canonicalName,
      expectedVariantCount: candidate.count,
    };
  }

  throw new Error("No catalog printing with multiple variants found to validate modal grouping");
}

async function run() {
  const app = express();
  app.use(express.json());
  app.use("/", searchRoutes);

  await connectDB();
  const candidate = await findGroupingCandidate();

  const server = await new Promise((resolve, reject) => {
    const instance = app.listen(PORT, () => resolve(instance));
    instance.on("error", reject);
  });

  try {
    const url = `http://localhost:${PORT}/api/search-card?q=${encodeURIComponent(candidate.canonicalName)}&game=${encodeURIComponent(candidate.gameLabel)}`;
    const payload = await fetchJson(url);
    const items = extractItems(payload);

    const samePrint = items.filter((item) => String(item?.printKey || "") === candidate.printingKey);
    const byLanguage = new Set(samePrint.map((item) => String(item.language || "EN").toUpperCase()));

    console.log(`Candidate: game=${candidate.gameLabel} name=\"${candidate.canonicalName}\" printKey=${candidate.printingKey}`);
    console.log(`Search totals: all=${items.length} samePrintKey=${samePrint.length} languages=${Array.from(byLanguage).join(",") || "none"}`);

    if (samePrint.length < 2) {
      throw new Error(
        `Modal grouping check failed: expected >=2 results for printKey ${candidate.printingKey} but got ${samePrint.length}`
      );
    }

    console.log("Modal grouping regression passed.");
  } finally {
    await new Promise((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
    await closeConnections();
  }
}

run().catch(async (err) => {
  console.error("Fatal error:", err.message || err);
  await closeConnections();
  process.exit(1);
});
