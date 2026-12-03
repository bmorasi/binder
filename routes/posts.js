// ─── Routes: Posts, feed, impressions, feed events ───────────────────────────

const path = require("path");const { randomUUID } = require("crypto");const { Router } = require("express");
const { Post, User, Friend, NotifPrefs, Impression, Card } = require("../lib/db");
const { uploadToR2, deleteFromR2, postImageUpload } = require("../lib/r2");
const { pushNotification, listFriendIds, attachAuthors } = require("../lib/social");
const { publishRealtime } = require("../lib/realtimeBridge");
const { resolveUserId } = require("../lib/auth");
const { requireAccount, getBlockedIds, isBlockedEitherWay, REPORT_HIDE_THRESHOLD } = require("../lib/moderation");
const {
  logFeedEvent,
  getUserWeights,
  getTopicProfile,
  topicSimilarity,
  userWeightCache,
  topicProfileCache,
} = require("../lib/feed");

const router = Router();

// ── Image upload ───────────────────────────────────────────────────────────────

router.post("/api/posts/image", requireAccount, postImageUpload.single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const userId = resolveUserId(req);
    const ext    = path.extname(req.file.originalname) || ".jpg";
    const key    = `post-${userId}-${randomUUID()}${ext}`;
    const publicUrl = await uploadToR2(req.file.buffer, key, req.file.mimetype);
    res.json({ imageUrl: publicUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Create post ────────────────────────────────────────────────────────────────

router.post("/api/posts", requireAccount, async (req, res) => {
  try {
    const userId   = resolveUserId(req);
    const text     = String(req.body?.text     || "").trim();
    const imageUrl = String(req.body?.imageUrl || "").trim();
    const cardRefRaw = req.body?.cardRef || null;
    const deckRefRaw = req.body?.deckRef || null;

    if (!userId) return res.status(401).json({ error: "Authentication required" });
    if (!text && !imageUrl && !cardRefRaw && !deckRefRaw) return res.status(400).json({ error: "Post is empty" });
    if (text.length > 4000) return res.status(400).json({ error: "Post text too long" });

    const cardRef = cardRefRaw && typeof cardRefRaw === "object" ? {
      apiId:    String(cardRefRaw.apiId    || ""),
      name:     String(cardRefRaw.name     || ""),
      imageUrl: String(cardRefRaw.imageUrl || ""),
      set:      String(cardRefRaw.set      || ""),
      game:     String(cardRefRaw.game     || ""),
    } : undefined;

    const deckRef = deckRefRaw && typeof deckRefRaw === "object" ? {
      deckId:    String(deckRefRaw.deckId || "").trim(),
      shareCode: String(deckRefRaw.shareCode || "").trim().toUpperCase(),
      shareUrl:  String(deckRefRaw.shareUrl || "").trim(),
      name:      String(deckRefRaw.name || "").trim(),
      game:      String(deckRefRaw.game || "").trim(),
      format:    String(deckRefRaw.format || "").trim(),
      imageUrl:  String(deckRefRaw.imageUrl || "").trim(),
      cardCount: Math.max(0, Math.floor(Number(deckRefRaw.cardCount) || 0)),
    } : undefined;

    const doc = await Post.create({ userId, text, imageUrl, cardRef, deckRef });

    setImmediate(async () => {
      try {
        const author     = await User.findOne({ userId }).lean();
        const friends    = await Friend.find({ $or: [{ userA: userId }, { userB: userId }] }).lean();
        const friendIds  = friends.map(f => f.userA === userId ? f.userB : f.userA);
        const explicitFollowers = await NotifPrefs.find({ followedUsers: userId }).lean();
        const extraIds   = explicitFollowers.map(p => p.userId);
        const recipients = Array.from(new Set([...friendIds, ...extraIds])).filter(id => id !== userId);
        await Promise.all(recipients.map((rid) => publishRealtime({ event: "notif:refresh", room: rid, payload: {} })));
        for (const rid of recipients) {
          pushNotification(rid, "new_post", {
            byUserId:        userId,
            byNickname:      author?.nickname       || "",
            byProfilePicture:author?.profilePicture || "",
            postId:   String(doc._id),
            preview:  (text || "").slice(0, 120),
          });
        }
      } catch {}
    });

    const [withAuthor] = await attachAuthors([doc.toObject()]);
    res.json(withAuthor);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Feed ───────────────────────────────────────────────────────────────────────

router.get("/api/posts/feed", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });

    const limit      = Math.min(100, Math.max(1, parseInt(String(req.query.limit || "50"), 10) || 50));
    const before     = req.query.before ? new Date(String(req.query.before)) : null;
    const scope      = String(req.query.scope   || "friends");
    const ranked     = String(req.query.ranked  || "") === "1" || scope === "global";
    const excludeIds = String(req.query.excludeIds || "").split(",").map(s => s.trim()).filter(Boolean);

    if (scope === "global" && ranked) {
      const fetchWindow = 500;
      const blockedIds = await getBlockedIds(userId);
      const query = { hidden: { $ne: true } };
      if (blockedIds.length)           query.userId = { $nin: blockedIds };
      if (before && !isNaN(+before))  query.createdAt = { $lt: before };
      if (excludeIds.length)           query._id = { $nin: excludeIds };

      const [candidates, friendIds, prefs, myCards] = await Promise.all([
        Post.find(query).sort({ createdAt: -1 }).limit(fetchWindow).lean(),
        listFriendIds(userId),
        NotifPrefs.findOne({ userId }).lean(),
        Card.distinct("game", { userId }),
      ]);

      const userWeights  = await getUserWeights(userId);
      const topicProfile = await getTopicProfile(userId);

      const friendSet     = new Set(friendIds);
      const followedSet   = new Set((prefs?.followedUsers) || []);
      const myGamesSet    = new Set((myCards || []).filter(Boolean).map(String));
      const interactedSet = new Set(
        (await Post.find(
          { $or: [{ likes: userId }, { "comments.userId": userId }] },
          { userId: 1 }
        ).lean()).map(p => p.userId).filter(id => id && id !== userId)
      );

      const candidateIds  = candidates.map(p => String(p._id));
      const impressionRows = await Impression.find(
        { userId, postId: { $in: candidateIds } },
        { postId: 1, count: 1 }
      ).lean();
      const impressionMap = new Map(impressionRows.map(r => [r.postId, r.count || 0]));

      const isCold =
        friendSet.size === 0 &&
        followedSet.size === 0 &&
        interactedSet.size === 0;
      const coldWeights = {
        engagement: isCold ? 0.7 : 0.4,
        gameMatch:  isCold ? 0.45 : 0.25,
        recencyTau: isCold ? 48 : 24,
      };

      const now = Date.now();

      function scorePost(p) {
        const ageHours  = Math.max(0, (now - new Date(p.createdAt).getTime()) / 36e5);
        const recency   = Math.max(0.02, Math.exp(-ageHours / coldWeights.recencyTau));
        const likes     = Array.isArray(p.likes)    ? p.likes.length    : 0;
        const comments  = Array.isArray(p.comments) ? p.comments.length : 0;
        const engagement = Math.log(1 + likes + comments * 2);

        let affinity = 0;
        if (friendSet.has(p.userId))     affinity += 0.6;
        if (followedSet.has(p.userId))   affinity += 0.4;
        if (interactedSet.has(p.userId)) affinity += 0.3;

        const game = p.cardRef?.game || "";
        const gameMatch = game && myGamesSet.has(game) ? coldWeights.gameMatch : 0;
        const hasImage  = p.imageUrl   ? userWeights.imageBoost : 0;
        const hasCard   = p.cardRef?.apiId ? userWeights.cardBoost : 0;
        const topic     = topicSimilarity(p, topicProfile);
        const seen      = impressionMap.get(String(p._id)) || 0;
        const repeatPenalty = Math.pow(0.6, Math.min(seen, 6));

        return repeatPenalty * recency * (
          1 + engagement * coldWeights.engagement * userWeights.engagementScale
            + affinity + gameMatch + hasImage + hasCard + topic * 0.5
        );
      }

      const scored = candidates
        .map(p => ({ post: p, score: scorePost(p) }))
        .sort((a, b) => b.score - a.score);

      const perAuthor = new Map();
      const picked    = [];
      for (const s of scored) {
        const uid   = s.post.userId;
        const count = perAuthor.get(uid) || 0;
        if (count >= 3) continue;
        perAuthor.set(uid, count + 1);
        picked.push(s.post);
        if (picked.length >= limit) break;
      }

      return res.json(await attachAuthors(picked));
    }

    // Chronological path
    let authorIds;
    if (scope === "global") {
      authorIds = null;
    } else {
      const friendIds = await listFriendIds(userId);
      authorIds = Array.from(new Set([userId, ...friendIds]));
    }
    const blockedIds = await getBlockedIds(userId);
    const query = { hidden: { $ne: true } };
    if (authorIds) query.userId = { $in: authorIds.filter((id) => !blockedIds.includes(id)) };
    else if (blockedIds.length) query.userId = { $nin: blockedIds };
    if (before && !isNaN(+before)) query.createdAt = { $lt: before };
    if (excludeIds.length)          query._id = { $nin: excludeIds };
    const rows = await Post.find(query).sort({ createdAt: -1 }).limit(limit).lean();
    res.json(await attachAuthors(rows));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Impressions ────────────────────────────────────────────────────────────────

router.post("/api/posts/impressions", async (req, res) => {
  try {
    const userId  = resolveUserId(req);
    const postIds = Array.isArray(req.body?.postIds) ? req.body.postIds : [];
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    if (!postIds.length) return res.json({ logged: 0 });
    const unique = Array.from(new Set(postIds.map(id => String(id)).filter(Boolean))).slice(0, 200);
    if (!unique.length) return res.json({ logged: 0 });
    const now = new Date();
    const ops = unique.map(postId => ({
      updateOne: {
        filter: { userId, postId },
        update: { $inc: { count: 1 }, $set: { lastSeenAt: now } },
        upsert: true,
      },
    }));
    await Impression.bulkWrite(ops, { ordered: false });
    res.json({ logged: unique.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Feed event logging ─────────────────────────────────────────────────────────

router.post("/api/posts/feed-event", async (req, res) => {
  try {
    const userId = resolveUserId(req);
    const postId = String(req.body?.postId || "").trim();
    const kind   = String(req.body?.kind   || "").trim();
    if (!userId || !postId || !kind) return res.status(400).json({ error: "Missing fields" });
    const allowed = new Set(["cardClick", "expand", "like", "comment"]);
    if (!allowed.has(kind)) return res.status(400).json({ error: "Bad kind" });
    const post = await Post.findById(postId).lean();
    if (!post) return res.json({ logged: false });
    await logFeedEvent(userId, post, kind);
    userWeightCache.delete(userId);
    topicProfileCache.delete(userId);
    res.json({ logged: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── User posts & replies ───────────────────────────────────────────────────────

router.get("/api/posts/user/:userId", async (req, res) => {
  try {
    const authorId = req.params.userId;
    if (!authorId) return res.status(400).json({ error: "Missing userId" });
    const viewerId = resolveUserId(req);
    if (viewerId && viewerId !== authorId && await isBlockedEitherWay(viewerId, authorId)) return res.json([]);
    const filter = viewerId === authorId ? { userId: authorId } : { userId: authorId, hidden: { $ne: true } };
    const rows = await Post.find(filter).sort({ createdAt: -1 }).limit(100).lean();
    res.json(await attachAuthors(rows));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get("/api/posts/user/:userId/replies", async (req, res) => {
  try {
    const authorId = req.params.userId;
    if (!authorId) return res.status(400).json({ error: "Missing userId" });
    const rows = await Post.find({ "comments.userId": authorId, hidden: { $ne: true } }).sort({ createdAt: -1 }).limit(100).lean();
    res.json(await attachAuthors(rows));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Likes ──────────────────────────────────────────────────────────────────────

router.post("/api/posts/:postId/like", requireAccount, async (req, res) => {
  try {
    const postId = req.params.postId;
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });

    // Attempt to like atomically – only succeeds if userId is not already present.
    const liked = await Post.findOneAndUpdate(
      { _id: postId, likes: { $ne: userId } },
      { $addToSet: { likes: userId } },
      { returnDocument: "after" },
    );
    if (liked) {
      logFeedEvent(userId, liked, "like").catch(() => {});
      return res.json({ liked: true, likes: liked.likes.length });
    }

    // Already liked – remove it atomically.
    const unliked = await Post.findOneAndUpdate(
      { _id: postId, likes: userId },
      { $pull: { likes: userId } },
      { returnDocument: "after" },
    );
    if (!unliked) return res.status(404).json({ error: "Post not found" });
    res.json({ liked: false, likes: unliked.likes.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Reports ────────────────────────────────────────────────────────────────────

router.post("/api/posts/:postId/report", requireAccount, async (req, res) => {
  try {
    const postId = req.params.postId;
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });
    if (post.userId === userId) return res.status(400).json({ error: "Cannot report your own post" });
    const reason = String(req.body?.reason || "").trim().slice(0, 100);
    const notes  = String(req.body?.notes  || "").trim().slice(0, 500);
    if (!post.reports.includes(userId)) post.reports.push(userId);
    const existing = (post.reportDetails || []).find(r => r.userId === userId);
    if (existing) {
      existing.reason    = reason;
      existing.notes     = notes;
      existing.createdAt = new Date();
    } else {
      post.reportDetails.push({ userId, reason, notes });
    }
    if (post.reports.length >= REPORT_HIDE_THRESHOLD) post.hidden = true;
    await post.save();
    res.json({ reported: true, reports: post.reports.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/api/posts/:postId/report", requireAccount, async (req, res) => {
  try {
    const postId = req.params.postId;
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });
    post.reports       = post.reports.filter(id => id !== userId);
    if (post.reports.length < REPORT_HIDE_THRESHOLD) post.hidden = false;
    post.reportDetails = (post.reportDetails || []).filter(r => r.userId !== userId);
    await post.save();
    res.json({ reported: false, reports: post.reports.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Comments ───────────────────────────────────────────────────────────────────

router.post("/api/posts/:postId/comments", requireAccount, async (req, res) => {
  try {
    const postId = req.params.postId;
    const userId = resolveUserId(req);
    const text   = String(req.body?.text   || "").trim();
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    if (!text)   return res.status(400).json({ error: "Missing text" });
    if (text.length > 1000) return res.status(400).json({ error: "Comment too long" });
    const post = await Post.findById(postId);
    if (!post || post.hidden) return res.status(404).json({ error: "Post not found" });
    if (post.userId !== userId && await isBlockedEitherWay(userId, post.userId)) {
      return res.status(403).json({ error: "You can't comment on this post" });
    }
    post.comments.push({ userId, text });
    await post.save();
    logFeedEvent(userId, post, "comment").catch(() => {});
    if (post.userId && post.userId !== userId) {
      const commenter = await User.findOne({ userId }).lean();
      pushNotification(post.userId, "new_comment", {
        byUserId:        userId,
        byNickname:      commenter?.nickname       || "",
        byProfilePicture:commenter?.profilePicture || "",
        postId: String(post._id),
        preview: text.slice(0, 120),
      });
    }
    const [withAuthor] = await attachAuthors([post.toObject()]);
    res.json(withAuthor);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete("/api/posts/:postId/comments/:commentId", requireAccount, async (req, res) => {
  try {
    const { postId, commentId } = req.params;
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const post    = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });
    const comment = post.comments.id(commentId);
    if (!comment) return res.status(404).json({ error: "Comment not found" });
    if (comment.deleted) return res.status(400).json({ error: "Already removed" });

    let deletedBy = "";
    if (post.userId === userId)      deletedBy = "author";
    else if (comment.userId === userId) deletedBy = "commenter";
    else return res.status(403).json({ error: "Not allowed" });

    comment.originalText = comment.text || "";
    comment.deleted      = true;
    comment.deletedBy    = deletedBy;
    comment.deletedAt    = new Date();
    comment.text         = "";
    await post.save();

    const [withAuthor] = await attachAuthors([post.toObject()]);
    res.json(withAuthor);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post("/api/posts/:postId/comments/:commentId/restore", requireAccount, async (req, res) => {
  try {
    const { postId, commentId } = req.params;
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const post    = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });
    const comment = post.comments.id(commentId);
    if (!comment) return res.status(404).json({ error: "Comment not found" });
    if (!comment.deleted) return res.status(400).json({ error: "Not removed" });

    const isCommenter = comment.userId === userId && comment.deletedBy === "commenter";
    const isAuthor    = post.userId === userId    && comment.deletedBy === "author";
    if (!isCommenter && !isAuthor) return res.status(403).json({ error: "Not allowed" });

    comment.text         = comment.originalText || "";
    comment.originalText = "";
    comment.deleted      = false;
    comment.deletedBy    = "";
    comment.deletedAt    = null;
    await post.save();

    const [withAuthor] = await attachAuthors([post.toObject()]);
    res.json(withAuthor);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Delete post ────────────────────────────────────────────────────────────────

router.delete("/api/posts/:postId", requireAccount, async (req, res) => {
  try {
    const postId = req.params.postId;
    const userId = resolveUserId(req);
    if (!userId) return res.status(401).json({ error: "Authentication required" });
    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });
    if (post.userId !== userId) return res.status(403).json({ error: "Not your post" });
    if (post.imageUrl) await deleteFromR2(post.imageUrl);
    await Post.deleteOne({ _id: postId });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
