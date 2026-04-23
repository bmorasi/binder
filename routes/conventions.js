// ─── Routes: Conventions ─────────────────────────────────────────────────────

const { Router } = require("express");
const { Convention, User, CONVENTION_REGIONS } = require("../lib/db");

const router = Router();

router.get("/api/conventions", async (req, res) => {
  try {
    const filter = {};
    if (String(req.query.mineOnly     || "") === "1" && req.query.userId) filter.userId    = String(req.query.userId);
    if (String(req.query.attendingOnly|| "") === "1" && req.query.userId) filter.attendees = String(req.query.userId);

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

router.post("/api/conventions", async (req, res) => {
  try {
    const userId    = String(req.body?.userId    || "").trim();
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

router.post("/api/conventions/:id/attend", async (req, res) => {
  try {
    const id     = req.params.id;
    const userId = String(req.body?.userId || "").trim();
    const attending = req.body?.attending;
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const conv = await Convention.findById(id);
    if (!conv) return res.status(404).json({ error: "Not found" });
    const set  = new Set(conv.attendees || []);
    const want = attending === undefined ? !set.has(userId) : !!attending;
    if (want) set.add(userId); else set.delete(userId);
    conv.attendees = Array.from(set);
    await conv.save();
    res.json({ ok: true, attending: want, attendeeCount: conv.attendees.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/api/conventions/:id", async (req, res) => {
  try {
    const id     = req.params.id;
    const userId = String(req.query.userId || "").trim();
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
