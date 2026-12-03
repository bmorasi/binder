// ─── Routes: User feedback ────────────────────────────────────────────────────

const { Router } = require("express");
const { Feedback } = require("../lib/db");

const { resolveUserId } = require("../lib/auth");

const router = Router();

const VALID_CATEGORIES = ["general", "bug", "feature", "other"];

router.post("/api/feedback", async (req, res) => {
  try {
    const userId   = resolveUserId(req).slice(0, 128);
    const message  = String(req.body.message  || "").trim();
    const category = VALID_CATEGORIES.includes(req.body.category)
      ? req.body.category
      : "general";

    if (!message) return res.status(400).json({ error: "Feedback message is required" });
    if (message.length > 2000) return res.status(400).json({ error: "Message too long (max 2000 chars)" });

    const userAgent = String(req.headers["user-agent"] || "").slice(0, 500);

    await Feedback.create({ userId, message, category, userAgent });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
