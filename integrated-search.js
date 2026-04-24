require("dotenv").config();
if (!process.env.NODE_ENV) process.env.NODE_ENV = "development";
process.env.CATALOG_SEARCH_READS_ENABLED = "1";
const express = require("express");
const { connectDB, coreConn, socialConn, catalogConn } = require("./lib/db");
const searchRoutes = require("./routes/search");
const http = require("http");

async function run() {
  const app = express();
  app.use(express.json());
  app.use("/", searchRoutes);
  await connectDB();
  const server = app.listen(4317);

  const queries = [
    { q: "mountain", game: "MTG" },
    { q: "Blue-Eyes White Dragon", game: "Yu-Gi-Oh!" }
  ];

  for (const { q, game } of queries) {
    const url = `http://localhost:4317/api/search-card?q=${encodeURIComponent(q)}&game=${encodeURIComponent(game)}`;
    const payload = await new Promise((res, rej) => {
      http.get(url, (r) => {
        let b = "";
        r.on("data", (d) => b += d);
        r.on("end", () => res(JSON.parse(b)));
      }).on("error", rej);
    });
    const items = Array.isArray(payload) ? payload : (payload.results || []);
    const first = items[0];
    if (first) {
      console.log(`--- Result q="${q}" game="${game}" ---`);
      console.log(`apiId: ${first.apiId}`);
      console.log(`printKey: ${first.printKey}`);
      console.log(`name: ${first.name}`);
      console.log(`setCode: ${first.setCode}`);
      console.log(`typeLine: ${first.typeLine}`);
      console.log(`rarity: ${first.rarity}`);
      console.log(`description length: ${first.description ? first.description.length : 0}`);
    } else {
      console.log(`No results for q="${q}" game="${game}"`);
    }
  }
  server.close();
  await Promise.allSettled([coreConn.close(), socialConn.close(), catalogConn.close()]);
}
run().catch(console.error);
