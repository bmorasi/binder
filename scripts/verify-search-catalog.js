#!/usr/bin/env node

require("dotenv").config();

// Ensure we hit the correct catalog connection based on --prod flag.
if (!process.env.NODE_ENV) process.env.NODE_ENV = process.argv.includes("--prod") ? "production" : "development";
process.env.CATALOG_SEARCH_READS_ENABLED = "1";

const express = require("express");
const http = require("http");
const { connectDB, coreConn, socialConn, catalogConn, CatalogCard } = require("../lib/db");
const searchRoutes = require("../routes/search");

const PORT = Number(process.env.CATALOG_SEARCH_VERIFY_PORT || 4317);

function fetchJson(url) {
  return new Promise((resolve, reject) => {
    http
      .get(url, (res) => {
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
      })
      .on("error", reject);
  });
}

function extractItems(payload) {
  if (Array.isArray(payload)) return payload;
  if (Array.isArray(payload?.results)) return payload.results;
  return [];
}

async function closeConnections() {
  await Promise.allSettled([
    coreConn.close(),
    socialConn.close(),
    catalogConn.close(),
  ]);
}

function catalogGameKey(gameLabel) {
  const normalized = String(gameLabel || "").trim().toLowerCase();
  if (normalized === "one piece" || normalized === "onepiece") return "onepiece";
  if (normalized === "pokémon" || normalized === "pokemon") return "pokemon";
  return normalized || "other";
}

async function resolveCatalogQuery(gameLabel) {
  const key = catalogGameKey(gameLabel);
  const candidate = await CatalogCard.findOne({
    game: key,
    canonicalName: { $exists: true, $ne: "" },
  })
    .sort({ updatedAt: -1, canonicalName: 1 })
    .lean();

  if (!candidate?.canonicalName) {
    throw new Error(`No catalog card available for game \"${gameLabel}\"`);
  }
  return String(candidate.canonicalName).trim();
}

async function run() {
  const app = express();
  app.use(express.json());
  app.use("/", searchRoutes);

  let server;

  await connectDB();

  server = await new Promise((resolve, reject) => {
    const s = app.listen(PORT, () => resolve(s));
    s.on("error", reject);
  });

  const checks = [
    { game: "One Piece", requirePrintKey: true },
    { game: "MTG", requirePrintKey: true },
  ];

  for (const check of checks) {
    check.q = await resolveCatalogQuery(check.game);
    console.log(`Using catalog query for ${check.game}: \"${check.q}\"`);
  }

  const failures = [];

  try {
    for (const check of checks) {
      const url = `http://localhost:${PORT}/api/search-card?q=${encodeURIComponent(check.q)}&game=${encodeURIComponent(check.game)}`;
      const payload = await fetchJson(url);
      const items = extractItems(payload);
      const withPrintKey = items.filter((row) => String(row?.printKey || "").trim()).length;
      const gameKey = catalogGameKey(check.game);
      const withCatalogOracle = items.filter((row) => String(row?.oracleId || "").startsWith(`${gameKey}:`)).length;
      const withVariantApiId = items.filter((row) => String(row?.apiId || "").includes("@")).length;

      console.log(`Query q=\"${check.q}\" game=\"${check.game}\" -> total=${items.length}, withPrintKey=${withPrintKey}, withCatalogOracle=${withCatalogOracle}, withVariantApiId=${withVariantApiId}`);
      if (items.length) {
        const sample = items[0];
        console.log(
          `  sample: name=\"${sample.name || ""}\" set=${sample.setCode || ""} lang=${sample.language || ""} printKey=${sample.printKey || ""} apiId=${sample.apiId || ""}`
        );
      }

      if (!items.length) {
        failures.push(`No results for q=\"${check.q}\" game=\"${check.game}\"`);
        continue;
      }
      if (check.requirePrintKey && withPrintKey === 0) {
        failures.push(`No printKey values found for q=\"${check.q}\" game=\"${check.game}\"`);
      }
      if (withCatalogOracle === 0) {
        failures.push(`No catalog oracle ids found for q=\"${check.q}\" game=\"${check.game}\"`);
      }
      if (withVariantApiId === 0) {
        failures.push(`No language-qualified apiIds found for q=\"${check.q}\" game=\"${check.game}\"`);
      }
    }
  } finally {
    if (server) {
      await new Promise((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
    }
    await closeConnections();
  }

  if (failures.length) {
    console.error("\nSearch regression FAILED:");
    for (const failure of failures) console.error(`  - ${failure}`);
    process.exit(1);
  }

  console.log("\nSearch regression passed.");
}

run().catch(async (err) => {
  console.error("Fatal error:", err.message || err);
  await closeConnections();
  process.exit(1);
});
