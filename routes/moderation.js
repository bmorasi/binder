// ─── Routes: blocking users and the admin moderation API ──────────────────────
// User routes need a verified, non-anonymous account. Admin routes need the
// x-admin-key header (ADMIN_KEY env var); they are disabled when it is unset.

const { Router } = require("express");
const { Post, User, Friend, FriendRequest, Convention } = require("../lib/db");
const { deleteFromR2 } = require("../lib/r2");
const { resolveUserId } = require("../lib/auth");
const {
  requireAccount, requireAdmin, forgetSuspension, forgetAdmin, getBlockedIds, REPORT_HIDE_THRESHOLD,
} = require("../lib/moderation");

const router = Router();

function cleanId(value) {
  return String(value || "").trim().slice(0, 128);
}

// ── Blocking ───────────────────────────────────────────────────────────────────

router.get("/api/users/blocks", requireAccount, async (req, res) => {
  res.json({ blocked: await getBlockedIds(resolveUserId(req)) });
});

router.post("/api/users/blocks/:blockedId", requireAccount, async (req, res) => {
  const userId = resolveUserId(req);
  const blockedId = cleanId(req.params.blockedId);
  if (!blockedId) return res.status(400).json({ error: "Missing user id" });
  if (blockedId === userId) return res.status(400).json({ error: "You can't block yourself" });

  await User.updateOne({ userId }, { $addToSet: { blockedUsers: blockedId }, $setOnInsert: { userId } }, { upsert: true });
  // Blocking ends any friendship and cancels pending requests in both directions.
  const [a, b] = [userId, blockedId].sort();
  await Friend.deleteMany({ userA: a, userB: b });
  await FriendRequest.updateMany(
    { status: "pending", $or: [{ fromUserId: userId, toUserId: blockedId }, { fromUserId: blockedId, toUserId: userId }] },
    { $set: { status: "cancelled" } },
  );
  res.json({ blocked: await getBlockedIds(userId) });
});

router.delete("/api/users/blocks/:blockedId", requireAccount, async (req, res) => {
  const userId = resolveUserId(req);
  await User.updateOne({ userId }, { $pull: { blockedUsers: cleanId(req.params.blockedId) } });
  res.json({ blocked: await getBlockedIds(userId) });
});

// ── Admin: report review ───────────────────────────────────────────────────────

// Posts with reports, most reported first. ?min=1 &hidden=1 (only auto-hidden)
router.get("/api/admin/reports", requireAdmin, async (req, res) => {
  const min = Math.max(1, parseInt(String(req.query.min || "1"), 10) || 1);
  const filter = { [`reports.${min - 1}`]: { $exists: true } };
  if (String(req.query.hidden || "") === "1") filter.hidden = true;
  const rows = await Post.find(filter).sort({ updatedAt: -1 }).limit(100).lean();
  res.json({
    hideThreshold: REPORT_HIDE_THRESHOLD,
    posts: rows.map((p) => ({
      id: String(p._id), authorId: p.userId, text: p.text, imageUrl: p.imageUrl, hidden: !!p.hidden,
      reportCount: (p.reports || []).length, createdAt: p.createdAt,
      reports: (p.reportDetails || []).map((r) => ({ by: r.userId, reason: r.reason, notes: r.notes, at: r.createdAt })),
    })),
  });
});

// Reports were wrong: clear them and show the post again.
router.post("/api/admin/posts/:postId/dismiss", requireAdmin, async (req, res) => {
  const post = await Post.findByIdAndUpdate(req.params.postId, { $set: { reports: [], reportDetails: [], hidden: false } }, { new: true });
  if (!post) return res.status(404).json({ error: "Post not found" });
  res.json({ ok: true });
});

// Remove a post; optionally suspend its author (body: { suspendAuthor: true, reason }).
router.post("/api/admin/posts/:postId/remove", requireAdmin, async (req, res) => {
  const post = await Post.findById(req.params.postId);
  if (!post) return res.status(404).json({ error: "Post not found" });
  if (post.imageUrl) await deleteFromR2(post.imageUrl).catch(() => {});
  await Post.deleteOne({ _id: post._id });
  let suspended = false;
  if (req.body?.suspendAuthor === true) {
    await suspend(post.userId, String(req.body?.reason || "Removed post").slice(0, 200));
    suspended = true;
  }
  res.json({ ok: true, authorId: post.userId, suspended });
});

// ── Admin: suspension ──────────────────────────────────────────────────────────

async function suspend(userId, reason) {
  await User.updateOne(
    { userId },
    { $set: { suspended: true, suspendedReason: reason, suspendedAt: new Date() }, $setOnInsert: { userId } },
    { upsert: true },
  );
  forgetSuspension(userId);
}

// Grant or revoke admin rights. Admins cannot revoke their own, so the last admin is never lost.
router.put("/api/admin/users/:userId/admin", requireAdmin, async (req, res) => {
  const userId = String(req.params.userId || "").trim();
  const isAdmin = req.body?.isAdmin === true;
  if (!userId) return res.status(400).json({ error: "Missing userId" });
  if (!isAdmin && req.principal?.userId === userId) {
    return res.status(400).json({ error: "You cannot remove your own admin rights" });
  }
  const user = await User.findOneAndUpdate({ userId }, { $set: { isAdmin } }, { new: true });
  if (!user) return res.status(404).json({ error: "User not found" });
  forgetAdmin(userId);
  res.json({ ok: true, userId, isAdmin });
});

router.post("/api/admin/users/:userId/suspend", requireAdmin, async (req, res) => {
  const userId = cleanId(req.params.userId);
  if (!userId) return res.status(400).json({ error: "Missing user id" });
  await suspend(userId, String(req.body?.reason || "").slice(0, 200));
  res.json({ ok: true, userId, suspended: true });
});

router.post("/api/admin/users/:userId/unsuspend", requireAdmin, async (req, res) => {
  const userId = cleanId(req.params.userId);
  await User.updateOne({ userId }, { $set: { suspended: false, suspendedReason: "", suspendedAt: null } });
  forgetSuspension(userId);
  res.json({ ok: true, userId, suspended: false });
});

// Remove a convention listing (spam).
router.delete("/api/admin/conventions/:id", requireAdmin, async (req, res) => {
  const result = await Convention.deleteOne({ _id: req.params.id });
  res.json({ ok: true, deleted: result.deletedCount || 0 });
});

module.exports = router;
