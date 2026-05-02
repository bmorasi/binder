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
  try {
    await ensureDbReady();
    return app(req, res);
  } catch (error) {
    console.error("[api] bootstrap failed:", error?.message || error);
    return res.status(500).json({
      error: "api_bootstrap_failed",
      message: String(error?.message || "Unknown startup error"),
    });
  }
};
