require("dotenv").config();

const { connectDB } = require("../lib/db");

let dbReadyPromise = null;
let appReadyPromise = null;

function isHealthRequest(req) {
  const url = String(req?.url || "");
  return url === "/api/health" || url.startsWith("/api/health?");
}

async function ensureAppReady() {
  if (!appReadyPromise) {
    appReadyPromise = (async () => {
      const { createApp } = require("../lib/createApp");
      return createApp({ enableSpaFallback: false });
    })().catch((error) => {
      appReadyPromise = null;
      throw error;
    });
  }
  return appReadyPromise;
}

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
  if (isHealthRequest(req)) {
    return res.status(200).json({ ok: true, service: "api", runtime: "vercel" });
  }

  try {
    const app = await ensureAppReady();
    await ensureDbReady();
    return app(req, res);
  } catch (error) {
    console.error("[api] bootstrap failed:", error?.message || error);
    const payload = {
      error: "api_bootstrap_failed",
      message: String(error?.message || "Unknown startup error"),
    };

    if (process.env.NODE_ENV !== "production") {
      payload.stack = String(error?.stack || "");
    }

    return res.status(500).json(payload);
  }
};
