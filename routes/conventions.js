// ─── Routes: Conventions ─────────────────────────────────────────────────────

const { Router } = require("express");
const { Convention, User, CONVENTION_REGIONS } = require("../lib/db");

const { resolveUserId } = require("../lib/auth");
const { requireAccount } = require("../lib/moderation");

const router = Router();

router.get("/api/conventions", async (req, res) => {
  try {
    const filter = {};
    const actorId = resolveUserId(req);
    if (String(req.query.mineOnly     || "") === "1" && actorId) filter.userId    = actorId;
    if (String(req.query.attendingOnly|| "") === "1" && actorId) filter.attendees = actorId;

    if (req.query.region) {
      const raw     = Array.isArray(req.query.region) ? req.query.region : String(req.query.region).split(",");
      const regions = raw.map(r => String(r).trim()).filter(r => CONVENTION_REGIONS.includes(r));
      if (regions.length === 1)    filter.region = regions[0];
      else if (regions.length > 1) filter.region = { $in: regions };
    }

    const rows       = await Convention.find(filter).sort({ startDate: 1 }).lean();
    const authorIds  = rows.map(r => r.userId);
    const attendeeIds= rows.flatMap(r => Array.isArray(r.attendees) ? r.attendees : []);
    const ids        = Array.from(new Set([...authorIds, ...attendeeIds]));
    const users      = await User.find({ userId: { $in: ids } }).lean();
    const byId       = new Map(users.map(u => [u.userId, u]));

    const toLite = (uid) => {
      const u = byId.get(uid);
      return u
        ? { userId: u.userId, nickname: u.nickname || "", profilePicture: u.profilePicture || "" }
        : { userId: uid, nickname: "", profilePicture: "" };
    };

    res.json(rows.map(r => ({
      ...r,
      attendees:     Array.isArray(r.attendees) ? r.attendees : [],
      attendeeCount: Array.isArray(r.attendees) ? r.attendees.length : 0,
      attendeesInfo: (Array.isArray(r.attendees) ? r.attendees : []).map(toLite),
      author:        toLite(r.userId),
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/conventions/regions", (_req, res) => {
  res.json({ regions: CONVENTION_REGIONS });
});

router.post("/api/conventions", requireAccount, async (req, res) => {
  try {
    const userId    = resolveUserId(req);
    const title     = String(req.body?.title     || "").trim();
    const location  = String(req.body?.location  || "").trim();
    const regionRaw = String(req.body?.region    || "").trim();
    const region    = CONVENTION_REGIONS.includes(regionRaw) ? regionRaw : "Other";
    const startDate = req.body?.startDate ? new Date(String(req.body.startDate)) : null;
    const endDate   = req.body?.endDate   ? new Date(String(req.body.endDate))   : null;
    const url       = String(req.body?.url   || "").trim();
    const notes     = String(req.body?.notes || "").trim();

    if (!userId)    return res.status(400).json({ error: "Missing userId" });
    if (!title)     return res.status(400).json({ error: "Missing title" });
    if (!startDate || isNaN(+startDate)) return res.status(400).json({ error: "Invalid start date" });
    if (endDate && isNaN(+endDate))      return res.status(400).json({ error: "Invalid end date" });

    const doc = await Convention.create({
      userId, title, location, region,
      startDate, endDate: endDate || null, url, notes,
      attendees: [userId],
    });
    res.json(doc.toObject());
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/conventions/:id/attend", requireAccount, async (req, res) => {
  try {
    const id        = req.params.id;
    const userId    = resolveUserId(req);
    const attending = req.body?.attending;
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    let updated;

    if (attending === true) {
      // Explicit join – atomic add.
      updated = await Convention.findOneAndUpdate(
        { _id: id },
        { $addToSet: { attendees: userId } },
        { returnDocument: "after" },
      );
    } else if (attending === false) {
      // Explicit leave – atomic remove.
      updated = await Convention.findOneAndUpdate(
        { _id: id },
        { $pull: { attendees: userId } },
        { returnDocument: "after" },
      );
    } else {
      // Toggle: try to add first; if the doc didn't change, remove instead.
      updated = await Convention.findOneAndUpdate(
        { _id: id, attendees: { $ne: userId } },
        { $addToSet: { attendees: userId } },
        { returnDocument: "after" },
      );
      if (!updated) {
        updated = await Convention.findOneAndUpdate(
          { _id: id, attendees: userId },
          { $pull: { attendees: userId } },
          { returnDocument: "after" },
        );
      }
    }

    if (!updated) return res.status(404).json({ error: "Not found" });
    const nowAttending = (updated.attendees || []).includes(userId);
    res.json({ ok: true, attending: nowAttending, attendeeCount: (updated.attendees || []).length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/api/conventions/:id", requireAccount, async (req, res) => {
  try {
    const id     = req.params.id;
    const userId = resolveUserId(req);
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const conv = await Convention.findById(id);
    if (!conv) return res.status(404).json({ error: "Not found" });
    if (conv.userId !== userId) return res.status(403).json({ error: "Not your convention" });
    await Convention.deleteOne({ _id: id });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
