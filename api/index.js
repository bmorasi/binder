require("dotenv").config();

const { createApp } = require("../app");
const { connectDB } = require("../lib/db");

const app = createApp();
let dbReadyPromise = null;

async function ensureDbReady() {
  if (!dbReadyPromise) {
    dbReadyPromise = connectDB().catch((error) => {
      dbReadyPromise = null;
      throw error;
    });
  }
  await dbReadyPromise;
}

module.exports = async (req, res) => {
  await ensureDbReady();
  return app(req, res);
};
