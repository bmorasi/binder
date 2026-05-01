// ─── Feed algorithm: per-user weights, topic profile, TF-IDF similarity ────────

const { Post, FeedEvent } = require("./db");

// ─── Feed event logging ────────────────────────────────────────────────────────
async function logFeedEvent(userId, postDoc, kind) {
  if (!userId || !postDoc || !kind) return;
  try {
    await FeedEvent.create({
      userId,
      postId:   String(postDoc._id),
      kind,
      hasImage: !!postDoc.imageUrl,
      hasCard:  !!(postDoc.cardRef && postDoc.cardRef.apiId),
      game:     postDoc.cardRef?.game || "",
      authorId: postDoc.userId || "",
    });
  } catch (err) {
    console.error("[feed] logFeedEvent failed:", err);
  }
}

// ─── Per-user engagement weights ──────────────────────────────────────────────
// Cached for 5 min to avoid aggregating on every feed request.
const userWeightCache   = new Map(); // userId -> { expires, weights }
const USER_WEIGHT_TTL_MS = 5 * 60 * 1000;

async function getUserWeights(userId) {
  const now    = Date.now();
  const cached = userWeightCache.get(userId);
  if (cached && cached.expires > now) return cached.weights;

  const events = await FeedEvent.find(
    { userId },
    { hasImage: 1, hasCard: 1, game: 1, kind: 1 }
  ).sort({ createdAt: -1 }).limit(200).lean();

  const n = events.length;
  const weights = { imageBoost: 0.1, cardBoost: 0.15, engagementScale: 1.0 };

  if (n >= 10) {
    const imgRatio  = events.filter(e => e.hasImage).length / n;
    const cardRatio = events.filter(e => e.hasCard).length  / n;
    weights.imageBoost      = Math.min(0.3,  Math.max(0.03, imgRatio  * 0.4));
    weights.cardBoost       = Math.min(0.4,  Math.max(0.05, cardRatio * 0.5));
    weights.engagementScale = Math.min(1.5,  0.8 + Math.min(n, 150) / 300);
  }

  userWeightCache.set(userId, { expires: now + USER_WEIGHT_TTL_MS, weights });
  return weights;
}

// ─── Lightweight TF-IDF content similarity ────────────────────────────────────
const STOPWORDS = new Set([
  "the","a","an","and","or","but","is","are","was","were","be","been","being",
  "to","of","in","on","for","with","by","at","from","as","it","its","this",
  "that","these","those","i","you","he","she","they","we","my","your","our",
  "their","his","her","me","us","them","not","no","do","does","did","have",
  "has","had","will","would","can","could","should","just","like","so","if",
  "about","up","out","over","into","than","then","too","very","more","most",
  "some","any","all","one","two","new","get","got","go","going","make","made",
  "lol","yeah","okay","ok","im","dont","cant","wont","thats","ive","youre",
]);

function tokenize(text) {
  return String(text || "")
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[^a-z0-9 ]+/g, " ")
    .split(/\s+/)
    .filter(t => t.length >= 3 && t.length <= 30 && !STOPWORDS.has(t));
}

function postTokens(p) {
  const parts = [p.text || ""];
  if (p.cardRef) {
    if (p.cardRef.name) parts.push(p.cardRef.name);
    if (p.cardRef.game) parts.push(p.cardRef.game);
    if (p.cardRef.set)  parts.push(p.cardRef.set);
  }
  return tokenize(parts.join(" "));
}

// Cached topic profiles: userId -> { expires, profile: Map<token,weight>, norm, size }
const topicProfileCache   = new Map();
const TOPIC_PROFILE_TTL_MS = 10 * 60 * 1000;

async function getTopicProfile(userId) {
  const now    = Date.now();
  const cached = topicProfileCache.get(userId);
  if (cached && cached.expires > now) return cached;

  const source = await Post.find(
    { $or: [{ likes: userId }, { "comments.userId": userId }] },
    { text: 1, cardRef: 1, createdAt: 1 }
  ).sort({ createdAt: -1 }).limit(100).lean();

  const tf = new Map();
  for (const p of source) {
    for (const tok of postTokens(p)) {
      tf.set(tok, (tf.get(tok) || 0) + 1);
    }
  }

  const profile = new Map();
  let sumSq = 0;
  for (const [tok, count] of tf) {
    const w = Math.log(1 + count);
    profile.set(tok, w);
    sumSq += w * w;
  }
  const norm  = Math.sqrt(sumSq) || 1;
  const entry = { expires: now + TOPIC_PROFILE_TTL_MS, profile, norm, size: source.length };
  topicProfileCache.set(userId, entry);
  return entry;
}

function topicSimilarity(post, profileEntry) {
  if (!profileEntry || profileEntry.size < 3) return 0;
  const tokens = postTokens(post);
  if (!tokens.length) return 0;

  const ptf = new Map();
  for (const t of tokens) ptf.set(t, (ptf.get(t) || 0) + 1);

  let dot = 0, pSumSq = 0;
  for (const [tok, count] of ptf) {
    const w  = Math.log(1 + count);
    pSumSq  += w * w;
    const uW = profileEntry.profile.get(tok);
    if (uW) dot += w * uW;
  }
  const pNorm = Math.sqrt(pSumSq) || 1;
  return dot / (pNorm * profileEntry.norm);
}

module.exports = {
  logFeedEvent,
  getUserWeights,
  getTopicProfile,
  topicSimilarity,
  userWeightCache,
  topicProfileCache,
};
