require("dotenv").config();
const express = require("express");
const http    = require("http");
const { Server } = require("socket.io");
const mongoose   = require("mongoose");
const cors       = require("cors");
const { v4: uuidv4 } = require("uuid");
const path       = require("path");
const fs         = require("fs/promises");
const multer     = require("multer");
const { S3Client, PutObjectCommand, DeleteObjectCommand } = require("@aws-sdk/client-s3");
const { getIdentity } = require("./lib/cardIdentity");
const { getEnSetsForJp } = require("./lib/pokemonSetPairs");
const { dhash: computeDhash, hammingDistance, THRESHOLD } = require("./lib/phash");

// ─── App setup ────────────────────────────────────────────────────────────────
const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST", "PUT", "DELETE"] },
});

app.use(cors({
  origin: true,              // reflect request origin (credentials need explicit origin)
  credentials: true,
  allowedHeaders: ["Content-Type", "X-Client-Id"],
  methods: ["GET", "POST", "PUT", "DELETE"],
}));
app.use(express.json());

// ─── Security headers ─────────────────────────────────────────────────────────
// CSP tuned for the current CDN-based stack (React/Babel/Socket.io from jsDelivr
// + inline styles + R2 image host). Tighten further once we move to a build step.
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader("X-Frame-Options", "SAMEORIGIN");
  res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      // Babel standalone + React from jsDelivr/unpkg; 'unsafe-eval' is needed by Babel in-browser.
      "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      // Images: self, R2, any https (card art is proxied/external).
      "img-src 'self' data: blob: https:",
      "connect-src 'self' https: wss: ws:",
      "media-src 'self' https:",
      "frame-ancestors 'self'",
      "base-uri 'self'",
      "form-action 'self'",
    ].join("; ")
  );
  next();
});

// ─── Client-ID resolver ───────────────────────────────────────────────────────
// Prefer the `X-Client-Id` header. Fall back to body/query for backward compat
// during the migration. Future auth work will replace this with a signed token.
app.use((req, res, next) => {
  const hdr = String(req.headers["x-client-id"] || "").trim();
  if (hdr) {
    req.clientId = hdr;
    if (req.query && !req.query.userId) req.query.userId = hdr;
    if (req.body  && typeof req.body === "object" && !req.body.userId) req.body.userId = hdr;
  } else {
    req.clientId =
      String((req.body && req.body.userId) || req.query.userId || "").trim();
  }
  next();
});

app.use(express.static(path.join(__dirname, "public")));

// ─── Cloudflare R2 ────────────────────────────────────────────────────────────
const r2 = new S3Client({
  region: "auto",
  endpoint: process.env.R2_ENDPOINT,
  credentials: {
    accessKeyId: process.env.R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.R2_SECRET_ACCESS_KEY,
  },
});
const R2_BUCKET = process.env.R2_BUCKET || "tcgvault";
const R2_PUBLIC_URL = (process.env.R2_PUBLIC_URL || "").replace(/\/$/, "");

async function uploadToR2(buffer, key, contentType) {
  await r2.send(new PutObjectCommand({
    Bucket: R2_BUCKET,
    Key: key,
    Body: buffer,
    ContentType: contentType,
  }));
  return `${R2_PUBLIC_URL}/${key}`;
}

async function deleteFromR2(storedUrl) {
  if (!storedUrl || !storedUrl.startsWith("https://")) return;
  const key = storedUrl.replace(R2_PUBLIC_URL + "/", "");
  if (!key || key === storedUrl) return;
  try {
    await r2.send(new DeleteObjectCommand({ Bucket: R2_BUCKET, Key: key }));
  } catch (_) {}
}

const imageUploadFilter = (req, file, cb) => {
  if (file.mimetype.startsWith('image/')) cb(null, true);
  else cb(new Error('Only image files are allowed'));
};

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
});
const profilePictureUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: imageUploadFilter,
});
const listLogoUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 3 * 1024 * 1024 },
  fileFilter: imageUploadFilter,
});
const postImageUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: imageUploadFilter,
});
const SCAN_FEEDBACK_FILE = path.join(__dirname, "scan-feedback.jsonl");
const SEARCH_CACHE_TTL_MS = 30 * 1000;
const SEARCH_CACHE_MAX_ENTRIES = 400;
const searchCardCache = new Map();
const TCGPLAYER_API_BASE = "https://api.tcgplayer.com";
const TCGPLAYER_CATEGORY_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const TCGPLAYER_PRICE_CACHE_TTL_MS = 10 * 60 * 1000;

let tcgplayerTokenCache = { accessToken: "", expiresAt: 0 };
let tcgplayerCategoryCache = { categories: [], expiresAt: 0 };
const tcgplayerPriceCache = new Map();

function getSearchCache(key) {
  const entry = searchCardCache.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    searchCardCache.delete(key);
    return null;
  }
  return entry.value;
}

function setSearchCache(key, value) {
  searchCardCache.set(key, {
    value,
    expiresAt: Date.now() + SEARCH_CACHE_TTL_MS,
  });
  if (searchCardCache.size > SEARCH_CACHE_MAX_ENTRIES) {
    const firstKey = searchCardCache.keys().next().value;
    if (firstKey) searchCardCache.delete(firstKey);
  }
}

function normalizeTcgText(value = "") {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

async function getTcgplayerToken() {
  if (tcgplayerTokenCache.accessToken && tcgplayerTokenCache.expiresAt > Date.now() + 5000) {
    return tcgplayerTokenCache.accessToken;
  }

  const publicKey = String(process.env.TCGPLAYER_PUBLIC_KEY || "").trim();
  const privateKey = String(process.env.TCGPLAYER_PRIVATE_KEY || "").trim();
  if (!publicKey || !privateKey) {
    throw new Error("TCGplayer API keys are not configured.");
  }

  const body = new URLSearchParams({
    grant_type: "client_credentials",
    client_id: publicKey,
    client_secret: privateKey,
  });

  const res = await fetch(`${TCGPLAYER_API_BASE}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`TCGplayer token request failed (${res.status}): ${text || res.statusText}`);
  }

  const data = await res.json();
  const accessToken = String(data?.access_token || "").trim();
  const expiresIn = Math.max(30, Number(data?.expires_in) || 3600);
  if (!accessToken) {
    throw new Error("TCGplayer token response missing access_token.");
  }

  tcgplayerTokenCache = {
    accessToken,
    expiresAt: Date.now() + (expiresIn - 10) * 1000,
  };
  return accessToken;
}

async function getTcgplayerCategories(token) {
  if (tcgplayerCategoryCache.categories.length && tcgplayerCategoryCache.expiresAt > Date.now()) {
    return tcgplayerCategoryCache.categories;
  }

  const res = await fetch(`${TCGPLAYER_API_BASE}/catalog/categories?sortOrder=categoryId`, {
    headers: { Authorization: `bearer ${token}` },
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`TCGplayer categories request failed (${res.status}): ${text || res.statusText}`);
  }

  const data = await res.json();
  const categories = Array.isArray(data?.results) ? data.results : [];
  tcgplayerCategoryCache = {
    categories,
    expiresAt: Date.now() + TCGPLAYER_CATEGORY_CACHE_TTL_MS,
  };
  return categories;
}

function matchTcgplayerCategory(categories, game) {
  const gameKey = String(game || "MTG").trim();
  const aliases = {
    MTG: ["magic", "magic the gathering"],
    "Pokémon": ["pokemon"],
    "Yu-Gi-Oh!": ["yugioh", "yu gi oh"],
    Lorcana: ["lorcana"],
    "One Piece": ["one piece"],
    Riftbound: ["riftbound"],
  }[gameKey] || [normalizeTcgText(gameKey)];

  const normalizedAliases = aliases.map(normalizeTcgText).filter(Boolean);
  for (const category of categories || []) {
    const name = normalizeTcgText(category?.name || "");
    if (!name) continue;
    if (normalizedAliases.some((alias) => name.includes(alias) || alias.includes(name))) {
      return category;
    }
  }
  return null;
}

function getTcgplayerPriceCache(cacheKey) {
  const entry = tcgplayerPriceCache.get(cacheKey);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    tcgplayerPriceCache.delete(cacheKey);
    return null;
  }
  return entry.value;
}

function setTcgplayerPriceCache(cacheKey, value) {
  tcgplayerPriceCache.set(cacheKey, {
    value,
    expiresAt: Date.now() + TCGPLAYER_PRICE_CACHE_TTL_MS,
  });
  if (tcgplayerPriceCache.size > 300) {
    const firstKey = tcgplayerPriceCache.keys().next().value;
    if (firstKey) tcgplayerPriceCache.delete(firstKey);
  }
}

async function findTcgplayerMarketPrice({ q = "", game = "MTG", setCode = "", number = "" }) {
  const searchText = String(q || "").trim();
  if (!searchText) throw new Error("Missing query text.");

  const cacheKey = `${normalizeTcgText(searchText)}|${String(game)}|${String(setCode)}|${String(number)}`;
  const cached = getTcgplayerPriceCache(cacheKey);
  if (cached) return cached;

  const token = await getTcgplayerToken();
  const categories = await getTcgplayerCategories(token);
  const category = matchTcgplayerCategory(categories, game);
  if (!category?.categoryId) {
    throw new Error(`TCGplayer category not found for game ${game}.`);
  }

  const productRes = await fetch(
    `${TCGPLAYER_API_BASE}/catalog/products?categoryId=${encodeURIComponent(String(category.categoryId))}&productName=${encodeURIComponent(searchText)}&limit=12&offset=0&getExtendedFields=true`,
    { headers: { Authorization: `bearer ${token}` } }
  );
  if (!productRes.ok) {
    const text = await productRes.text().catch(() => "");
    throw new Error(`TCGplayer product search failed (${productRes.status}): ${text || productRes.statusText}`);
  }

  const productData = await productRes.json();
  const products = Array.isArray(productData?.results) ? productData.results : [];
  if (!products.length) {
    throw new Error("No TCGplayer products matched this card.");
  }

  const normalizedQuery = normalizeTcgText(searchText);
  const topProducts = [...products]
    .sort((a, b) => {
      const aName = normalizeTcgText(a?.name || "");
      const bName = normalizeTcgText(b?.name || "");
      const aExact = aName === normalizedQuery ? 2 : aName.includes(normalizedQuery) ? 1 : 0;
      const bExact = bName === normalizedQuery ? 2 : bName.includes(normalizedQuery) ? 1 : 0;
      if (aExact !== bExact) return bExact - aExact;
      return Number(a?.productId || 0) - Number(b?.productId || 0);
    })
    .slice(0, 6);

  const pricingIds = topProducts.map((p) => p?.productId).filter(Boolean).join(",");
  if (!pricingIds) {
    throw new Error("No TCGplayer product IDs available for pricing.");
  }

  const pricingRes = await fetch(`${TCGPLAYER_API_BASE}/pricing/product/${encodeURIComponent(pricingIds)}`, {
    headers: { Authorization: `bearer ${token}` },
  });
  if (!pricingRes.ok) {
    const text = await pricingRes.text().catch(() => "");
    throw new Error(`TCGplayer pricing failed (${pricingRes.status}): ${text || pricingRes.statusText}`);
  }

  const pricingData = await pricingRes.json();
  const pricingRows = Array.isArray(pricingData?.results) ? pricingData.results : [];
  const pricingByProduct = new Map();
  for (const row of pricingRows) {
    const productId = Number(row?.productId || 0);
    if (!productId) continue;
    if (!pricingByProduct.has(productId)) pricingByProduct.set(productId, []);
    pricingByProduct.get(productId).push(row);
  }

  let bestProduct = null;
  let bestPrice = null;

  for (const product of topProducts) {
    const rows = pricingByProduct.get(Number(product.productId)) || [];
    const bestRow = rows
      .map((row) => ({
        row,
        price: Number(row?.marketPrice ?? row?.midPrice ?? row?.lowPrice ?? 0),
      }))
      .filter((item) => Number.isFinite(item.price) && item.price > 0)
      .sort((a, b) => b.price - a.price)[0];

    if (bestRow) {
      bestProduct = product;
      bestPrice = bestRow;
      break;
    }
  }

  if (!bestProduct || !bestPrice) {
    throw new Error("TCGplayer returned no market pricing for this card.");
  }

  const value = {
    success: true,
    source: "tcgplayer",
    currency: "USD",
    marketPrice: Number(bestPrice.row?.marketPrice ?? bestPrice.price),
    midPrice: Number(bestPrice.row?.midPrice ?? 0) || null,
    lowPrice: Number(bestPrice.row?.lowPrice ?? 0) || null,
    productId: Number(bestProduct.productId),
    productName: String(bestProduct.name || searchText),
    game: String(game || "MTG"),
    categoryId: Number(category.categoryId),
    categoryName: String(category.name || ""),
  };

  setTcgplayerPriceCache(cacheKey, value);
  return value;
}

// ─── MongoDB Schemas ──────────────────────────────────────────────────────────
const cardSchema = new mongoose.Schema(
  {
    name:      { type: String, required: true, trim: true },
    set:       { type: String, trim: true, default: "" },
    setCode:   { type: String, default: "" },
    game:      { type: String, default: "MTG" },
    quantity:  { type: Number, default: 1, min: 1 },
    condition: { type: String, enum: ["MI","NM","EX","GO","LP","PL","PO"], default: "MI" },
    language:  { type: String, default: "EN" },
    foil:      { type: Boolean, default: false },
    notes:     { type: String, default: "" },
    list:      { type: String, required: true },
    listId:    { type: String, required: true },
    userId:    { type: String, required: true },
    imageUrl:  { type: String, default: "" },
    apiId:     { type: String, default: "" },
    typeLine:  { type: String, default: "" },
    rarity:    { type: String, default: "" },
    description: { type: String, default: "" },
    // Wishlist-only
    priority:  { type: String, enum: ["high","medium","low"], default: "medium" },
    maxPrice:  { type: Number, default: null },
    // Grading
    graded:          { type: Boolean, default: false },
    grade:           { type: String, default: "" },
    gradingCompany:  { type: String, default: "" },
  },
  { timestamps: true }
);

const userSchema = new mongoose.Schema({
  userId:         { type: String, required: true, unique: true, index: true },
  nickname:       { type: String, default: "" },
  nicknameLower:  { type: String, default: "", index: true },
  profilePicture: { type: String, default: "" },
}, { timestamps: true });

const listSchema = new mongoose.Schema({
  userId:     { type: String, required: true, index: true },
  listId:     { type: String, required: true },
  name:       { type: String, default: "" },
  isPrivate:  { type: Boolean, default: false },
  isWishlist: { type: Boolean, default: false },
  logoUrl:    { type: String, default: "" },
}, { timestamps: true });
listSchema.index({ userId: 1, listId: 1 }, { unique: true });

const friendRequestSchema = new mongoose.Schema({
  fromUserId: { type: String, required: true, index: true },
  toUserId:   { type: String, required: true, index: true },
  status:     { type: String, enum: ["pending","accepted","declined","cancelled"], default: "pending" },
}, { timestamps: true });
friendRequestSchema.index({ fromUserId: 1, toUserId: 1, status: 1 });

const friendSchema = new mongoose.Schema({
  userA: { type: String, required: true, index: true },
  userB: { type: String, required: true, index: true },
}, { timestamps: true });
friendSchema.index({ userA: 1, userB: 1 }, { unique: true });

const postSchema = new mongoose.Schema({
  userId:     { type: String, required: true, index: true },
  text:       { type: String, default: "", maxlength: 4000 },
  imageUrl:   { type: String, default: "" },
  cardRef:    {
    apiId:    { type: String, default: "" },
    name:     { type: String, default: "" },
    imageUrl: { type: String, default: "" },
    set:      { type: String, default: "" },
    game:     { type: String, default: "" },
  },
  likes:      { type: [String], default: [] },
  reports:    { type: [String], default: [] },
  reportDetails: [{
    userId:    { type: String, required: true },
    reason:    { type: String, default: '' },
    notes:     { type: String, default: '', maxlength: 500 },
    createdAt: { type: Date, default: Date.now },
  }],
  comments:   [{
    userId:      { type: String, required: true },
    // text is required only while the comment is not soft-deleted; we scrub
    // it to '' on delete and keep the original in `originalText` for undo.
    text:        { type: String, default: '', maxlength: 1000 },
    createdAt:   { type: Date, default: Date.now },
    deleted:     { type: Boolean, default: false },
    deletedBy:   { type: String, enum: ['', 'commenter', 'author'], default: '' },
    deletedAt:   { type: Date, default: null },
    originalText:{ type: String, default: '' },
  }],
}, { timestamps: true });
postSchema.index({ userId: 1, createdAt: -1 });

const CONVENTION_REGIONS = [
  "North America",
  "Europe",
  "Asia",
  "Oceania",
];
const conventionSchema = new mongoose.Schema({
  userId:    { type: String, required: true, index: true },
  title:     { type: String, required: true, maxlength: 200 },
  location:  { type: String, default: "", maxlength: 300 },
  region:    { type: String, enum: CONVENTION_REGIONS, default: "Other", index: true },
  startDate: { type: Date, required: true },
  endDate:   { type: Date, default: null },
  url:       { type: String, default: "", maxlength: 500 },
  notes:     { type: String, default: "", maxlength: 2000 },
  attendees: { type: [String], default: [] },
}, { timestamps: true });
conventionSchema.index({ startDate: 1 });
conventionSchema.index({ region: 1, startDate: 1 });

const shareSchema = new mongoose.Schema({
  code:         { type: String, required: true, unique: true, uppercase: true },
  list:         { type: String, default: '' },
  listId:       { type: String, default: '' },
  userId:       { type: String, default: '' },
  type:         { type: String, enum: ['snapshot', 'live', 'profile'], default: 'snapshot' },
  cards:        [Object],
  privateLists: { type: [String], default: [] },
  nickname:     { type: String, default: '' },
  profilePicture: { type: String, default: '' },
  createdAt:    { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 },
});

const linkCodeSchema = new mongoose.Schema({
  code:      { type: String, required: true, unique: true, uppercase: true },
  userId:    { type: String, required: true, index: true },
  expiresAt: { type: Date, required: true },
  used:      { type: Boolean, default: false },
});
linkCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

// ── Persisted notification inbox ─────────────────────────────────────────────
const notificationSchema = new mongoose.Schema({
  userId:    { type: String, required: true, index: true },
  type:      { type: String, required: true },   // friend_request|friend_accepted|new_post|new_comment|app_update|convention_update
  read:      { type: Boolean, default: false },
  data:      { type: Object, default: {} },
}, { timestamps: true });
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, read: 1 });

// ── App-level update announcements ───────────────────────────────────────────
const appUpdateSchema = new mongoose.Schema({
  version:   { type: String, required: true },
  title:     { type: String, required: true, maxlength: 200 },
  body:      { type: String, default: "", maxlength: 2000 },
  notify:    { type: Boolean, default: true },   // push to users?
  authorId:  { type: String, default: "" },
}, { timestamps: true });

// ── Collection value snapshots ────────────────────────────────────────────────
const collectionSnapshotSchema = new mongoose.Schema({
  userId:      { type: String, required: true, index: true },
  // 'collection' = non-wishlist cards, 'wishlist' = wishlist-only, 'list' = a specific list
  listType:    { type: String, enum: ['collection', 'wishlist', 'list'], default: 'collection' },
  listId:      { type: String, default: '' },  // only set when listType === 'list'
  totalUSD:    { type: Number, default: 0 },
  totalEUR:    { type: Number, default: 0 },
  perGame:     { type: Object, default: {} }, // { MTG: { usd: n }, "Pokémon": { eur: n }, ... }
  cardCount:   { type: Number, default: 0 },
  pricedCount: { type: Number, default: 0 },
}, { timestamps: true });
collectionSnapshotSchema.index({ userId: 1, createdAt: -1 });
collectionSnapshotSchema.index({ userId: 1, listType: 1, listId: 1, createdAt: -1 });

// ── Per-user notification preferences ────────────────────────────────────────
const notifPrefsSchema = new mongoose.Schema({
  userId:          { type: String, required: true, unique: true, index: true },
  friendRequest:   { type: Boolean, default: true },
  friendAccepted:  { type: Boolean, default: true },
  newPost:         { type: Boolean, default: true },
  newComment:      { type: Boolean, default: true },
  appUpdate:       { type: Boolean, default: true },
  conventionUpdate:{ type: Boolean, default: true },
  followedUsers:   { type: [String], default: [] },   // extra users to get new-post notifs for
  followedConventions: { type: [String], default: [] },
});

// ── Post impression tracking (for feed ranking) ───────────────────────────────
// One document per (userId, postId). We bump `count` and `lastSeenAt` each
// time the user sees the post in their feed. A TTL index expires rows after
// 30 days so the collection can't grow unbounded.
const impressionSchema = new mongoose.Schema({
  userId:     { type: String, required: true, index: true },
  postId:     { type: String, required: true, index: true },
  count:      { type: Number, default: 1 },
  lastSeenAt: { type: Date,   default: Date.now },
}, { timestamps: true });
impressionSchema.index({ userId: 1, postId: 1 }, { unique: true });
impressionSchema.index({ lastSeenAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

// ── Feed interaction events (for per-user weight tuning) ──────────────────────
// Lightweight event log used to learn which kinds of posts each user engages
// with (images vs text, followed vs strangers, etc.). TTL'd after 60 days.
const feedEventSchema = new mongoose.Schema({
  userId: { type: String, required: true, index: true },
  postId: { type: String, required: true },
  kind:   { type: String, required: true }, // 'like' | 'comment' | 'cardClick' | 'expand'
  // Snapshot of the post features at event time so aggregation is cheap.
  hasImage:  { type: Boolean, default: false },
  hasCard:   { type: Boolean, default: false },
  game:      { type: String,  default: "" },
  authorId:  { type: String,  default: "" },
  createdAt: { type: Date,    default: Date.now, index: true },
});
feedEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 60 });

// ── CardImageHash — pHash index ───────────────────────────────────────────────
// Stores a 64-bit dHash (difference hash) per card image. Used to verify and
// repair cross-locale print pairings: two prints whose images hash within
// Hamming distance 6 share the same artwork and are almost certainly the same
// print. Computed offline by `npm run enrich:phash`; never in the hot path.
const cardImageHashSchema = new mongoose.Schema({
  game:       { type: String, required: true },
  apiId:      { type: String, required: true }, // EN anchor ID (no @LANG suffix)
  imageUrl:   { type: String },
  dhash:      { type: String },                  // 16-char hex
  hashSize:   { type: Number, default: 8 },
  computedAt: { type: Date,   default: Date.now },
});
cardImageHashSchema.index({ game: 1, apiId: 1 }, { unique: true });
cardImageHashSchema.index({ dhash: 1 });

// ── Two named Mongoose connections ───────────────────────────────────────────
// coreConn   → MONGODB_URI        (Card, List, Share, User, LinkCode)
// socialConn → MONGODB_URI_SOCIAL (Post, Friend, FriendRequest, Convention,
//                                   Notification, NotifPrefs, AppUpdate)
const coreConn   = mongoose.createConnection();
const socialConn = mongoose.createConnection();

const Card               = coreConn.model("Card",               cardSchema);
const Share              = coreConn.model("Share",              shareSchema);
const User               = coreConn.model("User",              userSchema);
const ListModel          = coreConn.model("List",              listSchema);
const LinkCode           = coreConn.model("LinkCode",          linkCodeSchema);
const CollectionSnapshot = coreConn.model("CollectionSnapshot", collectionSnapshotSchema);
const CardImageHash      = coreConn.model("CardImageHash",     cardImageHashSchema);

const FriendRequest = socialConn.model("FriendRequest", friendRequestSchema);
const Friend        = socialConn.model("Friend",        friendSchema);
const Post          = socialConn.model("Post",          postSchema);
const Convention    = socialConn.model("Convention",    conventionSchema);
const Notification  = socialConn.model("Notification",  notificationSchema);
const AppUpdate     = socialConn.model("AppUpdate",     appUpdateSchema);
const NotifPrefs    = socialConn.model("NotifPrefs",    notifPrefsSchema);
const Impression    = socialConn.model("Impression",    impressionSchema);
const FeedEvent     = socialConn.model("FeedEvent",     feedEventSchema);

// ── Notification helper ───────────────────────────────────────────────────────
async function pushNotification(userId, type, data = {}) {
  try {
    if (!userId) return;
    // Check user prefs before creating
    const prefs = await NotifPrefs.findOne({ userId }).lean();
    const prefKey = {
      friend_request:    "friendRequest",
      friend_accepted:   "friendAccepted",
      new_post:          "newPost",
      new_comment:       "newComment",
      app_update:        "appUpdate",
      convention_update: "conventionUpdate",
    }[type];
    if (prefKey && prefs && prefs[prefKey] === false) return;
    await Notification.create({ userId, type, data });
  } catch {}
}

function sortPair(a, b) {
  return String(a) < String(b) ? [String(a), String(b)] : [String(b), String(a)];
}
async function areFriends(userA, userB) {
  if (!userA || !userB || userA === userB) return false;
  const [a, b] = sortPair(userA, userB);
  const f = await Friend.findOne({ userA: a, userB: b }).lean();
  return !!f;
}

async function listFriendIds(userId) {
  if (!userId) return [];
  const rows = await Friend.find({ $or: [{ userA: userId }, { userB: userId }] }).lean();
  return rows.map(r => (r.userA === userId ? r.userB : r.userA));
}

async function attachAuthors(posts) {
  const postIds = posts.map(p => p.userId);
  const commentIds = posts.flatMap(p => (p.comments || []).map(c => c.userId));
  const ids = Array.from(new Set([...postIds, ...commentIds]));
  const users = await User.find({ userId: { $in: ids } }).lean();
  const byId = new Map(users.map(u => [u.userId, u]));
  return posts.map(p => {
    const u = byId.get(p.userId);
    return {
      ...p,
      author: u
        ? { userId: u.userId, nickname: u.nickname || "", profilePicture: u.profilePicture || "" }
        : { userId: p.userId, nickname: "", profilePicture: "" },
      comments: (p.comments || []).map(c => {
        const cu = byId.get(c.userId);
        // never leak the pre-deletion text to clients
        const { originalText, ...safe } = c;
        return { ...safe, authorNickname: cu?.nickname || "" };
      }),
    };
  });
}

// ─── MongoDB Connection ───────────────────────────────────────────────────────
async function connectDB() {
  try {
    const isDev = process.env.NODE_ENV === "development";
    const coreUri   = (isDev ? process.env.MONGODB_URI_DEV        : process.env.MONGODB_URI)        || "mongodb://localhost:27017/tcg-vault";
    const socialUri = (isDev ? process.env.MONGODB_URI_DEV_SOCIAL : process.env.MONGODB_URI_SOCIAL) || coreUri;
    if (isDev) console.log("⚙️  Using development databases");

    await Promise.all([
      coreConn.openUri(coreUri),
      socialConn.openUri(socialUri),
    ]);

    console.log("✓ MongoDB core connected");
    console.log("✓ MongoDB social connected");
    startChangeStream();
  } catch (err) {
    console.error("✗ MongoDB connection failed:", err.message);
    process.exit(1);
  }
}

// ─── Change Streams ───────────────────────────────────────────────────────────
function startChangeStream() {
  const cs = Card.watch([], { fullDocument: "updateLookup" });
  cs.on("change", ({ operationType, fullDocument, documentKey }) => {
    if (operationType === "insert")
      io.emit("card:created", fullDocument);
    else if (operationType === "update" || operationType === "replace")
      io.emit("card:updated", fullDocument);
    else if (operationType === "delete")
      io.emit("card:deleted", { _id: documentKey._id.toString() });
  });
  cs.on("error", (err) => {
    console.warn("Change stream error:", err.message);
    setTimeout(startChangeStream, 5000);
  });
  console.log("✓ Change stream active");
}

// ─── Card Search Proxy ────────────────────────────────────────────────────────
// All TCG APIs are proxied through our server to avoid CORS issues and to
// normalise different response shapes into one consistent format:
//   { apiId, name, set, setCode, game, language, imageUrl, typeLine, rarity, marketPrice }
//
// Supported games / APIs:
//   MTG       → Scryfall          (api.scryfall.com)         — no key needed
//   Pokémon   → TCGdex             (api.tcgdex.net/v2/en)     — no key needed
//   Yu-Gi-Oh! → YGOProDeck        (db.ygoprodeck.com)        — no key needed
//   Lorcana   → lorcana-api.com                              — no key needed
//   Riftbound → Riftcodex         (api.riftcodex.com)        — no key needed
//   One Piece → OPTCG API         (optcgapi.com)             — no key needed

async function searchCardsByGame(q, game = "MTG") {
  if (!String(q || "").trim()) return [];
  try {
    let results = [];

    // ── MTG — Scryfall ────────────────────────────────────────────────────────
    // `include_multilingual=true` pulls foreign-language prints (ja/ko/zhs/de/fr/es/it/pt/ru),
    // `unique=prints` keeps each language print as a distinct result.
    if (game === "MTG") {
      const r = await fetch(
        `https://api.scryfall.com/cards/search?q=${encodeURIComponent(q)}&include_multilingual=true&unique=prints`
      );
      if (r.ok) {
        const data = await r.json();
        results = (data.data || []).slice(0, 40).map((c) => normalizeCardItem({
          apiId: c.id,
          oracleId: c.oracle_id,
          name: c.printed_name || c.name,
          englishName: c.name,
          set: c.set_name,
          setCode: String(c.set || "").toUpperCase(),
          number: c.collector_number,
          language: c.lang || "en",
          prices: c.prices,
          image_uris: c.image_uris,
          card_faces: c.card_faces,
          type_line: c.type_line,
          rarity: c.rarity,
          oracle_text: c.oracle_text,
          cardmarketUrl: buildCardmarketUrl(game, c.set_name, c.name),
        }, game, String(c.lang || "en").toUpperCase()));
      }
    }

    // ── Pokémon — TCGdex (api.tcgdex.net/v2/en) ────────────────────────────
    else if (game === "Pokémon") {
      const rawQuery = String(q || "").trim();

      // Paginate through TCGdex to collect all brief matches (max 300 guard).
      const PAGE_SIZE = 100;
      const MAX_BRIEFS = 300;
      let briefs = [];
      let page = 1;
      while (briefs.length < MAX_BRIEFS) {
        const r = await fetch(
          `https://api.tcgdex.net/v2/en/cards?name=${encodeURIComponent(rawQuery)}&pagination:itemsPerPage=${PAGE_SIZE}&pagination:page=${page}`
        );
        if (!r.ok) break;
        const pageData = await r.json();
        const pageCards = Array.isArray(pageData) ? pageData : [];
        briefs = briefs.concat(pageCards);
        if (pageCards.length < PAGE_SIZE) break; // last page
        page++;
      }

      // CJK bootstrap: if the EN name search returned nothing but the query
      // contains non-Latin characters (Japanese / Korean / Chinese), probe the
      // native locales by name to discover matching dexIds, then re-seed the
      // EN briefs by dexId so the full cross-locale flow below still runs.
      const isCjk = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff66-\uff9f]/.test(rawQuery);
      if (briefs.length === 0 && isCjk) {
        const nativeLocales = ["ja", "ko", "zh-tw"];
        const dexIdSet = new Set();
        const nativeBriefLists = await Promise.all(
          nativeLocales.map((loc) =>
            fetch(`https://api.tcgdex.net/v2/${loc}/cards?name=${encodeURIComponent(rawQuery)}&pagination:itemsPerPage=50`)
              .then((r) => (r.ok ? r.json() : []))
              .catch(() => [])
          )
        );
        // Native brief payloads don't include dexId, so enrich a few hits per
        // locale to pull dexIds.
        const probeTasks = [];
        for (let i = 0; i < nativeLocales.length; i++) {
          const loc = nativeLocales[i];
          const list = Array.isArray(nativeBriefLists[i]) ? nativeBriefLists[i].slice(0, 10) : [];
          for (const b of list) {
            probeTasks.push(
              fetch(`https://api.tcgdex.net/v2/${loc}/cards/${encodeURIComponent(b.id)}`)
                .then((r) => (r.ok ? r.json() : null))
                .catch(() => null)
            );
          }
        }
        const probed = await Promise.all(probeTasks);
        for (const c of probed) {
          const d = Array.isArray(c?.dexId) ? c.dexId[0] : null;
          if (d) dexIdSet.add(d);
        }
        // Re-seed EN briefs by dexId so the rest of the pipeline works.
        if (dexIdSet.size) {
          const enByDex = await Promise.all(
            Array.from(dexIdSet).map((d) =>
              fetch(`https://api.tcgdex.net/v2/en/cards?dexId.0=${encodeURIComponent(d)}&pagination:itemsPerPage=100`)
                .then((r) => (r.ok ? r.json() : []))
                .catch(() => [])
            )
          );
          briefs = enByDex.flat().filter(Boolean);
        }
        console.log(`[search] Pokémon CJK bootstrap q="${rawQuery}" dexIds=${dexIdSet.size} reseeded-briefs=${briefs.length}`);
      }

      // Enrich briefs in batches of 15 to avoid overwhelming TCGdex.
      const BATCH = 15;
      const fullCards = [];
      for (let i = 0; i < briefs.length; i += BATCH) {
        const batch = briefs.slice(i, i + BATCH);
        const enriched = await Promise.all(
          batch.map((b) =>
            fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(b.id)}`)
              .then((r2) => (r2.ok ? r2.json() : b))
              .catch(() => b)
          )
        );
        fullCards.push(...enriched);
      }

      results = fullCards.map((c) =>
        normalizeCardItem({
          id: c.id,
          name: c.name,
          set: c.set?.name,
          setCode: c.set?.id || (typeof c.id === "string" ? c.id.split("-").slice(0, -1).join("-") : ""),
          imageUrl: c.image ? `${c.image}/high.webp` : "",
          types: c.types,
          rarity: c.rarity,
          localId: c.localId,
          flavorText: c.description,
        }, game, "EN")
      );

      // ── Foreign-language variants ────────────────────────────────────────
      // TCGdex gives each locale its own set/card ID scheme:
      //   • EU locales (de/fr/it/es/pt/nl) reuse EN set IDs → fetching
      //     `/ja/cards/{EN-id}` works for DE/FR but 404s for JP/KO/ZH.
      //   • JP, KO, ZH-TW use completely different set IDs and native-script
      //     card names. For these, we query by Pokédex number (dexId.0=N),
      //     which works cross-language.
      //   • Korean data is effectively empty on TCGdex as of now (kept anyway
      //     so it lights up if they fill it in later).
      const ID_ALIGNED_LOCALES = [
        { locale: "de",    lang: "DE" },
        { locale: "fr",    lang: "FR" },
        { locale: "it",    lang: "IT" },
        { locale: "es",    lang: "ES" },
        { locale: "pt",    lang: "PT" },
      ];
      const DEX_ID_LOCALES = [
        { locale: "ja",    lang: "JP" },
        { locale: "ko",    lang: "KO" },
        { locale: "zh-tw", lang: "ZH" },
      ];
      const TOP_N = Math.min(fullCards.length, 10);
      const foreignTasks = [];

      // 1) Same-ID lookups in EU locales (top N EN hits).
      for (let i = 0; i < TOP_N; i++) {
        const base = fullCards[i];
        if (!base?.id) continue;
        for (const { locale, lang } of ID_ALIGNED_LOCALES) {
          foreignTasks.push(
            fetch(`https://api.tcgdex.net/v2/${locale}/cards/${encodeURIComponent(base.id)}`)
              .then((r2) => (r2.ok ? r2.json() : null))
              .then((c) => {
                if (!c || !c.name) return null;
                return normalizeCardItem({
                  id: `${c.id}@${lang}`,
                  name: c.name,
                  englishName: base.name,
                  set: c.set?.name || base.set?.name,
                  setCode: c.set?.id || base.set?.id || "",
                  imageUrl: c.image ? `${c.image}/high.webp` : "",
                  types: c.types,
                  rarity: c.rarity,
                  localId: c.localId,
                  flavorText: c.description,
                }, game, lang);
              })
              .catch(() => null)
          );
        }
      }

      // 2) JP / KO / ZH-TW: look up by Pokédex number (cross-language key).
      // Collect unique dexIds from the top EN hits, with an English name for
      // each so the UI can still group & filter by the original query.
      const dexMap = new Map(); // dexId → { englishName, baseId }
      for (let i = 0; i < TOP_N; i++) {
        const base = fullCards[i];
        const dexId = Array.isArray(base?.dexId) ? base.dexId[0] : null;
        if (!dexId || dexMap.has(dexId)) continue;
        dexMap.set(dexId, { englishName: base.name, baseId: base.id });
      }
      // Build anchor maps so JP/KO/ZH prints can be mapped to their EN
      // counterpart. TCGdex uses different set/card IDs per locale for these,
      // so we pair cards by stable signals. The dex number alone is NOT
      // enough (it only identifies the Pokémon, not the specific print), and
      // localId alone is NOT enough either (collector numbers collide across
      // set generations, e.g. EN basep-24 vs JP PMCG2-024 — same dex, same
      // localId, completely different cards).
      //
      // Anchor rules (in order of strictness):
      //   1. Illustrator + localId both match EN → definitely same print.
      //   2. Illustrator matches a unique EN print for this dex → same
      //      artwork, so same card conceptually.
      //   3. localId matches a unique EN print for this dex that also shares
      //      hp + stage → same mechanical card in same set era.
      // If none hit, leave the JP/KO/ZH card with its native ID (unpaired
      // but still displayed so the user sees it exists).
      const normLocal = (v) => String(v || "").replace(/^0+/, "").toLowerCase();
      const compactIllust = (v) => String(v || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const enByDex = new Map(); // dex → EN cards for that Pokémon
      const enByIdCache = new Map(); // en card id → enriched card (de-dupe across pair fetches)
      const addToEnByDex = (en) => {
        const dex = Array.isArray(en?.dexId) ? en.dexId[0] : null;
        if (!dex || !en?.id) return;
        if (enByIdCache.has(en.id)) return;
        enByIdCache.set(en.id, en);
        if (!enByDex.has(dex)) enByDex.set(dex, []);
        enByDex.get(dex).push(en);
      };
      for (const en of fullCards) addToEnByDex(en);

      // Paired-set enrichment: when a JP/KO/ZH card sits in a set whose EN
      // counterpart isn't in our name-search pool (e.g. the user searched
      // "Pikachu" and TCGdex returned ~200 briefs, but Crown Zenith Galarian
      // Gallery cards like swsh12.5gg-GG30 weren't all ranked in), fetch EN
      // cards from the paired set + dexId on demand and merge them into
      // enByDex so findAnchor can see them. Cached per (enSet, dex) tuple.
      const pairFetchCache = new Map(); // "enSet|dex" → Promise<void>
      const ensurePairedEn = (dex, jpSetId) => {
        if (!dex || !jpSetId) return Promise.resolve();
        const enSets = getEnSetsForJp(jpSetId);
        if (!enSets.length) return Promise.resolve();
        const tasks = enSets.map((enSet) => {
          const key = `${enSet}|${dex}`;
          if (pairFetchCache.has(key)) return pairFetchCache.get(key);
          const p = (async () => {
            try {
              const r = await fetch(
                `https://api.tcgdex.net/v2/en/cards?set.id=${encodeURIComponent(enSet)}&dexId.0=${encodeURIComponent(dex)}&pagination:itemsPerPage=30`
              );
              if (!r.ok) return;
              const briefs = await r.json();
              if (!Array.isArray(briefs) || !briefs.length) return;
              const enriched = await Promise.all(
                briefs.slice(0, 30).map((b) =>
                  fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(b.id)}`)
                    .then((rr) => (rr.ok ? rr.json() : b))
                    .catch(() => b)
                )
              );
              for (const en of enriched) addToEnByDex(en);
            } catch { /* swallow — anchor falls back to heuristics */ }
          })();
          pairFetchCache.set(key, p);
          return p;
        });
        return Promise.all(tasks);
      };

      const findAnchor = (c) => {
        const cDex = Array.isArray(c?.dexId) ? c.dexId[0] : null;
        if (!cDex) return null;
        const allCandidates = enByDex.get(cDex) || [];
        if (!allCandidates.length) return null;
        // Prefer candidates from the paired EN set when the JP set has a
        // known counterpart. Falls back to the full pool if no paired hit.
        const pairedSets = getEnSetsForJp(c?.set?.id);
        const pairedPool = pairedSets.length
          ? allCandidates.filter((en) => pairedSets.includes(en?.set?.id))
          : [];
        const candidates = pairedPool.length ? pairedPool : allCandidates;
        const cIllust = compactIllust(c.illustrator);
        const cLoc = normLocal(c.localId);
        // Main-TCG prints are marked legal for standard or expanded at some
        // point; Pokémon TCG Pocket prints (A1/A1a/A2…) are legal:false for
        // both. Use this to separate main-TCG EN candidates from Pocket ones
        // so we don't pair a main-TCG JP card with a Pocket EN card that
        // happens to share illustrator + localId (e.g. JP SV2a-025 and EN
        // A1a-025 are both Naoyo Kimura at localId 025, but only sv03.5-025
        // is the real cross-locale mate).
        const isFormatMatch = (en) => {
          const cLegal = !!(c?.legal?.standard || c?.legal?.expanded);
          const eLegal = !!(en?.legal?.standard || en?.legal?.expanded);
          return cLegal === eLegal;
        };
        const preferFormat = (list) => {
          if (list.length <= 1) return list;
          const fmt = list.filter(isFormatMatch);
          return fmt.length ? fmt : list;
        };
        // 1. illustrator + localId both match
        if (cIllust && cLoc) {
          const hits = preferFormat(
            candidates.filter(
              (en) => compactIllust(en.illustrator) === cIllust && normLocal(en.localId) === cLoc
            )
          );
          if (hits.length === 1) return hits[0];
          if (hits.length > 1) return hits[0];
        }
        // 2. illustrator matches exactly one EN print (after format filter)
        if (cIllust) {
          const byIllust = preferFormat(candidates.filter((en) => compactIllust(en.illustrator) === cIllust));
          if (byIllust.length === 1) return byIllust[0];
        }
        // 3. localId + hp + stage all match exactly one EN print
        if (cLoc && c?.hp && c?.stage) {
          const stageLower = String(c.stage).toLowerCase();
          const byLocFp = preferFormat(
            candidates.filter(
              (en) =>
                normLocal(en.localId) === cLoc &&
                en.hp === c.hp &&
                String(en.stage || "").toLowerCase() === stageLower
            )
          );
          if (byLocFp.length === 1) return byLocFp[0];
        }
        // 4. Paired-pool relaxed: within a known JP↔EN set pair, the pool
        // is already narrowed to same-dex + same-era cards, so hp+stage
        // alone is enough when localId doesn't line up (JP CR/SAR numbering
        // vs EN GG subseries, e.g. S12a-205 → swsh12.5-GG30). Illustrator
        // data is often missing on EN SWSH-era TCGdex records, so we can't
        // rely on the illustrator rules here.
        if (pairedPool.length && c?.hp && c?.stage) {
          const stageLower = String(c.stage).toLowerCase();
          const byHpStage = candidates.filter(
            (en) => en.hp === c.hp && String(en.stage || "").toLowerCase() === stageLower
          );
          if (byHpStage.length === 1) return byHpStage[0];
        }
        // (Rule 5 — pHash: async, not run inline; see /api/card-phash/similar)
        return null;
      };

      for (const [dexId, meta] of dexMap) {
        for (const { locale, lang } of DEX_ID_LOCALES) {
          foreignTasks.push(
            fetch(`https://api.tcgdex.net/v2/${locale}/cards?dexId.0=${encodeURIComponent(dexId)}&pagination:itemsPerPage=60`)
              .then((r2) => (r2.ok ? r2.json() : null))
              .then(async (briefs) => {
                if (!Array.isArray(briefs) || !briefs.length) return [];
                const slice = briefs.slice(0, 30);
                const enriched = await Promise.all(
                  slice.map((b) =>
                    fetch(`https://api.tcgdex.net/v2/${locale}/cards/${encodeURIComponent(b.id)}`)
                      .then((rr) => (rr.ok ? rr.json() : b))
                      .catch(() => b)
                  )
                );
                // Ensure EN cards from paired sets are in enByDex before we
                // resolve anchors. Dedup per (enSet, dex) via pairFetchCache.
                await Promise.all(
                  enriched.map((c) => ensurePairedEn(dexId, c?.set?.id))
                );
                return enriched.map((c) => {
                  const enMatch = findAnchor(c);
                  const anchorId = enMatch?.id || c.id;
                  return normalizeCardItem({
                    id: `${anchorId}@${lang}`,
                    name: c.name,
                    englishName: enMatch?.name || meta.englishName,
                    set: enMatch?.set?.name || c.set?.name,
                    setCode: enMatch?.set?.id || c.set?.id || "",
                    imageUrl: c.image ? `${c.image}/high.webp` : "",
                    types: c.types,
                    rarity: c.rarity,
                    localId: c.localId,
                    flavorText: c.description,
                    // Pass the EN anchor so normalizeCardItem can derive printKey.
                    _enAnchor: enMatch,
                  }, game, lang);
                });
              })
              .catch(() => [])
          );
        }
      }

      if (foreignTasks.length) {
        const foreignResults = (await Promise.all(foreignTasks)).flat().filter(Boolean);
        results = results.concat(foreignResults);
      }

      const noImage = results.filter((c) => !c.imageUrl).length;
      console.log(`[search] Pokémon TCGdex q="${rawQuery}" pages=${page} briefs=${briefs.length} enriched=${fullCards.length} results=${results.length} no-image=${noImage}`);
    }

    // ── Yu-Gi-Oh! — YGOProDeck ───────────────────────────────────────────────
    else if (game === "Yu-Gi-Oh!") {
      const r = await fetch(
        `https://db.ygoprodeck.com/api/v7/cardinfo.php?fname=${encodeURIComponent(q)}`
      );
      if (r.ok) {
        const data = await r.json();
        results = (data.data || []).map((c) => {
          const printing = normalizeYgoPrinting(c) || {};
          return normalizeCardItem({
            id: String(c.id),
            // YGO: konami_id / password is the cross-locale oracle key.
            // set_code + set_number gives the print-level key.
            konami_id: c.misc_info?.[0]?.konami_id || c.id,
            password: c.id,
            oracleId: String(c.misc_info?.[0]?.konami_id || c.id),
            name: c.name,
            set: printing.set_name,
            setCode: printing.set_code,
            number: printing.set_number,
            card_prices: c.card_prices,
            imageUrl: c.card_images?.[0]?.image_url_small || c.card_images?.[0]?.image_url || "",
            type: c.type,
            rarity: printing.set_rarity,
            desc: c.desc,
          }, game, "EN");
        });
      }
    }

    // ── Lorcana — lorcana-api.com ─────────────────────────────────────────────
    else if (game === "Lorcana") {
      const r = await fetch(
        `https://api.lorcana-api.com/cards/fetch?search=${encodeURIComponent(q)}`
      );
      if (r.ok) {
        const data  = await r.json();
        const cards = Array.isArray(data) ? data : data.cards || [];
        results = cards.slice(0, 20).map((c) => normalizeCardItem({
          id: String(c.Set_Num || c.id || ""),
          Name: c.Name,
          Set_Name: c.Set_Name,
          Set_ID: c.Set_ID,
          prices: c.prices,
          price: c.price,
          Image: c.Image,
          Type: c.Type,
          Rarity: c.Rarity,
          description: c.Text,
          text: c.text,
          abilities: c.abilities,
          cardmarketUrl: buildCardmarketUrl(game, c.Set_Name, c.Name),
        }, game, "EN"));
      }
    }

    // ── Riftbound — api.riftcodex.com ─────────────────────────────────────────
    else if (game === "Riftbound") {
      const r = await fetch(`https://api.riftcodex.com/cards?name=${encodeURIComponent(q)}`);
      if (r.ok) {
        const data = await r.json();
        const cards = (data.items || []).slice(0, 20);
        results = cards.map((c) => normalizeCardItem({
          id: c.id,
          name: c.name,
          set: c.set?.label,
          setCode: c.set?.set_id,
          market_price: c.market_price,
          price: c.price,
          imageUrl: c.media?.image_url,
          typeLine: c.classification?.type,
          rarity: c.classification?.rarity,
          description: c.text || c.rules_text || c.description,
          cardmarketUrl: buildRiftboundCardmarketUrl(c),
        }, game, "EN"));
      }
    }

    // ── One Piece — optcgapi.com ───────────────────────────────────────────────
    else if (game === "One Piece") {
      const query = String(q || "").trim();
      const queryNorm = normalizeScoreText(query);
      const queryTokens = queryNorm.split(" ").filter(Boolean);
      const compactText = (value = "") => String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
      const queryCompact = compactText(query);
      const setHintMatch = queryCompact.match(/(op|st|eb|prb)\d{1,3}/);
      const setHintToken = setHintMatch ? setHintMatch[0] : "";
      const fallbackNameQuery = queryTokens
        .filter((token) => !setHintToken || !setHintToken.includes(compactText(token)))
        .join(" ")
        .trim();

      const endpoints = [
        `https://www.optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(query)}`,
        `https://optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(query)}`,
        `https://optcgapi.com/api/cards?name=${encodeURIComponent(query)}`,
        `https://www.optcgapi.com/api/cards?name=${encodeURIComponent(query)}`,
        `https://optcgapi.com/api/cards?search=${encodeURIComponent(query)}`,
        `https://www.optcgapi.com/api/cards?search=${encodeURIComponent(query)}`,
        `https://optcgapi.com/api/cards?card_name=${encodeURIComponent(query)}`,
        `https://www.optcgapi.com/api/cards?card_name=${encodeURIComponent(query)}`,
      ];

      const deduped = new Map();
      const addNormalizedCard = (c) => {
        const normalized = normalizeCardItem({
          id: c.id,
          card_id: c.card_id,
          name: c.name,
          card_name: c.card_name,
          set: c.set,
          setName: c.setName,
          set_name: c.set_name,
          set_id: c.set_id,
          setId: c.setId,
          image_url: c.image_url,
          imageUrl: c.imageUrl,
          card_image: c.card_image,
          price: c.price,
          prices: c.prices,
          market_price: c.market_price,
          inventory_price: c.inventory_price,
          tcgplayer: c.tcgplayer,
          cardmarket: c.cardmarket,
          cardmarketUrl: buildOptcgCardmarketUrl(c),
          card_type: c.card_type,
          type: c.type,
          rarity: c.rarity,
          description: c.description,
          card_text: c.card_text,
          effect: c.effect,
          text: c.text,
          card_effect: c.card_effect,
        }, game, "EN");

        if (setHintToken) {
          const setCompact = compactText(`${normalized.set || ""} ${normalized.setCode || ""}`);
          if (!setCompact.includes(setHintToken)) return;
        }

        const key = String(normalized.apiId || `${normalized.name}-${normalized.setCode}`);
        if (!deduped.has(key)) deduped.set(key, normalized);
      };

      for (const url of endpoints) {
        const r = await fetch(url);
        if (!r.ok) continue;

        const data = await r.json();
        const cards = Array.isArray(data)
          ? data
          : (data.data || data.cards || data.items || data.results || []);

        for (const c of cards || []) {
          addNormalizedCard(c);
        }

        if (deduped.size >= 60) break;
      }

      // Fallback for combined card+set queries that some endpoints treat as strict card-name only.
      if (!deduped.size && setHintToken && fallbackNameQuery) {
        const fallbackEndpoints = [
          `https://www.optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(fallbackNameQuery)}`,
          `https://optcgapi.com/api/sets/filtered/?card_name=${encodeURIComponent(fallbackNameQuery)}`,
        ];

        for (const url of fallbackEndpoints) {
          const r = await fetch(url);
          if (!r.ok) continue;
          const data = await r.json();
          const cards = Array.isArray(data)
            ? data
            : (data.data || data.cards || data.items || data.results || []);

          for (const c of cards || []) addNormalizedCard(c);
          if (deduped.size >= 60) break;
        }
      }

      results = Array.from(deduped.values());
    }

    // ── Games without a public API — return empty, manual entry still works ───
    else {
      return res.json([]);
    }

    return results;
  } catch (err) {
    throw err;
  }
}

function extractScanQueries(ocrText = "") {
  const STOP_WORDS = new Set([
    "the", "and", "for", "card", "cards", "deck", "your", "with", "from", "this", "that",
    "damage", "attack", "turn", "when", "you", "target", "creature", "player", "opponent",
  ]);

  const lines = String(ocrText || "")
    .split(/\r?\n/)
    .map((line) => line.replace(/[^\p{L}\p{N}'\- /]+/gu, " ").trim())
    .filter(Boolean);

  const candidates = lines
    .map((line) => {
      const words = line.split(/\s+/).filter(Boolean);
      const usefulWords = words.filter((w) => {
        const lw = w.toLowerCase();
        return lw.length > 1 && !STOP_WORDS.has(lw);
      });
      const cleaned = usefulWords.join(" ").trim();
      const alphaChars = (cleaned.match(/\p{L}/gu) || []).length;
      const digitChars = (cleaned.match(/\p{N}/gu) || []).length;
      const score = alphaChars - digitChars * 0.35;
      return { cleaned, score };
    })
    .filter((item) => item.cleaned.length >= 3)
    .sort((a, b) => b.score - a.score)
    .map((item) => item.cleaned);

  return [...new Set(candidates)].slice(0, 6);
}

function extractPokemonHints(ocrText = "") {
  const text = String(ocrText || "").toLowerCase();
  const setCodeMatches = text.match(/\b([a-z]{2,5}\d[a-z0-9]{0,2})\b/g) || [];
  const numberMatches = text.match(/\b(\d{1,3}\s*\/\s*\d{1,3})\b/g) || [];
  const normalizedSetCodes = [...new Set(setCodeMatches.map((value) => value.replace(/\s+/g, "").trim()))].slice(0, 4);
  const normalizedNumbers = [...new Set(numberMatches.map((value) => value.replace(/\s+/g, "")))].slice(0, 6);
  return { setCodes: normalizedSetCodes, numbers: normalizedNumbers };
}

// Strip diacritics so "Dandan" matches "Dandân", "Lim-Dul" matches "Lim-Dûl", etc.
const stripDiacritics = (s) =>
  String(s || "").normalize("NFD").replace(/\p{M}/gu, "");

function normalizeScoreText(value = "") {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function compactScoreText(value = "") {
  return stripDiacritics(value)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
}

function tokenSimilarity(a = "", b = "") {
  const na = normalizeScoreText(a);
  const nb = normalizeScoreText(b);
  if (!na || !nb) return 0;

  if (na === nb) return 1;
  if (na.includes(nb) || nb.includes(na)) return 0.92;

  const sa = new Set(na.split(" ").filter(Boolean));
  const sb = new Set(nb.split(" ").filter(Boolean));
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const token of sa) if (sb.has(token)) inter += 1;
  return inter / Math.max(sa.size, sb.size);
}

function scoreCandidate(card, { queries = [], hints = { setCodes: [], numbers: [] }, game = "MTG" } = {}) {
  const name = String(card?.name || "");
  const setCode = String(card?.setCode || "").toLowerCase();
  const number = String(card?.number || "").toLowerCase().replace(/\s+/g, "");

  let nameScore = 0;
  for (const q of queries) {
    nameScore = Math.max(nameScore, tokenSimilarity(name, q));
  }

  let bonus = 0;
  const reason = [];

  if (game === "Pokémon") {
    if (hints.setCodes?.some((value) => String(value).toLowerCase() === setCode)) {
      bonus += 0.18;
      reason.push("set");
    }
    if (hints.numbers?.some((value) => {
      const v = String(value).toLowerCase();
      if (v === number) return true;
      const left = v.split("/")[0] || "";
      return !!left && left === number;
    })) {
      bonus += 0.24;
      reason.push("number");
    }
  }

  const confidence = Math.max(0.01, Math.min(0.99, (nameScore * 0.78) + bonus));
  return {
    confidence,
    confidencePct: Math.round(confidence * 100),
    confidenceReason: reason.join("+") || "name",
  };
}

function scoreSearchCardResult(card, query = "") {
  const q = String(query || "").trim();
  if (!q) return 0;

  const qNorm = normalizeScoreText(q);
  const qCompact = compactScoreText(q);
  const cardName = String(card?.name || "");
  const englishName = String(card?.englishName || "");
  const setName = String(card?.set || "");
  const setCode = String(card?.setCode || "");
  const combined = `${cardName} ${englishName} ${setName} ${setCode}`.trim();
  const combinedNorm = normalizeScoreText(combined);
  const combinedCompact = compactScoreText(combined);

  let score = 0;
  score = Math.max(score, tokenSimilarity(cardName, q) * 1.0);
  if (englishName) score = Math.max(score, tokenSimilarity(englishName, q) * 1.0);
  score = Math.max(score, tokenSimilarity(setName, q) * 0.92);
  score = Math.max(score, tokenSimilarity(combined, q) * 1.08);

  if (combinedNorm.includes(qNorm)) score += 0.18;
  if (normalizeScoreText(cardName).startsWith(qNorm)) score += 0.12;
  if (englishName && normalizeScoreText(englishName).startsWith(qNorm)) score += 0.12;

  const qTokens = qNorm.split(" ").filter(Boolean);
  if (qTokens.length) {
    const overlap = qTokens.filter((token) => combinedNorm.includes(token)).length;
    score += (overlap / qTokens.length) * 0.25;

    const compactTokens = qTokens.map((token) => compactScoreText(token)).filter(Boolean);
    if (compactTokens.length) {
      const compactOverlap = compactTokens.filter((token) => combinedCompact.includes(token)).length;
      score += (compactOverlap / compactTokens.length) * 0.2;
    }
  }

  if (qCompact && combinedCompact.includes(qCompact)) score += 0.14;

  return score;
}

function isStrongSearchCardMatch(card, query = "", score = 0) {
  const qNorm = normalizeScoreText(query);
  const qCompact = compactScoreText(query);
  if (!qNorm) return false;

  const nameNorm = normalizeScoreText(card?.name || "");
  const englishNameNorm = normalizeScoreText(card?.englishName || "");
  const setNorm = normalizeScoreText(card?.set || "");
  const setCodeNorm = normalizeScoreText(card?.setCode || "");
  const combinedNorm = `${nameNorm} ${englishNameNorm} ${setNorm} ${setCodeNorm}`.trim();
  const combinedCompact = compactScoreText(`${card?.name || ""} ${card?.englishName || ""} ${card?.set || ""} ${card?.setCode || ""}`);

  // Direct substring match — always pass, no score gate
  if (
    nameNorm.includes(qNorm)
    || englishNameNorm.includes(qNorm)
    || setNorm.includes(qNorm)
    || setCodeNorm === qNorm
    || (qCompact && combinedCompact.includes(qCompact))
  ) return true;

  const tokens = qNorm.split(" ").filter((token) => token.length >= 2);
  const nameOverlap = tokens.filter((token) => nameNorm.includes(token) || englishNameNorm.includes(token)).length;
  const combinedOverlap = tokens.filter((token) => combinedNorm.includes(token)).length;
  const compactTokens = tokens.map((token) => compactScoreText(token)).filter(Boolean);
  const compactOverlap = compactTokens.filter((token) => combinedCompact.includes(token)).length;

  // Multi-token queries (e.g. "pikachu base") should include card-name evidence
  // so set-only matches from unrelated games don't leak into results.
  if (tokens.length >= 2) {
    if (nameOverlap === 0) return false;
    if ((combinedOverlap >= 2 || compactOverlap >= 2) && score >= 0.28) return true;
    return score >= 0.68 && nameOverlap >= 1;
  }

  if (tokens.length === 1 && combinedOverlap >= 1 && score >= 0.42) return true;

  return score >= 0.55;
}

async function appendScanFeedback(payload) {
  const entry = `${JSON.stringify(payload)}\n`;
  await fs.appendFile(SCAN_FEEDBACK_FILE, entry, "utf8");
}

// ─── Gemini Vision card extraction ──────────────────────────────────────────
const GEMINI_MODEL = process.env.GEMINI_SCAN_MODEL || "gemini-2.0-flash";
const GEMINI_API_URL = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent`;
const VISION_PROMPT = [
  "You are an expert trading card identifier.",
  "The image may contain one or more TCG cards (Magic: The Gathering, Pokémon, Yu-Gi-Oh!, Lorcana, Riftbound, One Piece, etc.).",
  "Cards may be in ANY language (English, Japanese, Korean, Chinese, French, German, Spanish, Italian, Portuguese, etc.).",
  "Set codes (e.g. OP01-001, ST04-003, PH-001) are always printed in Latin characters regardless of language — prioritise finding them.",
  "",
  "Identify EVERY card that is at least partially visible. Return ONLY a valid JSON array (no prose, no markdown fences).",
  "Each element must be an object with the shape:",
  '{"name":"<card name in English if known, else as printed>","code":"<set code like OP01-001 or empty string>","game":"<One Piece|MTG|Pokémon|Yu-Gi-Oh!|Lorcana|Riftbound|Other>","language":"<EN|JP|KO|ZH|FR|DE|ES|IT|PT|Other>","confidence":"<high|medium|low>"}',
  "",
  "If you can only read one field, still include the object with empty strings for missing fields. Never omit the JSON array wrapper.",
].join("\n");

function detectImageMediaType(buffer, fallback) {
  if (!buffer || buffer.length < 4) return fallback || "image/jpeg";
  const b0 = buffer[0], b1 = buffer[1], b2 = buffer[2], b3 = buffer[3];
  if (b0 === 0x89 && b1 === 0x50 && b2 === 0x4e && b3 === 0x47) return "image/png";
  if (b0 === 0xff && b1 === 0xd8 && b2 === 0xff) return "image/jpeg";
  if (b0 === 0x47 && b1 === 0x49 && b2 === 0x46) return "image/gif";
  if (buffer.length >= 12 && buffer.slice(0, 4).toString() === "RIFF" && buffer.slice(8, 12).toString() === "WEBP") return "image/webp";
  const mt = String(fallback || "").toLowerCase();
  if (mt.startsWith("image/")) return mt;
  return "image/jpeg";
}

function parseVisionExtractions(text) {
  if (!text) return [];
  let trimmed = String(text).trim();
  // Strip ```json fences if the model added them.
  trimmed = trimmed.replace(/^```(?:json)?\s*/i, "").replace(/\s*```\s*$/i, "").trim();

  // Try to parse a full JSON array first.
  const arrayStart = trimmed.indexOf("[");
  const arrayEnd = trimmed.lastIndexOf("]");
  if (arrayStart !== -1 && arrayEnd > arrayStart) {
    const slice = trimmed.slice(arrayStart, arrayEnd + 1);
    try {
      const arr = JSON.parse(slice);
      if (Array.isArray(arr)) return arr.map(normalizeExtraction).filter(Boolean);
    } catch { /* fall through to recovery */ }
  }

  // Fallback: extract every complete {...} object we can find.
  const recovered = [];
  const re = /\{[^{}]*\}/g;
  let match;
  while ((match = re.exec(trimmed))) {
    try {
      const obj = JSON.parse(match[0]);
      const norm = normalizeExtraction(obj);
      if (norm) recovered.push(norm);
    } catch { /* skip */ }
  }
  return recovered;
}

function normalizeExtraction(raw) {
  if (!raw || typeof raw !== "object") return null;
  const name = String(raw.name || "").trim();
  const code = String(raw.code || raw.setCode || "").trim();
  if (!name && !code) return null;
  return {
    name,
    code,
    game: String(raw.game || "").trim(),
    language: String(raw.language || "").trim().toUpperCase(),
    confidence: String(raw.confidence || "").trim().toLowerCase(),
  };
}

function normalizeGameName(value) {
  const g = String(value || "").trim().toLowerCase();
  if (!g) return "";
  if (g.includes("one piece") || g === "optcg") return "One Piece";
  if (g.includes("pokemon") || g.includes("pokémon")) return "Pokémon";
  if (g.includes("yu-gi") || g.includes("yugioh")) return "Yu-Gi-Oh!";
  if (g.includes("magic") || g === "mtg") return "MTG";
  if (g.includes("lorcana")) return "Lorcana";
  if (g.includes("riftbound")) return "Riftbound";
  return "";
}

function buildVisionQueries(extracted) {
  const queries = [];
  const seen = new Set();
  const push = (q) => {
    const v = String(q || "").trim();
    if (!v) return;
    const key = v.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    queries.push(v);
  };
  if (extracted?.code) push(extracted.code);
  if (extracted?.name) push(extracted.name);
  if (extracted?.name && extracted?.code) push(`${extracted.name} ${extracted.code}`);
  return queries;
}

function scoreVisionCandidate(card, extracted) {
  const cardName = String(card?.name || "").toLowerCase();
  const cardCode = String(card?.setCode || card?.collectorNumber || card?.apiId || "").toLowerCase();
  const exName = String(extracted?.name || "").toLowerCase();
  const exCode = String(extracted?.code || "").toLowerCase();
  let score = 0;

  if (exCode && cardCode.includes(exCode)) score += 0.65;
  else if (exCode && cardCode && cardCode.replace(/[^a-z0-9]/g, "").includes(exCode.replace(/[^a-z0-9]/g, ""))) score += 0.5;

  if (exName && cardName === exName) score += 0.45;
  else if (exName && cardName.includes(exName)) score += 0.3;
  else if (exName) {
    const tokens = exName.split(/\s+/).filter(Boolean);
    const hits = tokens.filter((t) => cardName.includes(t)).length;
    if (tokens.length) score += 0.25 * (hits / tokens.length);
  }

  const preferredGame = normalizeGameName(extracted?.game);
  if (preferredGame && card?.game === preferredGame) score += 0.1;

  score = Math.max(0, Math.min(1, score));
  return { confidence: score, confidencePct: Math.round(score * 100) };
}

async function extractCardsWithGemini({ apiKey, base64Image, mediaType, hintedGame }) {
  const hintLine = hintedGame ? `\nHint: the user expects the game "${hintedGame}" — use this only as a tiebreaker.` : "";
  const payload = {
    contents: [{
      parts: [
        { inline_data: { mime_type: mediaType, data: base64Image } },
        { text: VISION_PROMPT + hintLine },
      ],
    }],
    generationConfig: { maxOutputTokens: 4096, temperature: 0 },
  };

  const url = `${GEMINI_API_URL}?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!res.ok) {
    const body = await res.text().catch(() => "");
    if (res.status === 429) {
      throw new Error("Scanner is temporarily rate-limited (free tier: 15 req/min). Please wait a moment and try again.");
    }
    if (res.status === 401 || res.status === 403) {
      throw new Error("Gemini API key is invalid or expired. Please update GEMINI_API_KEY in .env.");
    }
    throw new Error(`Gemini API ${res.status}: ${body.slice(0, 300)}`);
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts
    ?.filter(p => p.text)
    .map(p => p.text)
    .join("\n") || "";
  return parseVisionExtractions(text);
}

async function resolvePokemonByHints({ setCodes = [], numbers = [], lang = "EN" }) {
  if (!setCodes.length || !numbers.length) return [];

  const locale = getTcgdexLocale(lang);
  const results = [];
  const seen = new Set();

  for (const setCode of setCodes) {
    let r = await fetch(`https://api.tcgdex.net/v2/${locale}/sets/${encodeURIComponent(setCode)}`);
    let imageLanguage = String(lang || "EN").toUpperCase();
    if (!r.ok && locale !== "en") {
      r = await fetch(`https://api.tcgdex.net/v2/en/sets/${encodeURIComponent(setCode)}`);
      if (r.ok) imageLanguage = "EN";
    }
    if (!r.ok) continue;

    const data = await r.json();
    const cards = Array.isArray(data?.cards) ? data.cards : [];
    for (const c of cards) {
      const normalized = normalizeCardItem({
        id: c.id,
        name: c.name,
        set: c.set?.name,
        setCode: c.set?.id,
        tcgplayer: c.tcgplayer,
        cardmarket: c.cardmarket,
        imageUrl: c.image ? `${c.image}/high.webp` : "",
        types: c.types,
        rarity: c.rarity,
        localId: c.localId,
        flavorText: c.flavorText,
        attacks: c.attacks,
      }, "Pokémon", imageLanguage, {
        setCode,
        setName: c.set?.name || "",
        requestedLanguage: String(lang || "EN").toUpperCase(),
        imageLanguage,
      });

      const cardNumber = String(normalized.number || "").replace(/\s+/g, "").toLowerCase();
      const fullNumber = numbers.some((value) => cardNumber === value.toLowerCase());
      const partialNumber = numbers.some((value) => {
        const leftSide = String(value).split("/")[0] || "";
        return leftSide && cardNumber === leftSide;
      });

      if (!fullNumber && !partialNumber) continue;

      const key = String(normalized.apiId || `${normalized.name}-${normalized.setCode}`);
      if (seen.has(key)) continue;
      seen.add(key);
      results.push(normalized);
      if (results.length >= 12) return results;
    }
  }

  return results;
}

app.get("/api/search-card", async (req, res) => {
  const { q = "", game = "MTG", allGames = "false", limit = "", offset = "" } = req.query;
  if (!q.trim()) return res.json([]);

  // Pagination:
  //   • limit: how many cards the client wants in this page (default 120, cap 2000).
  //   • offset: which index to start from (default 0).
  //   • paginated: whether the response should be the envelope {results,total,offset,limit,hasMore}
  //     or the legacy bare array. Triggered by the presence of `limit` or `offset`.
  const parsedLimit = Number(limit);
  const parsedOffset = Math.max(0, Number(offset) || 0);
  const wantsPagination = String(limit) !== "" || String(offset) !== "";
  const pageLimit = wantsPagination
    ? Math.max(1, Math.min(2000, Number.isFinite(parsedLimit) && parsedLimit > 0 ? parsedLimit : 120))
    : Infinity;
  const allGamesEnabled = String(allGames).toLowerCase() === "true";
  // Cache key does NOT depend on offset/limit — we cache the full ranked list
  // so subsequent page requests for the same query are instant.
  const cacheKey = `${String(q).trim().toLowerCase()}|${String(game)}|${allGamesEnabled ? "all" : "single"}|full`;

  const sendPage = (fullList) => {
    if (!wantsPagination) return res.json(fullList);
    const slice = fullList.slice(parsedOffset, parsedOffset + pageLimit);
    return res.json({
      results: slice,
      total: fullList.length,
      offset: parsedOffset,
      limit: pageLimit,
      hasMore: parsedOffset + slice.length < fullList.length,
    });
  };

  const cached = getSearchCache(cacheKey);
  if (cached) {
    console.log(`[search] cache hit q="${q}" game=${allGamesEnabled ? "all" : game} total=${cached.length} offset=${parsedOffset} limit=${wantsPagination ? pageLimit : "all"}`);
    return sendPage(cached);
  }

  try {
    if (allGamesEnabled) {
      const gamesToSearch = ["MTG", "Pokémon", "Yu-Gi-Oh!", "Lorcana", "Riftbound", "One Piece"];
      const merged = new Map();

      const settledResults = await Promise.allSettled(gamesToSearch.map((g) => searchCardsByGame(q, g)));
      settledResults.forEach((state, idx) => {
        if (state.status !== "fulfilled") return;
        const g = gamesToSearch[idx];
        for (const card of state.value || []) {
          const key = String(card?.apiId || `${card?.name}-${card?.setCode}-${card?.game || g}`);
          if (!merged.has(key)) merged.set(key, card);
        }
      });

      const isCjkQueryAll = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff66-\uff9f]/.test(String(q));
      const scoredAll = Array.from(merged.values())
        .map((card) => ({ card, score: scoreSearchCardResult(card, q) }));
      const strongAll = scoredAll
        .filter((item) => isCjkQueryAll || isStrongSearchCardMatch(item.card, q, item.score))
        .sort((a, b) => b.score - a.score);

      // Language-diversity pass (operates on the full ranked list): move up to
      // PER_LANG_RESERVE_ALL of each non-EN language's best cards into the
      // first `reserveWindow` slots so early pages always show variety.
      const PER_LANG_RESERVE_ALL = 12;
      const reserveWindow = Math.min(120, strongAll.length);
      const headAll = strongAll.slice(0, reserveWindow);
      const tailAll = strongAll.slice(reserveWindow);
      const pickedAll = new Set(headAll.map((it) => it.card.apiId));
      const langCountsAll = {};
      for (const it of headAll) {
        const L = String(it.card.language || "EN").toUpperCase();
        langCountsAll[L] = (langCountsAll[L] || 0) + 1;
      }
      const byLangAll = new Map();
      for (const it of strongAll) {
        const L = String(it.card.language || "EN").toUpperCase();
        if (L === "EN") continue;
        if (!byLangAll.has(L)) byLangAll.set(L, []);
        byLangAll.get(L).push(it);
      }
      const promotionsAll = [];
      for (const [L, items] of byLangAll) {
        const have = langCountsAll[L] || 0;
        const need = Math.max(0, PER_LANG_RESERVE_ALL - have);
        if (!need) continue;
        let added = 0;
        for (const it of items) {
          if (pickedAll.has(it.card.apiId)) continue;
          promotionsAll.push(it);
          pickedAll.add(it.card.apiId);
          added++;
          if (added >= need) break;
        }
      }
      // Trim the tail of headAll so total size stays the same after promotion.
      const keepAll = Math.max(0, reserveWindow - promotionsAll.length);
      const rankedHead = headAll.slice(0, keepAll).concat(promotionsAll);
      // Items evicted from the top-120 head to make room for promotions must
      // be preserved in the tail so they're not silently dropped from results.
      const evictedHeadAll = headAll.slice(keepAll);
      const headIds = new Set(rankedHead.map((it) => it.card.apiId));
      const tailAllWithEvicted = evictedHeadAll.concat(tailAll);
      const rankedTail = tailAllWithEvicted.filter((it) => !headIds.has(it.card.apiId));
      const ranked = rankedHead.concat(rankedTail).map((it) => it.card);

      if (ranked.length > 0) setSearchCache(cacheKey, ranked);
      console.log(`[search] all-games q="${q}" total=${ranked.length} promoted=${promotionsAll.length}`);
      return sendPage(ranked);
    }
    const results = await searchCardsByGame(q, game);
    const isCjkQuery = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af\uff66-\uff9f]/.test(String(q));
    const scored = (results || []).map((card) => ({ card, score: scoreSearchCardResult(card, q) }));
    const strong = scored
      .filter((item) => isCjkQuery || isStrongSearchCardMatch(item.card, q, item.score))
      .sort((a, b) => b.score - a.score);

    // Language-diversity pass (see all-games branch for rationale). Operates
    // on the full ranked list so cached pagination slices get the same order.
    const PER_LANG_RESERVE = 12;
    const reserveWin = Math.min(120, strong.length);
    const head = strong.slice(0, reserveWin);
    const tail = strong.slice(reserveWin);
    const picked = new Set(head.map((it) => it.card.apiId));
    const langCounts = {};
    for (const it of head) {
      const L = String(it.card.language || "EN").toUpperCase();
      langCounts[L] = (langCounts[L] || 0) + 1;
    }
    const byLang = new Map();
    for (const it of strong) {
      const L = String(it.card.language || "EN").toUpperCase();
      if (L === "EN") continue;
      if (!byLang.has(L)) byLang.set(L, []);
      byLang.get(L).push(it);
    }
    const promotions = [];
    for (const [L, items] of byLang) {
      const have = langCounts[L] || 0;
      const need = Math.max(0, PER_LANG_RESERVE - have);
      if (!need) continue;
      let added = 0;
      for (const it of items) {
        if (picked.has(it.card.apiId)) continue;
        promotions.push(it);
        picked.add(it.card.apiId);
        added++;
        if (added >= need) break;
      }
    }
    const keep = Math.max(0, reserveWin - promotions.length);
    const rankedHeadSingle = head.slice(0, keep).concat(promotions);
    // Items evicted from the top-120 head to make room for promotions must be
    // preserved — push them to the front of the tail so they still show up
    // (just after the language-diversity block) instead of being dropped.
    const evictedHead = head.slice(keep);
    const headIdsSingle = new Set(rankedHeadSingle.map((it) => it.card.apiId));
    const tailWithEvicted = evictedHead.concat(tail);
    const rankedTailSingle = tailWithEvicted.filter((it) => !headIdsSingle.has(it.card.apiId));
    const ranked = rankedHeadSingle.concat(rankedTailSingle).map((it) => it.card);

    if (ranked.length > 0) setSearchCache(cacheKey, ranked);
    console.log(`[search] q="${q}" game=${game} raw=${results.length} total=${ranked.length} promoted=${promotions.length}`);
    return sendPage(ranked);
  } catch (err) {
    console.error(`[search] error q="${q}" game=${game}:`, err.message);
    res.status(502).json({ error: "Card search failed", detail: err.message });
  }
});

app.post("/api/scan-card", upload.single("image"), async (req, res) => {
  const { game = "", lang = "EN" } = req.body || {};
  if (!req.file?.buffer) {
    return res.status(400).json({ error: "Missing image file" });
  }

  // ── MOCK MODE ── remove this block to re-enable real Gemini scanning ──────
  {
    const mockCard = {
      apiId: "scryfall-b0faa7f2-b547-42c4-a810-839da50dadfe",
      name: "Black Lotus",
      set: "Alpha",
      setCode: "LEA",
      game: "MTG",
      rarity: "rare",
      typeLine: "Artifact",
      imageUrl: "https://cards.scryfall.io/large/front/b/0/b0faa7f2-b547-42c4-a810-839da50dadfe.jpg",
      description: "{T}, Sacrifice Black Lotus: Add three mana of any one color.",
      condition: "NM",
      language: "EN",
      foil: false,
      confidence: 0.99,
      confidencePct: 99,
    };
    const mockCard2 = {
      apiId: "scryfall-5f8287b1-5bb6-4baf-95cc-d27c7b8f4315",
      name: "Black Lotus",
      set: "Beta",
      setCode: "LEB",
      game: "MTG",
      rarity: "rare",
      typeLine: "Artifact",
      imageUrl: "https://cards.scryfall.io/large/front/5/f/5f8287b1-5bb6-4baf-95cc-d27c7b8f4315.jpg",
      description: "{T}, Sacrifice Black Lotus: Add three mana of any one color.",
      condition: "NM",
      language: "EN",
      foil: false,
      confidence: 0.85,
      confidencePct: 85,
    };
    const detection = {
      extracted: { name: "Black Lotus", game: "MTG", set: "Alpha", code: "LEA", language: "EN" },
      queries: ["Black Lotus"],
      matches: [mockCard, mockCard2],
      bestConfidence: mockCard.confidence,
      bestConfidencePct: mockCard.confidencePct,
    };
    return res.json({
      source: "vision",
      detections: [detection],
      game: "MTG",
      queryUsed: "Black Lotus",
      queries: ["Black Lotus"],
      matches: [mockCard, mockCard2],
      bestConfidence: mockCard.confidence,
      bestConfidencePct: mockCard.confidencePct,
      ocrText: "",
    });
  }
  // ── END MOCK MODE ──────────────────────────────────────────────────────────

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    return res.status(503).json({
      error: "Vision scanner not configured",
      detail: "GEMINI_API_KEY is not set on the server.",
    });
  }

  try {
    const mediaType = detectImageMediaType(req.file.buffer, req.file.mimetype);
    const base64Image = req.file.buffer.toString("base64");

    const extractions = await extractCardsWithGemini({
      apiKey,
      base64Image,
      mediaType,
      hintedGame: game || "",
    });

    const langUpper = String(lang || "EN").toUpperCase();
    const gamesToSearch = ["MTG", "Pokémon", "Yu-Gi-Oh!", "Lorcana", "Riftbound", "One Piece"];

    const detections = await Promise.all(
      extractions.map(async (extracted) => {
        const queries = buildVisionQueries(extracted);
        const mergedMap = new Map();
        const preferredGame = normalizeGameName(extracted.game) || game || "";
        const orderedGames = preferredGame
          ? [preferredGame, ...gamesToSearch.filter((g) => g !== preferredGame)]
          : gamesToSearch;

        for (const q of queries) {
          for (const g of orderedGames) {
            let result;
            try { result = await searchCardsByGame(q, g); } catch { result = []; }
            for (const card of result || []) {
              const key = String(card?.apiId || `${card?.name}-${card?.setCode}-${card?.game}`);
              const score = scoreVisionCandidate(card, extracted);
              const enriched = { ...card, ...score };
              const existing = mergedMap.get(key);
              if (!existing || enriched.confidence > existing.confidence) {
                mergedMap.set(key, enriched);
              }
            }
            if (mergedMap.size >= 12) break;
          }
          if (mergedMap.size >= 12) break;
        }

        const ranked = Array.from(mergedMap.values())
          .sort((a, b) => b.confidence - a.confidence)
          .slice(0, 12);

        return {
          extracted,
          queries,
          matches: ranked,
          bestConfidence: ranked[0]?.confidence || 0,
          bestConfidencePct: ranked[0]?.confidencePct || 0,
        };
      })
    );

    // Flatten first detection's matches for backward compatibility.
    const primary = detections[0] || { matches: [], queries: [] };

    res.json({
      source: "vision",
      detections,
      // Back-compat fields (first detection):
      game: detections[0]?.extracted?.game || game || "all",
      queryUsed: primary.queries?.[0] || "",
      queries: primary.queries || [],
      matches: primary.matches,
      bestConfidence: primary.bestConfidence || 0,
      bestConfidencePct: primary.bestConfidencePct || 0,
      ocrText: "",
    });
  } catch (err) {
    console.error(`[scan] error game=${game} lang=${lang}:`, err.message);
    res.status(500).json({ error: "Card scan failed", detail: err.message });
  }
});

app.post("/api/broken-link", async (req, res) => {
  try {
    const {
      game = "",
      cardName = "",
      setCode = "",
      cardmarketUrl = "",
      userId = "",
    } = req.body || {};

    const entry = JSON.stringify({
      type: "broken-cardmarket-link",
      ts: new Date().toISOString(),
      game: String(game || "").slice(0, 50),
      cardName: String(cardName || "").slice(0, 200),
      setCode: String(setCode || "").slice(0, 50),
      cardmarketUrl: String(cardmarketUrl || "").slice(0, 500),
      userId: String(userId || "").slice(0, 100),
    }) + "\n";

    await fs.appendFile(SCAN_FEEDBACK_FILE, entry, "utf8");
    res.json({ ok: true });
  } catch (err) {
    console.error("broken-link report failed:", err.message);
    res.status(500).json({ error: "Could not store report" });
  }
});

app.post("/api/scan-feedback", async (req, res) => {
  try {
    const {
      game = "MTG",
      lang = "EN",
      queryUsed = "",
      selectedApiId = "",
      selectedName = "",
      candidates = [],
      ocrText = "",
      userId = "",
      source = "unknown",
    } = req.body || {};

    const safeCandidates = Array.isArray(candidates)
      ? candidates.slice(0, 20).map((item) => ({
          apiId: String(item?.apiId || ""),
          name: String(item?.name || ""),
          setCode: String(item?.setCode || ""),
          confidencePct: Number(item?.confidencePct || 0),
        }))
      : [];

    await appendScanFeedback({
      ts: new Date().toISOString(),
      game: String(game || "MTG"),
      lang: String(lang || "EN"),
      queryUsed: String(queryUsed || ""),
      selectedApiId: String(selectedApiId || ""),
      selectedName: String(selectedName || ""),
      source: String(source || "unknown"),
      userId: String(userId || ""),
      ocrText: String(ocrText || "").slice(0, 12000),
      candidates: safeCandidates,
    });

    res.json({ ok: true });
  } catch (err) {
    console.error("scan feedback failed:", err.message);
    res.status(500).json({ error: "Could not store scan feedback" });
  }
});

const getTcgdexLocale = (value) => {
  const normalized = String(value || "EN").toUpperCase();
  if (normalized === "JP") return "ja";
  if (normalized === "KO") return "ko";
  if (normalized === "ZH") return "zh-tw";
  if (normalized === "FR") return "fr";
  if (normalized === "DE") return "de";
  if (normalized === "IT") return "it";
  if (normalized === "ES") return "es";
  if (normalized === "PT") return "pt";
  return "en";
};

const getScryfallLang = (value) => {
  const normalized = String(value || "EN").toUpperCase();
  if (normalized === "JP") return "ja";
  if (normalized === "KO") return "ko";
  if (normalized === "ZH") return "zhs";
  if (normalized === "FR") return "fr";
  if (normalized === "DE") return "de";
  if (normalized === "IT") return "it";
  if (normalized === "ES") return "es";
  if (normalized === "PT") return "pt";
  return "en";
};

const firstNonEmpty = (...values) => {
  for (const value of values) {
    if (value === undefined || value === null) continue;
    const text = String(value).trim();
    if (text) return text;
  }
  return "";
};

const toNumberOrZero = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const cmSlug = (s) =>
  String(s || "")
    .replace(/\(\d+\)/g, "")          // strip "(024)" card-number suffixes
    .replace(/['.!?,]/g, "")          // remove punctuation that CM just drops (dots, apostrophes, etc.)
    .replace(/[^a-zA-Z0-9]+/g, "-")  // remaining non-alphanumeric → hyphen
    .replace(/^-+|-+$/g, "");         // trim leading/trailing hyphens

// Build a direct Cardmarket singles link for games whose URL pattern is:
//   /en/{gamePath}/Products/Singles/{set-slug}/{card-slug}
// One Piece appends "-{card_set_id}-V1" to the card slug.
const CM_GAME_PATH = {
  MTG: "Magic",
  "Pokémon": "Pokemon",
  "Yu-Gi-Oh!": "YuGiOh",
  Lorcana: "Lorcana",
  Riftbound: "Riftbound",
  "One Piece": "OnePiece",
};

const buildCardmarketUrl = (game, setName, cardName) => {
  const gamePath = CM_GAME_PATH[game];
  if (!gamePath || !setName || !cardName) return "";
  return `https://www.cardmarket.com/en/${gamePath}/Products/Singles/${cmSlug(setName)}/${cmSlug(cardName)}`;
};

// Riftbound variant rules (derived from API metadata + classification.rarity):
//   overnumbered  → V2-Overnumbered
//   alternate_art / rarity=Showcase → V2-Showcase
//   signature     → V2-Signature
//   Rare/Common/Epic/Uncommon (no variant flags) → V1-{Rarity}
//   Promo (no variant flags) → no suffix  (single-print promo sets)
const buildRiftboundCardmarketUrl = (c) => {
  const setName  = String(c.set?.label || "").trim();
  const rawName  = String(c.name || "").trim();
  if (!setName || !rawName) return "";

  const rarity = String(c.classification?.rarity || "").trim();
  const meta   = c.metadata || {};

  // Strip variant descriptors the API appends to the name
  const cardName = rawName
    .replace(/\s*\((alternate art|overnumbered|showcase|signature)\)\s*/gi, "")
    .trim();

  const setSlug  = cmSlug(setName);
  const cardSlug = cmSlug(cardName);
  const base     = `https://www.cardmarket.com/en/Riftbound/Products/Singles/${setSlug}/${cardSlug}`;

  if (meta.overnumbered)                          return `${base}-V2-Overnumbered`;
  if (meta.alternate_art || rarity === "Showcase") return `${base}-V2-Showcase`;
  if (meta.signature)                             return `${base}-V2-Signature`;
  if (rarity && rarity !== "Promo")               return `${base}-V1-${rarity}`;
  return base; // Promo-rarity single-prints: no suffix
};

const buildOptcgCardmarketUrl = (c) => {
  const setName   = String(c.set_name || c.setName || c.set || "").trim();
  const rawName   = String(c.card_name || c.name || "").trim();
  const cardSetId = String(c.card_set_id || "").trim();
  if (!setName || !rawName || !cardSetId) return "";

  // Determine if this is an English card (default EN if language not specified)
  const lang = String(c.language || c.lang || c.locale || "en").toLowerCase();
  const isEN = lang === "en" || lang === "english" || lang === "";

  // Determine variant version from suffixes the API appends to the name
  // EN:    V1=base, V2=Alternate/Parallel Art, V3=Wanted, V6=Red Super Alternate Art, V3=Manga
  // Non-EN: V1=base, V2=Alternate/Parallel Art, V4=Red Super Alternate Art, V5=Wanted, V3=Manga
  let version = "V1";
  if (/\(alternate art\)|\(parallel art\)/i.test(rawName))  version = "V2";
  else if (/\(red super alternate art\)/i.test(rawName))     version = isEN ? "V6" : "V4";
  else if (/\(wanted\)/i.test(rawName))                      version = isEN ? "V3" : "V5";
  else if (/\(manga\)/i.test(rawName))                       version = "V3";

  // Strip the variant suffix before slugifying
  const cardName = rawName
    .replace(/\s*\((alternate art|parallel art|red super alternate art|wanted|manga)\)\s*/i, "")
    .trim();

  return `https://www.cardmarket.com/en/OnePiece/Products/Singles/${cmSlug(setName)}/${cmSlug(cardName)}-${version}`;
};

const toFiniteNumber = (value) => {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

const firstNumber = (...values) => {
  for (const value of values) {
    const parsed = toFiniteNumber(value);
    if (parsed !== null) return parsed;
  }
  return null;
};

function extractText(value, depth = 0) {
  if (depth > 4 || value === undefined || value === null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  if (typeof value === "boolean") return value ? "true" : "false";
  if (Array.isArray(value)) {
    return value
      .map((item) => extractText(item, depth + 1))
      .filter(Boolean)
      .join(" ")
      .trim();
  }
  if (typeof value === "object") {
    const preferredKeys = ["en", "EN", "english", "text", "description", "effect", "value", "oracle_text", "name"];
    for (const key of preferredKeys) {
      if (!(key in value)) continue;
      const extracted = extractText(value[key], depth + 1);
      if (extracted) return extracted;
    }
    for (const nested of Object.values(value)) {
      const extracted = extractText(nested, depth + 1);
      if (extracted) return extracted;
    }
  }
  return "";
}

function extractMarketPrice(raw = {}, game = "") {
  if (game === "MTG") {
    const usd = firstNumber(raw.prices?.usd, raw.prices?.usd_foil, raw.prices?.usd_etched);
    if (usd !== null) return { price: usd, currency: "USD", source: "Scryfall" };
    const eur = firstNumber(raw.prices?.eur, raw.prices?.eur_foil);
    if (eur !== null) return { price: eur, currency: "EUR", source: "Scryfall" };
  }

  if (game === "Pokémon") {
    const cardmarket = firstNumber(raw.cardmarket?.prices?.trendPrice, raw.cardmarket?.prices?.averageSellPrice);
    if (cardmarket !== null) return { price: cardmarket, currency: "EUR", source: "PokemonTCG/Cardmarket" };
    const tcgMarket = firstNumber(
      raw.tcgplayer?.prices?.holofoil?.market,
      raw.tcgplayer?.prices?.normal?.market,
      raw.tcgplayer?.prices?.reverseHolofoil?.market,
      raw.tcgplayer?.prices?.firstEditionHolofoil?.market,
      raw.tcgplayer?.prices?.firstEditionNormal?.market,
      raw.tcgplayer?.prices?.unlimitedHolofoil?.market,
      raw.tcgplayer?.prices?.unlimitedNormal?.market
    );
    if (tcgMarket !== null) return { price: tcgMarket, currency: "USD", source: "PokemonTCG/TCGplayer" };
  }

  if (game === "Yu-Gi-Oh!") {
    const cp = raw.card_prices?.[0] || {};
    const tcg = firstNumber(cp.tcgplayer_price);
    if (tcg !== null) return { price: tcg, currency: "USD", source: "YGOProDeck/TCGplayer" };
    const cardmarket = firstNumber(cp.cardmarket_price);
    if (cardmarket !== null) return { price: cardmarket, currency: "EUR", source: "YGOProDeck/Cardmarket" };
  }

  const generic = firstNumber(raw.market_price, raw.marketPrice, raw.price, raw.prices?.market, raw.prices?.usd, raw.prices?.eur);
  if (generic !== null) return { price: generic, currency: raw.prices?.eur ? "EUR" : "USD", source: game || "unknown" };

  return { price: null, currency: "", source: "" };
}

const normalizeSetItem = (raw, game, language = "EN") => {
  const id = firstNonEmpty(raw.id, raw.set_id, raw.Set_ID, raw.code, raw.setCode, raw.set_num, raw.set_name, raw.name, raw.Name);
  const name = firstNonEmpty(raw.name, raw.Name, raw.set_name, raw.setName, raw.label, id);
  const code = firstNonEmpty(raw.code, raw.set_code, raw.setCode, raw.set_id, raw.Set_ID, raw.id, id);
  const iconUrl = firstNonEmpty(raw.iconUrl, raw.icon_svg_uri, raw.icon_png, raw.set_image, raw.logo ? `${raw.logo}.webp` : "", raw.image_url, raw.imageUrl);
  return {
    id,
    name,
    code,
    iconUrl,
    releaseDate: firstNonEmpty(raw.releaseDate, raw.released_at, raw.release_date, raw.Release_Date, raw.tcg_date, raw.published_on),
    totalCards: toNumberOrZero(raw.totalCards ?? raw.card_count ?? raw.num_of_cards ?? raw.Cards ?? raw.cardCount?.total),
    language: String(language || "EN").toUpperCase(),
    game,
  };
};

const normalizeCardItem = (raw, game, language = "EN", fallback = {}) => {
  const apiId = firstNonEmpty(raw.apiId, raw.id, raw.card_id, raw.card_set_id, raw.uuid, raw.uid);
  const name = firstNonEmpty(raw.name, raw.card_name, raw.title, raw.Name);
  const set = firstNonEmpty(raw.set, raw.set_name, raw.setName, raw.Set_Name, raw.series, fallback.setName);
  const setCode = firstNonEmpty(raw.setCode, raw.set_code, raw.set_id, raw.setId, raw.Set_ID, fallback.setCode);
  const number = firstNonEmpty(raw.number, raw.collector_number, raw.collectorNumber, raw.localId, raw.card_number, raw.card_set_id);
  const imageUrl = firstNonEmpty(raw.imageUrl, raw.image_url, raw.image, raw.Image, raw.card_image, raw.image_uris?.normal, raw.card_faces?.[0]?.image_uris?.normal, raw.card_images?.[0]?.image_url_small, raw.card_images?.[0]?.image_url, raw.images?.large, raw.images?.small, raw.media?.image_url);
  const typeLine = firstNonEmpty(raw.typeLine, raw.type_line, raw.card_type, raw.type, raw.Type, Array.isArray(raw.types) ? raw.types.join(" / ") : "");
  const rarity = firstNonEmpty(raw.rarity, raw.set_rarity, raw.Rarity);
  const requestedLanguage = String(fallback.requestedLanguage || language || "EN").toUpperCase();
  const imageLanguage = String(fallback.imageLanguage || language || "EN").toUpperCase();
  const market = extractMarketPrice(raw, game);
  const description = firstNonEmpty(
    extractText(raw.description),
    extractText(raw.desc),
    extractText(raw.text),
    extractText(raw.effect),
    extractText(raw.oracle_text),
    extractText(raw.flavorText),
    extractText(raw.flavor_text),
    extractText(raw.card_faces?.[0]?.oracle_text),
    extractText(raw.card_faces?.[0]?.text),
    extractText(raw.rules),
    extractText(raw.rule_text),
    extractText(raw.abilitiesText),
    extractText(raw.abilities),
    extractText(raw.attacks),
    extractText(raw.card_effect)
  );
  return {
    apiId: apiId || `${game}-${setCode || set}-${name}`,
    oracleId: firstNonEmpty(raw.oracleId, raw.oracle_id) || "",
    englishName: firstNonEmpty(raw.englishName, raw.english_name) || "",
    name,
    set,
    setCode,
    game,
    language: String(language || "EN").toUpperCase(),
    imageUrl,
    typeLine,
    rarity,
    number,
    description,
    marketPrice: market.price,
    marketPriceCurrency: market.currency,
    marketPriceSource: market.source,
    cardmarketUrl: firstNonEmpty(raw.cardmarket?.url, raw.cardmarketUrl) || "",
    imageLanguage,
    imageFallbackUsed: !!imageUrl && requestedLanguage !== "EN" && imageLanguage !== requestedLanguage,
    imageFallbackLabel: requestedLanguage !== imageLanguage ? `${requestedLanguage} -> ${imageLanguage}` : "",
    printKey: getIdentity(game).printKey(raw, { enAnchor: raw._enAnchor }),
  };
};

const normalizeYgoPrinting = (card, requestedSetRef = "") => {
  const ref = String(requestedSetRef || "").trim().toLowerCase();
  const printings = Array.isArray(card?.card_sets) ? card.card_sets : [];
  if (!printings.length) return null;
  const exact = printings.find((item) => {
    const setName = String(item?.set_name || "").trim().toLowerCase();
    const setCode = String(item?.set_code || "").trim().toLowerCase();
    return !!ref && (setName === ref || setCode === ref);
  });
  return exact || printings[0];
};

app.get("/api/sets", async (req, res) => {
  const { game = "MTG", lang = "EN" } = req.query;
  const langUpper = String(lang || "EN").toUpperCase();
  try {
    let sets = [];
    if (game === "MTG") {
      const r = await fetch("https://api.scryfall.com/sets");
      if (r.ok) {
        const data = await r.json();
        sets = (data.data || []).map((set) => normalizeSetItem({
          id: set.code,
          name: set.name,
          code: set.code,
          icon_svg_uri: set.icon_svg_uri,
          icon_png: set.icon_png,
          released_at: set.released_at,
          card_count: set.card_count,
        }, game, langUpper));
      }
    } else if (game === "Pokémon") {
      const locale = getTcgdexLocale(langUpper);
      let r = await fetch(`https://api.tcgdex.net/v2/${locale}/sets/`);
      if (!r.ok && locale !== "en") {
        r = await fetch("https://api.tcgdex.net/v2/en/sets/");
      }
      if (r.ok) {
        const data = await r.json();
        sets = (data || []).map((set) => normalizeSetItem({
          id: set.id,
          name: set.name,
          code: set.id,
          logo: set.logo,
          releaseDate: set.releaseDate,
          cardCount: set.cardCount,
        }, game, langUpper));
      }
    } else if (game === "Yu-Gi-Oh!") {
      const r = await fetch("https://db.ygoprodeck.com/api/v7/cardsets.php");
      if (r.ok) {
        const data = await r.json();
        sets = (data || []).map((set) => normalizeSetItem({
          // YGOPRODeck cardinfo uses cardset (set name), not set code.
          id: set.set_name,
          name: set.set_name,
          code: set.set_code,
          set_image: set.set_image,
          tcg_date: set.tcg_date,
          num_of_cards: set.num_of_cards,
        }, game, langUpper));
      }
    } else if (game === "Lorcana") {
      const r = await fetch("https://api.lorcana-api.com/bulk/sets");
      if (r.ok) {
        const data = await r.json();
        sets = (data || []).map((set) => normalizeSetItem({
          id: set.set_num,
          Name: set.Name,
          Set_ID: set.Set_ID,
          Release_Date: set.Release_Date,
          Cards: set.Cards,
        }, game, langUpper));
      }
    } else if (game === "Riftbound") {
      const r = await fetch("https://api.riftcodex.com/sets");
      if (r.ok) {
        const data = await r.json();
        sets = (data.items || []).map((set) => normalizeSetItem({
          set_id: set.set_id,
          name: set.name,
          published_on: set.published_on,
          card_count: set.card_count,
        }, game, langUpper));
      }
    } else if (game === "One Piece") {
      const r = await fetch("https://optcgapi.com/api/allSets");
      if (r.ok) {
        const data = await r.json();
        const setList = Array.isArray(data) ? data : (data.data || []);
        sets = setList.map((set) => normalizeSetItem({
          id: set.id,
          set_id: set.set_id,
          name: set.name,
          setName: set.setName,
          set_name: set.set_name,
          release_date: set.release_date,
          releaseDate: set.releaseDate,
          total_cards: set.total_cards,
          totalCards: set.totalCards,
        }, game, langUpper));
      }
    }
    res.json(sets);
  } catch (err) {
    console.error(`[sets] error game=${game}:`, err.message);
    res.status(502).json({ error: "Set lookup failed", detail: err.message });
  }
});

app.get("/api/set-cards", async (req, res) => {
  const { game = "MTG", setCode = "", setName = "", lang = "EN" } = req.query;
  const langUpper = String(lang || "EN").toUpperCase();
  const setRef = firstNonEmpty(setCode, setName);
  if (!setRef) return res.status(400).json({ error: "Missing setCode" });
  try {
    let cards = [];
    if (game === "MTG") {
      const scryfallLang = getScryfallLang(langUpper);
      const query = scryfallLang === "en"
        ? `set:${setRef}`
        : `set:${setRef} lang:${scryfallLang}`;
      let r = await fetch(
        `https://api.scryfall.com/cards/search?order=name&q=${encodeURIComponent(query)}&unique=cards`
      );
      if (!r.ok && scryfallLang !== "en") {
        r = await fetch(
          `https://api.scryfall.com/cards/search?order=name&q=${encodeURIComponent(`set:${setRef}`)}&unique=cards`
        );
      }
      if (r.ok) {
        const data = await r.json();
        cards = (data.data || []).map((c) => normalizeCardItem({
          apiId: c.id,
          name: c.name,
          set: c.set_name,
          setCode: String(c.set || "").toUpperCase(),
          language: c.lang,
          prices: c.prices,
          image_uris: c.image_uris,
          card_faces: c.card_faces,
          type_line: c.type_line,
          rarity: c.rarity,
          collector_number: c.collector_number,
          oracle_text: c.oracle_text,
          cardmarketUrl: buildCardmarketUrl(game, c.set_name, c.name),
        }, game, c.lang || langUpper, {
          setCode: setRef,
          setName,
          requestedLanguage: langUpper,
          imageLanguage: c.lang || langUpper,
        }));
      }
    } else if (game === "Pokémon") {
      const locale = getTcgdexLocale(langUpper);
      let pokemonImageLanguage = locale === "en" ? "EN" : langUpper;
      let r = await fetch(`https://api.tcgdex.net/v2/${locale}/sets/${encodeURIComponent(setRef)}`);
      if (!r.ok && locale !== "en") {
        r = await fetch(`https://api.tcgdex.net/v2/en/sets/${encodeURIComponent(setRef)}`);
        if (r.ok) pokemonImageLanguage = "EN";
      }
      if (r.ok) {
        const data = await r.json();
        cards = (data.cards || []).map((c) => normalizeCardItem({
          id: c.id,
          name: c.name,
          set: c.set?.name,
          setCode: c.set?.id,
          tcgplayer: c.tcgplayer,
          cardmarket: c.cardmarket,
          imageUrl: c.image ? `${c.image}/high.webp` : "",
          types: c.types,
          rarity: c.rarity,
          localId: c.localId,
          flavorText: c.flavorText,
          attacks: c.attacks,
        }, game, pokemonImageLanguage, {
          setCode: setRef,
          setName,
          requestedLanguage: langUpper,
          imageLanguage: pokemonImageLanguage,
        }));
      }
    } else if (game === "Yu-Gi-Oh!") {
      let r = await fetch(`https://db.ygoprodeck.com/api/v7/cardinfo.php?cardset=${encodeURIComponent(setName || setRef)}`);
      if (!r.ok && setCode && setName && setCode !== setName) {
        r = await fetch(`https://db.ygoprodeck.com/api/v7/cardinfo.php?cardset=${encodeURIComponent(setCode)}`);
      }
      if (r.ok) {
        const data = await r.json();
        cards = (data.data || []).map((c) => {
          const printing = normalizeYgoPrinting(c, setName || setRef) || {};
          return normalizeCardItem({
            id: String(c.id),
            name: c.name,
            set: printing.set_name,
            setCode: printing.set_code,
            card_prices: c.card_prices,
            imageUrl: c.card_images?.[0]?.image_url_small || c.card_images?.[0]?.image_url || "",
            type: c.type,
            rarity: printing.set_rarity,
            number: printing.set_code,
            desc: c.desc,
          }, game, "EN", {
            setCode: setRef,
            setName: setName || setRef,
            requestedLanguage: langUpper,
            imageLanguage: "EN",
          });
        });
      }
    } else if (game === "Riftbound") {
      const r = await fetch(`https://api.riftcodex.com/cards?set_id=${encodeURIComponent(setRef)}`);
      if (r.ok) {
        const data = await r.json();
        cards = (data.items || []).map((c) => normalizeCardItem({
          id: c.id,
          name: c.name,
          set: c.set?.label,
          setCode: c.set?.set_id,
          market_price: c.market_price,
          price: c.price,
          imageUrl: c.media?.image_url,
          typeLine: c.classification?.type,
          rarity: c.classification?.rarity,
          collector_number: c.collector_number,
          description: c.text || c.rules_text || c.description,
          cardmarketUrl: buildRiftboundCardmarketUrl(c),
        }, game, "EN", {
          setCode: setRef,
          setName,
          requestedLanguage: langUpper,
          imageLanguage: "EN",
        }));
      }
    } else if (game === "One Piece") {
      const r = await fetch(`https://www.optcgapi.com/api/sets/filtered/?set_id=${encodeURIComponent(setRef)}`);
      if (r.ok) {
        const data = await r.json();
        const cardList = Array.isArray(data) ? data : (data.data || []);
        cards = cardList.map((c) => normalizeCardItem({
          id: c.id,
          card_id: c.card_id,
          card_set_id: c.card_set_id,
          name: c.name,
          card_name: c.card_name,
          set: c.set,
          setName: c.setName,
          set_name: c.set_name,
          set_id: c.set_id,
          setId: c.setId,
          image_url: c.image_url,
          imageUrl: c.imageUrl,
          card_image: c.card_image,
          price: c.price,
          prices: c.prices,
          tcgplayer: c.tcgplayer,
          cardmarket: c.cardmarket,
          cardmarketUrl: buildOptcgCardmarketUrl(c),
          card_type: c.card_type,
          type: c.type,
          rarity: c.rarity,
          number: c.card_set_id ? parseInt(String(c.card_set_id).split("-")[1], 10) || "" : "",
          description: c.description,
          effect: c.effect,
          text: c.text,
          card_effect: c.card_effect,
        }, game, "EN", {
          setCode: setRef,
          setName,
          requestedLanguage: langUpper,
          imageLanguage: "EN",
        }));
      }
    }
    res.json(cards);
  } catch (err) {
    console.error(`[set-cards] error game=${game} setCode=${setRef}:`, err.message);
    res.status(502).json({ error: "Failed to load set cards", detail: err.message });
  }
});

// ─── Card Prices (trend data per game) ───────────────────────────────────────
app.get("/api/card-prices", async (req, res) => {
  const { game, name, setCode } = req.query;
  // Strip the "@LANG" suffix appended to non-EN Pokémon apiIds so pricing
  // lookups use the EN anchor ID (e.g. "swsh12.5-GG30@JP" → "swsh12.5-GG30").
  const apiId = req.query.apiId ? String(req.query.apiId).split("@")[0] : undefined;
  if (!game || !name) return res.status(400).json({ error: "Missing game or name" });

  try {
    // ── Pokémon — TCGdex primary, pokemontcg.io fallback ────────────────────
    // TCGdex gives per-print prices for most cards; on the rare card where its
    // data is missing, we fall back to pokemontcg.io.
    if (game === "Pokémon") {
      const PTCG_HEADERS = process.env.POKEMONTCG_IO_API_KEY
        ? { "X-Api-Key": process.env.POKEMONTCG_IO_API_KEY }
        : {};

      // Helper: build response from a TCGdex card object.
      const buildFromTcgdex = (match) => {
        if (!match) return null;
        const sources = [];
        const result = {};
        const pricing = match.pricing || {};

        if (pricing.cardmarket) {
          const cm = pricing.cardmarket;
          const variants = {};
          const normalFields = {
            averageSell: cm.avg    ?? null,
            low:         cm.low    ?? null,
            trend:       cm.trend  ?? null,
            avg1:        cm.avg1   ?? null,
            avg7:        cm.avg7   ?? null,
            avg30:       cm.avg30  ?? null,
          };
          if (Object.values(normalFields).some((v) => v != null)) variants.normal = normalFields;
          const holoFields = {
            averageSell: cm["avg-holo"]   ?? null,
            low:         cm["low-holo"]   ?? null,
            trend:       cm["trend-holo"] ?? null,
            avg1:        cm["avg1-holo"]  ?? null,
            avg7:        cm["avg7-holo"]  ?? null,
            avg30:       cm["avg30-holo"] ?? null,
          };
          if (Object.values(holoFields).some((v) => v != null)) variants.holo = holoFields;
          if (Object.keys(variants).length) {
            sources.push("cardmarket");
            result.cardmarket = { updatedAt: cm.updated || "", variants };
          }
        }

        if (pricing.tcgplayer) {
          const tcp = pricing.tcgplayer;
          const variants = {};
          const variantKeys = ["normal", "holofoil", "reverse-holofoil", "1st-edition", "1st-edition-holofoil", "unlimited", "unlimited-holofoil"];
          for (const vKey of variantKeys) {
            const vData = tcp[vKey];
            if (vData && typeof vData === "object") {
              variants[vKey] = {
                low:       vData.lowPrice       ?? null,
                mid:       vData.midPrice       ?? null,
                high:      vData.highPrice      ?? null,
                market:    vData.marketPrice    ?? null,
                directLow: vData.directLowPrice ?? null,
              };
            }
          }
          if (Object.keys(variants).length) {
            sources.push("tcgplayer");
            result.tcgplayer = { updatedAt: tcp.updated || "", variants };
          }
        }

        return sources.length ? { sources, ...result } : null;
      };

      // Helper: build response from a pokemontcg.io card object.
      const buildFromPtcg = (card) => {
        if (!card) return null;
        const sources = [];
        const result = {};

        const cm = card.cardmarket;
        if (cm?.prices) {
          const p = cm.prices;
          const variants = {};
          const normalFields = {
            averageSell: p.averageSellPrice   ?? null,
            low:         p.lowPrice           ?? null,
            trend:       p.trendPrice         ?? null,
            avg1:        p.avg1               ?? null,
            avg7:        p.avg7               ?? null,
            avg30:       p.avg30              ?? null,
          };
          if (Object.values(normalFields).some((v) => v != null)) variants.normal = normalFields;
          const holoFields = {
            averageSell: p.reverseHoloSell    ?? null,
            low:         p.reverseHoloLow     ?? null,
            trend:       p.reverseHoloTrend   ?? null,
            avg1:        p.reverseHoloAvg1    ?? null,
            avg7:        p.reverseHoloAvg7    ?? null,
            avg30:       p.reverseHoloAvg30   ?? null,
          };
          if (Object.values(holoFields).some((v) => v != null)) variants.reverseHolo = holoFields;
          if (Object.keys(variants).length) {
            sources.push("cardmarket");
            result.cardmarket = { updatedAt: cm.updatedAt || "", variants, url: cm.url || "" };
          }
        }

        const tcp = card.tcgplayer;
        if (tcp?.prices) {
          const variants = {};
          for (const [vKey, vData] of Object.entries(tcp.prices)) {
            if (vData && typeof vData === "object") {
              variants[vKey] = {
                low:       vData.low       ?? null,
                mid:       vData.mid       ?? null,
                high:      vData.high      ?? null,
                market:    vData.market    ?? null,
                directLow: vData.directLow ?? null,
              };
            }
          }
          if (Object.keys(variants).length) {
            sources.push("tcgplayer");
            result.tcgplayer = { updatedAt: tcp.updatedAt || "", variants, url: tcp.url || "" };
          }
        }

        return sources.length ? { sources, ...result } : null;
      };

      // 1) Primary — TCGdex by apiId, then by name search.
      let tcgdexCard = null;
      if (apiId) {
        try {
          const r = await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(apiId)}`);
          if (r.ok) tcgdexCard = await r.json();
        } catch {}
      }
      if (!tcgdexCard || !tcgdexCard.pricing) {
        try {
          const localId = apiId ? String(apiId).split("-").pop() : null;
          const sr = await fetch(
            `https://api.tcgdex.net/v2/en/cards?name=${encodeURIComponent(name)}&pagination:itemsPerPage=20`
          );
          if (sr.ok) {
            const briefs = await sr.json();
            const candidates = Array.isArray(briefs) ? briefs : [];
            const byNum = candidates.find((c) => c.localId && localId && String(c.localId) === String(parseInt(localId, 10)));
            const bySet = candidates.find((c) => c.id && setCode && String(c.id).startsWith(setCode));
            const chosen = byNum || bySet || candidates[0];
            if (chosen) {
              const dr = await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(chosen.id)}`);
              if (dr.ok) tcgdexCard = await dr.json();
            }
          }
        } catch {}
      }

      const tcgdexResult = buildFromTcgdex(tcgdexCard);
      if (tcgdexResult) {
        console.log(`[card-prices] Pokémon TCGdex hit name="${name}" apiId=${apiId} id=${tcgdexCard?.id}`);
        return res.json(tcgdexResult);
      }

      // 2) Fallback — pokemontcg.io.
      let ptcgCard = null;
      if (apiId) {
        try {
          const r = await fetch(
            `https://api.pokemontcg.io/v2/cards/${encodeURIComponent(apiId)}`,
            { headers: PTCG_HEADERS }
          );
          if (r.ok) {
            const j = await r.json();
            ptcgCard = j.data || null;
          }
        } catch {}
      }
      if (!ptcgCard && name) {
        try {
          const localId = apiId ? String(apiId).split("-").pop() : null;
          const qParts = [`name:"${String(name).replace(/"/g, "")}"`];
          if (setCode) qParts.push(`set.id:${setCode}`);
          const sr = await fetch(
            `https://api.pokemontcg.io/v2/cards?q=${encodeURIComponent(qParts.join(" "))}&pageSize=20`,
            { headers: PTCG_HEADERS }
          );
          if (sr.ok) {
            const j = await sr.json();
            const list = Array.isArray(j.data) ? j.data : [];
            const byNum = localId
              ? list.find((c) => String(c.number) === String(localId) || String(c.number) === String(parseInt(localId, 10)))
              : null;
            ptcgCard = byNum || list[0] || null;
          }
        } catch {}
      }

      const ptcgResult = buildFromPtcg(ptcgCard);
      if (ptcgResult) {
        console.log(`[card-prices] Pokémon pokemontcg.io fallback name="${name}" apiId=${apiId} id=${ptcgCard?.id}`);
        return res.json(ptcgResult);
      }

      console.log(`[card-prices] Pokémon no-prices name="${name}" apiId=${apiId}`);
      return res.json({ sources: [] });
    }

    // ── MTG — Scryfall ────────────────────────────────────────────────────────
    if (game === "MTG" && apiId) {
      const r = await fetch(`https://api.scryfall.com/cards/${encodeURIComponent(apiId)}`);
      if (!r.ok) return res.json({ sources: [] });
      const card = await r.json();
      const p = card.prices || {};
      const variants = {};
      if (p.usd != null) variants["USD"] = { market: parseFloat(p.usd) };
      if (p.usd_foil != null) variants["USD Foil"] = { market: parseFloat(p.usd_foil) };
      if (p.usd_etched != null) variants["USD Etched"] = { market: parseFloat(p.usd_etched) };
      if (p.eur != null) variants["EUR"] = { market: parseFloat(p.eur) };
      if (p.eur_foil != null) variants["EUR Foil"] = { market: parseFloat(p.eur_foil) };
      if (!Object.keys(variants).length) return res.json({ sources: [] });
      return res.json({ sources: ["scryfall"], scryfall: { variants } });
    }

    // ── Yu-Gi-Oh! — YGOProDeck ───────────────────────────────────────────────
    if (game === "Yu-Gi-Oh!" && apiId) {
      const r = await fetch(
        `https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${encodeURIComponent(apiId)}`
      );
      if (!r.ok) return res.json({ sources: [] });
      const data = await r.json();
      const card = data.data?.[0];
      if (!card?.card_prices?.length) return res.json({ sources: [] });
      const p = card.card_prices[0];
      const variants = {};
      if (p.tcgplayer_price) variants["TCGplayer"] = { market: parseFloat(p.tcgplayer_price) };
      if (p.cardmarket_price) variants["Cardmarket"] = { market: parseFloat(p.cardmarket_price) };
      if (p.ebay_price) variants["eBay"] = { market: parseFloat(p.ebay_price) };
      if (p.amazon_price) variants["Amazon"] = { market: parseFloat(p.amazon_price) };
      if (!Object.keys(variants).length) return res.json({ sources: [] });
      return res.json({ sources: ["ygoprodeck"], ygoprodeck: { variants } });
    }

    return res.json({ sources: [] });
  } catch (err) {
    console.error(`[card-prices] error game=${game} name="${name}":`, err.message);
    return res.json({ sources: [] });
  }
});

// ─── Collection Value ─────────────────────────────────────────────────────────
// Batch-prices all of a user's collection cards (excluding wishlist lists).
// Returns totals in USD and EUR, per-game breakdown, plus a card-level breakdown.
// Price sources: Scryfall (MTG), TCGdex (Pokémon), YGOProDeck (YGO).
// Limited to 500 unique (game, apiId) pairs to keep response times reasonable.

// Helper: run an array of async tasks with a max-concurrency limit.
async function pLimit(tasks, limit = 5) {
  const results = [];
  let idx = 0;
  async function worker() {
    while (idx < tasks.length) {
      const i = idx++;
      results[i] = await tasks[i]().catch(() => null);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, tasks.length) }, worker));
  return results;
}

// Look up a single card price given game + apiId + name.
// Returns { price, currency } or null.
async function lookupCardPrice(game, apiId, name) {
  try {
    if (game === "MTG" && apiId) {
      const r = await fetch(`https://api.scryfall.com/cards/${encodeURIComponent(apiId)}`);
      if (!r.ok) return null;
      const card = await r.json();
      const usd = parseFloat(card.prices?.usd);
      if (Number.isFinite(usd) && usd > 0) return { price: usd, currency: "USD" };
      const eur = parseFloat(card.prices?.eur);
      if (Number.isFinite(eur) && eur > 0) return { price: eur, currency: "EUR" };
    } else if (game === "Pokémon") {
      const lookupId = apiId || "";
      if (!lookupId) return null;
      // Primary — TCGdex.
      try {
        const r = await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(lookupId)}`);
        if (r.ok) {
          const card = await r.json();
          const p = card.pricing || {};
          const eur = parseFloat(p.cardmarket?.avg7 ?? p.cardmarket?.avg ?? p.cardmarket?.trend);
          if (Number.isFinite(eur) && eur > 0) return { price: eur, currency: "EUR" };
          const tcgVariants = p.tcgplayer || {};
          for (const key of ["normal", "holofoil", "reverse-holofoil"]) {
            const usd = parseFloat(tcgVariants[key]?.marketPrice);
            if (Number.isFinite(usd) && usd > 0) return { price: usd, currency: "USD" };
          }
        }
      } catch {}
      // Fallback — pokemontcg.io.
      try {
        const headers = process.env.POKEMONTCG_IO_API_KEY
          ? { "X-Api-Key": process.env.POKEMONTCG_IO_API_KEY }
          : {};
        const pr = await fetch(
          `https://api.pokemontcg.io/v2/cards/${encodeURIComponent(lookupId)}`,
          { headers }
        );
        if (pr.ok) {
          const pj = await pr.json();
          const card = pj.data;
          if (card) {
            const cmPrices = card.cardmarket?.prices || {};
            const eurP = parseFloat(cmPrices.avg7 ?? cmPrices.averageSellPrice ?? cmPrices.trendPrice);
            if (Number.isFinite(eurP) && eurP > 0) return { price: eurP, currency: "EUR" };
            const tcp = card.tcgplayer?.prices || {};
            for (const key of ["normal", "holofoil", "reverseHolofoil", "1stEditionHolofoil", "1stEdition", "unlimited", "unlimitedHolofoil"]) {
              const usd = parseFloat(tcp[key]?.market);
              if (Number.isFinite(usd) && usd > 0) return { price: usd, currency: "USD" };
            }
          }
        }
      } catch {}
    } else if (game === "Yu-Gi-Oh!" && apiId) {
      const r = await fetch(`https://db.ygoprodeck.com/api/v7/cardinfo.php?id=${encodeURIComponent(apiId)}`);
      if (!r.ok) return null;
      const data = await r.json();
      const cp = data.data?.[0]?.card_prices?.[0];
      if (!cp) return null;
      const usd = parseFloat(cp.tcgplayer_price);
      if (Number.isFinite(usd) && usd > 0) return { price: usd, currency: "USD" };
      const eur = parseFloat(cp.cardmarket_price);
      if (Number.isFinite(eur) && eur > 0) return { price: eur, currency: "EUR" };
    }
  } catch {}
  return null;
}

// ─── /api/card-phash ─────────────────────────────────────────────────────────
// GET /api/card-phash?game=Pokémon&apiId=swsh12.5-GG30
//   → returns { apiId, dhash } if found in MongoDB
//   → returns { error } otherwise
//
// GET /api/card-phash/similar?game=Pokémon&apiId=swsh12.5-GG30&threshold=6
//   → returns the closest matching CardImageHash entries within Hamming distance
//
// POST /api/card-phash (body: { game, apiId, imageUrl? })
//   → triggers on-demand computation for a single card and stores it
app.get("/api/card-phash/similar", async (req, res) => {
  try {
    const game      = String(req.query.game   || "").trim();
    const apiId     = String(req.query.apiId  || "").trim().split("@")[0];
    const threshold = Math.min(20, parseInt(req.query.threshold || "6", 10));
    if (!game || !apiId) return res.status(400).json({ error: "Missing game or apiId" });

    const source = await CardImageHash.findOne({ game, apiId }).lean();
    if (!source?.dhash) return res.status(404).json({ error: "No hash for this card" });

    // Load all hashes for this game and filter by Hamming distance.
    // For large collections this can be optimised with a bit-parallel DB query;
    // for now a full in-memory scan is acceptable.
    const all = await CardImageHash.find({ game, dhash: { $exists: true } })
      .select("apiId imageUrl dhash")
      .lean();

    const results = all
      .map((c) => ({ apiId: c.apiId, imageUrl: c.imageUrl, distance: hammingDistance(source.dhash, c.dhash) }))
      .filter((c) => c.distance <= threshold && c.apiId !== apiId)
      .sort((a, b) => a.distance - b.distance);

    res.json({ sourceHash: source.dhash, matches: results });
  } catch (err) {
    console.error("[/api/card-phash/similar]", err.message);
    res.status(500).json({ error: "Internal error" });
  }
});

app.get("/api/card-phash", async (req, res) => {
  try {
    const game  = String(req.query.game  || "").trim();
    const apiId = String(req.query.apiId || "").trim().split("@")[0];
    if (!game || !apiId) return res.status(400).json({ error: "Missing game or apiId" });

    const record = await CardImageHash.findOne({ game, apiId }).lean();
    if (!record) return res.status(404).json({ error: "Not found" });
    res.json({ apiId: record.apiId, dhash: record.dhash, computedAt: record.computedAt });
  } catch (err) {
    console.error("[/api/card-phash]", err.message);
    res.status(500).json({ error: "Internal error" });
  }
});

app.post("/api/card-phash", async (req, res) => {
  try {
    const game     = String(req.body.game     || "").trim();
    const apiId    = String(req.body.apiId    || "").trim().split("@")[0];
    const imageUrl = String(req.body.imageUrl || "").trim() || null;
    if (!game || !apiId) return res.status(400).json({ error: "Missing game or apiId" });

    // Determine image URL: use supplied one or fetch from TCGdex.
    let url = imageUrl;
    if (!url && game === "Pokémon") {
      try {
        const card = await fetch(`https://api.tcgdex.net/v2/en/cards/${encodeURIComponent(apiId)}`);
        if (card.ok) {
          const data = await card.json();
          url = data.image ? `${data.image}/high.webp` : null;
        }
      } catch {}
    }
    if (!url) return res.status(422).json({ error: "Could not resolve image URL" });

    const hash = await computeDhash(url);
    if (!hash) return res.status(422).json({ error: "Hash computation failed" });

    await CardImageHash.updateOne(
      { game, apiId },
      { $set: { game, apiId, imageUrl: url, dhash: hash, computedAt: new Date() } },
      { upsert: true }
    );
    res.json({ apiId, dhash: hash });
  } catch (err) {
    console.error("[POST /api/card-phash]", err.message);
    res.status(500).json({ error: "Internal error" });
  }
});

app.get("/api/collection-value", async (req, res) => {
  try {
    const userId = String(req.query.userId || req.clientId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    const reqListId   = String(req.query.listId   || "").trim();
    const reqListType = reqListId ? "list" : (req.query.listType === "wishlist" ? "wishlist" : "collection");

    // Fetch all cards for this user
    const allCards = await Card.find({ userId }).lean();

    // Identify wishlist listIds
    const listMeta = await ListModel.find({ userId }).lean();
    const wishlistIds = new Set(listMeta.filter((l) => l.isWishlist).map((l) => l.listId));

    // Filter cards by scope
    let collectionCards;
    if (reqListId) {
      collectionCards = allCards.filter((c) => c.listId === reqListId);
    } else if (reqListType === "wishlist") {
      collectionCards = allCards.filter((c) => wishlistIds.has(c.listId));
    } else {
      collectionCards = allCards.filter((c) => !wishlistIds.has(c.listId));
    }

    // Group by unique (game, apiId) to deduplicate — each unique card is only priced once
    const uniqueKeys = new Map(); // key -> { game, apiId, name }
    for (const card of collectionCards) {
      const key = `${card.game}|${card.apiId || card.name}`;
      if (!uniqueKeys.has(key)) {
        uniqueKeys.set(key, { game: String(card.game || ""), apiId: String(card.apiId || ""), name: String(card.name || "") });
      }
    }

    // Limit to 500 unique cards
    const uniqueList = Array.from(uniqueKeys.entries()).slice(0, 500);

    // Fetch prices with concurrency limit of 5
    const priceTasks = uniqueList.map(([key, { game, apiId, name }]) => async () => {
      const result = await lookupCardPrice(game, apiId, name);
      return { key, result };
    });
    const priceResults = await pLimit(priceTasks, 5);

    // Build price map: key -> { price, currency }
    const priceMap = new Map();
    for (const r of priceResults) {
      if (r && r.result) priceMap.set(r.key, r.result);
    }

    // Tally totals across all collection cards (respecting quantity)
    let totalUSD = 0;
    let totalEUR = 0;
    const perGame = {};
    let pricedCount = 0;

    const breakdown = [];
    for (const card of collectionCards) {
      const key = `${card.game}|${card.apiId || card.name}`;
      const priceData = priceMap.get(key);
      const qty = Math.max(1, Number(card.quantity) || 1);
      if (priceData) {
        const lineValue = priceData.price * qty;
        if (!perGame[card.game]) perGame[card.game] = { usd: 0, eur: 0 };
        if (priceData.currency === "EUR") {
          totalEUR += lineValue;
          perGame[card.game].eur = (perGame[card.game].eur || 0) + lineValue;
        } else {
          totalUSD += lineValue;
          perGame[card.game].usd = (perGame[card.game].usd || 0) + lineValue;
        }
        pricedCount++;
        breakdown.push({
          name: card.name,
          game: card.game,
          price: priceData.price,
          currency: priceData.currency,
          quantity: qty,
          lineValue,
          listId: card.listId,
          list: card.list,
        });
      }
    }

    // Round to 2 decimal places
    totalUSD = Math.round(totalUSD * 100) / 100;
    totalEUR = Math.round(totalEUR * 100) / 100;
    for (const g of Object.keys(perGame)) {
      perGame[g].usd = Math.round((perGame[g].usd || 0) * 100) / 100;
      perGame[g].eur = Math.round((perGame[g].eur || 0) * 100) / 100;
    }

    res.json({
      totalUSD,
      totalEUR,
      perGame,
      listType: reqListType,
      listId: reqListId,
      cardCount: collectionCards.length,
      pricedCount,
      uniquePriced: priceMap.size,
      breakdown,
    });
  } catch (err) {
    console.error("[collection-value] error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/collection-value/snapshot", async (req, res) => {
  try {
    const userId = String(req.body.userId || req.clientId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    const { totalUSD = 0, totalEUR = 0, perGame = {}, cardCount = 0, pricedCount = 0 } = req.body;
    const listType = ["collection", "wishlist", "list"].includes(req.body.listType) ? req.body.listType : "collection";
    const listId   = String(req.body.listId || "").trim();

    // Only one snapshot per calendar day per user+scope
    const todayStart = new Date();
    todayStart.setUTCHours(0, 0, 0, 0);
    const scopeFilter = { userId, listType, listId, createdAt: { $gte: todayStart } };
    const exists = await CollectionSnapshot.findOne(scopeFilter).lean();
    if (exists) {
      await CollectionSnapshot.updateOne(
        { _id: exists._id },
        { $set: { totalUSD, totalEUR, perGame, cardCount, pricedCount } }
      );
      return res.json({ ok: true, updated: true });
    }

    const snapshot = await CollectionSnapshot.create({
      userId,
      listType,
      listId,
      totalUSD: Number(totalUSD) || 0,
      totalEUR: Number(totalEUR) || 0,
      perGame: typeof perGame === "object" ? perGame : {},
      cardCount: Number(cardCount) || 0,
      pricedCount: Number(pricedCount) || 0,
    });
    res.json({ ok: true, updated: false, snapshot });
  } catch (err) {
    console.error("[collection-value/snapshot] error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/collection-value/history", async (req, res) => {
  try {
    const userId = String(req.query.userId || req.clientId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });

    const reqListId   = String(req.query.listId   || "").trim();
    const listType    = reqListId ? "list" : (req.query.listType === "wishlist" ? "wishlist" : "collection");
    const filter      = { userId, listType, listId: reqListId };

    const snapshots = await CollectionSnapshot
      .find(filter)
      .sort({ createdAt: -1 })
      .limit(90)
      .lean();

    res.json(snapshots.reverse()); // chronological order for chart
  } catch (err) {
    console.error("[collection-value/history] error:", err.message);
    res.status(500).json({ error: err.message });
  }
});

// Proxy exchange rates from Frankfurter so browsers avoid CORS issues.
// Caches result in memory for 6 hours.
let _fxCache = null;
let _fxCachedAt = 0;
app.get("/api/exchange-rates", async (req, res) => {
  try {
    const TTL = 6 * 60 * 60 * 1000;
    if (_fxCache && Date.now() - _fxCachedAt < TTL) {
      return res.json(_fxCache);
    }
    const r = await fetch("https://api.frankfurter.app/latest?from=EUR&to=USD,GBP,JPY,CAD,AUD");
    if (!r.ok) return res.status(502).json({ error: "Upstream error" });
    const data = await r.json();
    _fxCache = { EUR: 1, ...data.rates };
    _fxCachedAt = Date.now();
    res.json(_fxCache);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────

app.get("/api/tcgplayer/market-price", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim();
    const game = String(req.query.game || "MTG").trim();
    const setCode = String(req.query.setCode || "").trim();
    const number = String(req.query.number || "").trim();

    if (!q) {
      return res.status(400).json({ error: "Missing q parameter." });
    }

    const price = await findTcgplayerMarketPrice({ q, game, setCode, number });
    res.json(price);
  } catch (err) {
    res.status(502).json({
      error: err?.message || "Could not fetch market price from TCGplayer.",
      source: "tcgplayer",
    });
  }
});

// ─── REST API: Cards ──────────────────────────────────────────────────────────
app.get("/api/cards", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const filter = { userId };
    if (req.query.listId) filter.listId = req.query.listId;
    else if (req.query.list) filter.list = req.query.list;
    const cards = await Card.find(filter).sort({ createdAt: -1 });
    res.json(cards);
  } catch (err) {
    console.error(`[cards] GET error:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/cards", async (req, res) => {
  try {
    if (!req.body.userId) return res.status(400).json({ error: "Missing userId" });
    const card = await Card.create(req.body);
    console.log(`[cards] POST userId=${req.body.userId} name="${req.body.name}" game=${req.body.game} id=${card._id}`);
    res.status(201).json(card);
  } catch (err) {
    console.error(`[cards] POST error userId=${req.body?.userId}:`, err.message);
    res.status(400).json({ error: err.message });
  }
});

app.put("/api/cards/:id", async (req, res) => {
  try {
    if (!req.body.userId) return res.status(400).json({ error: "Missing userId" });
    const card = await Card.findOneAndUpdate({ _id: req.params.id, userId: req.body.userId }, req.body, {
      new: true, runValidators: true,
    });
    if (!card) return res.status(404).json({ error: "Card not found" });
    console.log(`[cards] PUT id=${req.params.id} userId=${req.body.userId} name="${card.name}"`);
    res.json(card);
  } catch (err) {
    console.error(`[cards] PUT error id=${req.params.id}:`, err.message);
    res.status(400).json({ error: err.message });
  }
});

app.delete("/api/cards/:id", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const card = await Card.findOneAndDelete({ _id: req.params.id, userId });
    if (!card) return res.status(404).json({ error: "Card not found" });
    console.log(`[cards] DELETE id=${req.params.id} userId=${userId} name="${card.name}"`);
    res.json({ success: true });
  } catch (err) {
    console.error(`[cards] DELETE error id=${req.params.id}:`, err.message);
    res.status(500).json({ error: err.message });
  }
});

// ─── REST API: Share ──────────────────────────────────────────────────────────
app.post("/api/share", async (req, res) => {
  try {
    const userId = String(req.body.userId || "");
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const list = String(req.body.list || "wishlist");
    const listId = String(req.body.listId || "");
    const shareType = req.body.type === "live" ? "live" : req.body.type === "profile" ? "profile" : "snapshot";
    const code = uuidv4().replace(/-/g, "").slice(0, 6).toUpperCase();

    if (shareType === "profile") {
      const privateLists = Array.isArray(req.body.privateLists) ? req.body.privateLists : [];
      const nickname = String(req.body.nickname || "");

      // Get the current profile picture from existing profile shares
      const existingProfileShare = await Share.findOne({ userId, type: "profile" }).sort({ createdAt: -1 });
      const profilePicture = existingProfileShare?.profilePicture || "";

      // Persist a snapshot of currently shareable cards for profile shares.
      const normalizeToken = (value) => String(value || "").trim().toLowerCase();
      const privateSet = new Set(privateLists.map(normalizeToken).filter(Boolean));
      const allUserCards = await Card.find({ userId }).sort({ list: 1, createdAt: -1 }).lean();
      const profileCards = allUserCards.filter((card) => {
        if (!privateSet.size) return true;
        const cardListId = normalizeToken(card.listId);
        const cardListName = normalizeToken(card.list);
        return !privateSet.has(cardListId) && !privateSet.has(cardListName);
      });

      const share = await Share.create({
        code,
        list: "",
        listId: "",
        userId,
        type: "profile",
        cards: profileCards,
        privateLists,
        nickname,
        profilePicture
      });
      return res.status(201).json({ code: share.code, type: share.type });
    }

    if (shareType === "live") {
      const share = await Share.create({ code, list, listId, userId, type: "live", cards: [] });
      return res.status(201).json({ code: share.code, type: share.type, list: share.list, listId: share.listId });
    }

    const filter = { userId, list };
    if (listId) filter.listId = listId;
    const cards = await Card.find(filter).lean();
    if (!cards.length) return res.status(400).json({ error: `${list} is empty` });
    const share = await Share.create({ code, list, listId, userId, type: "snapshot", cards });
    res.status(201).json({ code: share.code, type: share.type, count: cards.length, list: share.list, listId: share.listId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/profile-picture", profilePictureUpload.single("profilePicture"), async (req, res) => {
  try {
    const userId = req.body.userId;
    if (!userId) return res.status(400).json({ error: "User ID required" });
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });

    // Delete old profile picture from R2 if it exists
    const oldShares = await Share.find({ userId, type: "profile" });
    for (const share of oldShares) {
      if (share.profilePicture) await deleteFromR2(share.profilePicture);
    }

    // Upload new picture to R2
    const ext = path.extname(req.file.originalname) || '.jpg';
    const key = `profile-${userId}-${Date.now()}${ext}`;
    const publicUrl = await uploadToR2(req.file.buffer, key, req.file.mimetype);

    await Share.updateMany(
      { userId, type: "profile" },
      { $set: { profilePicture: publicUrl } }
    );

    res.json({ profilePicture: publicUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/share/:code", async (req, res) => {
  try {
    const share = await Share.findOne({ code: req.params.code.toUpperCase() });
    if (!share) return res.status(404).json({ error: "Share code not found" });
    res.json(share);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/share/:code/lists", async (req, res) => {
  try {
    const share = await Share.findOne({ code: req.params.code.toUpperCase() });
    if (!share || share.type !== "profile") return res.status(404).json({ error: "Profile share not found" });
    const normalizeToken = (value) => String(value || "").trim().toLowerCase();
    const privateSet = new Set(
      (Array.isArray(share.privateLists) ? share.privateLists : [])
        .map(normalizeToken)
        .filter(Boolean)
    );
    const rows = await ListModel.find({ userId: share.userId }).lean();
    const filtered = rows
      .filter((l) => !l.isPrivate)
      .filter((l) => {
        const idTok = normalizeToken(l.listId);
        const nameTok = normalizeToken(l.name);
        return !privateSet.has(idTok) && !privateSet.has(nameTok);
      })
      .map((l) => ({
        listId: String(l.listId || ""),
        name: String(l.name || ""),
        isWishlist: !!l.isWishlist,
        logoUrl: String(l.logoUrl || ""),
      }));
    res.json(filtered);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/share/:code/cards", async (req, res) => {
  try {
    const share = await Share.findOne({ code: req.params.code.toUpperCase() });
    if (!share || (share.type !== "live" && share.type !== "profile")) return res.status(404).json({ error: "Shared cards not found" });
    const filter = { userId: share.userId };
    const normalizeToken = (value) => String(value || "").trim().toLowerCase();
    if (share.type === "live") {
      filter.list = share.list;
      if (share.listId) filter.listId = share.listId;
      const cards = await Card.find(filter).sort({ list: 1, createdAt: -1 }).lean();
      return res.json(cards);
    }

    // Profile share: prefer live cards from Card collection, but fall back to stored snapshot.
    let cards = [];
    if (share.userId) {
      cards = await Card.find(filter).sort({ list: 1, createdAt: -1 }).lean();
    }
    if (!cards.length && Array.isArray(share.cards) && share.cards.length > 0) {
      cards = [...share.cards];
    }

    const privateSet = new Set((Array.isArray(share.privateLists) ? share.privateLists : []).map(normalizeToken).filter(Boolean));
    const filteredCards = cards.filter((card) => {
      if (!privateSet.size) return true;
      const cardListId = normalizeToken(card.listId);
      const cardListName = normalizeToken(card.list);
      return !privateSet.has(cardListId) && !privateSet.has(cardListName);
    });

    // Self-heal older profile shares that were created with empty cards snapshots.
    const shouldUpdateSnapshot = !Array.isArray(share.cards)
      || share.cards.length !== filteredCards.length;
    if (shouldUpdateSnapshot) {
      await Share.updateOne({ _id: share._id }, { $set: { cards: filteredCards } });
    }

    res.json(filteredCards);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/share/:code/cards", async (req, res) => {
  try {
    const share = await Share.findOne({ code: req.params.code.toUpperCase() });
    if (!share || share.type !== "live") return res.status(404).json({ error: "Live share not found" });
    const { name, game, set, setCode, rarity, imageUrl, typeLine, notes, language, priority, apiId, number, description } = req.body;
    if (!String(name || "").trim()) return res.status(400).json({ error: "Card name is required" });
    const card = await Card.create({
      name: String(name).trim(),
      game: String(game || "MTG"),
      set: String(set || ""),
      setCode: String(setCode || ""),
      rarity: String(rarity || ""),
      imageUrl: String(imageUrl || ""),
      typeLine: String(typeLine || ""),
      notes: String(notes || ""),
      language: String(language || "EN"),
      priority: ["high","medium","low"].includes(priority) ? priority : "medium",
      apiId: String(apiId || ""),
      number: String(number || ""),
      description: String(description || ""),
      list: share.list,
      listId: share.listId || share.list,
      userId: share.userId,
      quantity: 1,
      condition: "NM",
    });
    res.status(201).json(card);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/share/:code/cards/:cardId", async (req, res) => {
  try {
    const share = await Share.findOne({ code: req.params.code.toUpperCase() });
    if (!share || share.type !== "live") return res.status(404).json({ error: "Live share not found" });
    const card = await Card.findOneAndDelete({ _id: req.params.cardId, userId: share.userId });
    if (!card) return res.status(404).json({ error: "Card not found" });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Stats ────────────────────────────────────────────────────────────────────
app.get("/api/stats", async (req, res) => {
  try {
    const userId = req.query.userId;
    const filter = { userId };
    const [totalCards, totalCopiesResult, foilCount, collectionCount, wishlistCount, listCountsAgg] = await Promise.all([
      Card.countDocuments(filter),
      Card.aggregate([{ $match: filter }, { $group: { _id: null, total: { $sum: "$quantity" } } }]),
      Card.countDocuments({ ...filter, foil: true }),
      Card.countDocuments({ ...filter, list: "collection" }),
      Card.countDocuments({ ...filter, list: "wishlist" }),
      Card.aggregate([{ $match: filter }, { $group: { _id: "$list", count: { $sum: 1 } } }]),
    ]);
    const listCounts = (listCountsAgg || []).reduce((acc, item) => {
      if (item._id) acc[item._id] = item.count;
      return acc;
    }, {});
    res.json({
      totalCards,
      totalCopies: totalCopiesResult[0]?.total || 0,
      foilCount,
      collectionCount,
      wishlistCount,
      listCounts,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── REST API: Users (profile directory) ─────────────────────────────────────
app.post("/api/users/upsert", async (req, res) => {
  try {
    const userId = String(req.body.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const nickname = String(req.body.nickname || "").trim();
    const profilePicture = String(req.body.profilePicture || "");
    const user = await User.findOneAndUpdate(
      { userId },
      { userId, nickname, nicknameLower: nickname.toLowerCase(), profilePicture },
      { new: true, upsert: true, setDefaultsOnInsert: true }
    );
    res.json({ userId: user.userId, nickname: user.nickname, profilePicture: user.profilePicture });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── Account Persistence ────────────────────────────────────────────────────
const LINK_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I

app.post("/api/account/link-code", async (req, res) => {
  try {
    const userId = String(req.body.userId || '').trim();
    if (!userId) return res.status(400).json({ error: 'Missing userId' });
    let code;
    for (let attempt = 0; attempt < 10; attempt++) {
      code = Array.from({ length: 8 }, () => LINK_CODE_CHARS[Math.floor(Math.random() * LINK_CODE_CHARS.length)]).join('');
      const exists = await LinkCode.findOne({ code });
      if (!exists) break;
    }
    const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
    await LinkCode.create({ code, userId, expiresAt });
    res.json({ code, expiresAt });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/account/adopt", async (req, res) => {
  try {
    const code = String(req.body.code || '').trim().toUpperCase();
    if (!code) return res.status(400).json({ error: 'Missing code' });
    const entry = await LinkCode.findOne({ code, used: false });
    if (!entry) return res.status(404).json({ error: 'Code not found or already used' });
    if (entry.expiresAt < new Date()) {
      await LinkCode.deleteOne({ _id: entry._id });
      return res.status(410).json({ error: 'Code has expired' });
    }
    await LinkCode.updateOne({ _id: entry._id }, { used: true });
    res.json({ userId: entry.userId });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/users/search", async (req, res) => {
  try {
    const q = String(req.query.q || "").trim().toLowerCase();
    const excludeId = String(req.query.excludeId || "");
    if (!q) return res.json([]);
    const safe = q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const filter = { nicknameLower: { $regex: safe } };
    if (excludeId) filter.userId = { $ne: excludeId };
    const users = await User.find(filter).limit(20).lean();
    res.json(users.map(u => ({ userId: u.userId, nickname: u.nickname, profilePicture: u.profilePicture })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/users/:userId", async (req, res) => {
  try {
    const user = await User.findOne({ userId: req.params.userId }).lean();
    if (!user) return res.status(404).json({ error: "User not found" });
    res.json({ userId: user.userId, nickname: user.nickname, profilePicture: user.profilePicture });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── REST API: Lists (server-side mirror for sharing / friends) ──────────────
app.put("/api/lists", async (req, res) => {
  try {
    const userId = String(req.body.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const lists = Array.isArray(req.body.lists) ? req.body.lists : [];
    const ops = [];
    const keepIds = [];
    for (const raw of lists) {
      const listId = String(raw?.listId || raw?.id || "").trim();
      if (!listId) continue;
      keepIds.push(listId);
      ops.push({
        updateOne: {
          filter: { userId, listId },
          update: {
            $set: {
              userId,
              listId,
              name: String(raw?.name || ""),
              isPrivate: !!raw?.isPrivate,
              isWishlist: !!raw?.isWishlist,
              logoUrl: String(raw?.logoUrl || ""),
            },
          },
          upsert: true,
        },
      });
    }
    if (ops.length) await ListModel.bulkWrite(ops, { ordered: false });
    await ListModel.deleteMany({ userId, listId: { $nin: keepIds } });
    const out = await ListModel.find({ userId }).lean();
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/lists", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const out = await ListModel.find({ userId }).lean();
    res.json(out);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/list-logo", listLogoUpload.single("logo"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const userId = req.body.userId || 'unknown';
    const ext = path.extname(req.file.originalname) || '.jpg';
    const key = `listlogo-${userId}-${Date.now()}${ext}`;
    const publicUrl = await uploadToR2(req.file.buffer, key, req.file.mimetype);
    res.json({ logoUrl: publicUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── REST API: Friends ───────────────────────────────────────────────────────
app.post("/api/friends/request", async (req, res) => {
  try {
    const fromUserId = String(req.body.fromUserId || "").trim();
    const toUserId = String(req.body.toUserId || "").trim();
    if (!fromUserId || !toUserId) return res.status(400).json({ error: "Missing user ids" });
    if (fromUserId === toUserId) return res.status(400).json({ error: "Cannot friend yourself" });
    if (await areFriends(fromUserId, toUserId)) return res.status(400).json({ error: "Already friends" });
    const existing = await FriendRequest.findOne({
      status: "pending",
      $or: [
        { fromUserId, toUserId },
        { fromUserId: toUserId, toUserId: fromUserId },
      ],
    });
    if (existing) return res.status(400).json({ error: "Request already exists" });
    const doc = await FriendRequest.create({ fromUserId, toUserId, status: "pending" });
    // Notify recipient
    const sender = await User.findOne({ userId: fromUserId }).lean();
    pushNotification(toUserId, "friend_request", {
      fromUserId,
      fromNickname: sender?.nickname || "",
      fromProfilePicture: sender?.profilePicture || "",
      requestId: String(doc._id),
    });
    res.status(201).json(doc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/friends/respond", async (req, res) => {
  try {
    const requestId = String(req.body.requestId || "");
    const userId = String(req.body.userId || "");
    const accept = !!req.body.accept;
    if (!requestId || !userId) return res.status(400).json({ error: "Missing parameters" });
    const doc = await FriendRequest.findById(requestId);
    if (!doc) return res.status(404).json({ error: "Request not found" });
    if (doc.toUserId !== userId) return res.status(403).json({ error: "Not the recipient" });
    if (doc.status !== "pending") return res.status(400).json({ error: "Request already handled" });
    doc.status = accept ? "accepted" : "declined";
    await doc.save();
    if (accept) {
      const [a, b] = sortPair(doc.fromUserId, doc.toUserId);
      await Friend.updateOne({ userA: a, userB: b }, { $setOnInsert: { userA: a, userB: b } }, { upsert: true });
      // Notify the requester that their request was accepted
      const accepter = await User.findOne({ userId }).lean();
      pushNotification(doc.fromUserId, "friend_accepted", {
        byUserId: userId,
        byNickname: accepter?.nickname || "",
        byProfilePicture: accepter?.profilePicture || "",
      });
    } else {
      // Notify the requester of decline (optional — type "friend_declined" can be filtered client-side)
    }
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/friends", async (req, res) => {
  try {
    const userId = String(req.query.userId || "");
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const friends = await Friend.find({ $or: [{ userA: userId }, { userB: userId }] }).lean();
    const friendIds = friends.map(f => (f.userA === userId ? f.userB : f.userA));
    const users = await User.find({ userId: { $in: friendIds } }).lean();
    const map = new Map(users.map(u => [u.userId, u]));
    res.json(friendIds.map(id => {
      const u = map.get(id) || {};
      return { userId: id, nickname: u.nickname || "", profilePicture: u.profilePicture || "" };
    }));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/friends/requests", async (req, res) => {
  try {
    const userId = String(req.query.userId || "");
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const [incoming, outgoing] = await Promise.all([
      FriendRequest.find({ toUserId: userId, status: "pending" }).sort({ createdAt: -1 }).lean(),
      FriendRequest.find({ fromUserId: userId, status: "pending" }).sort({ createdAt: -1 }).lean(),
    ]);
    const otherIds = Array.from(new Set([
      ...incoming.map(r => r.fromUserId),
      ...outgoing.map(r => r.toUserId),
    ]));
    const users = await User.find({ userId: { $in: otherIds } }).lean();
    const map = new Map(users.map(u => [u.userId, u]));
    const decorate = (r, peerId) => {
      const u = map.get(peerId) || {};
      return {
        _id: r._id, fromUserId: r.fromUserId, toUserId: r.toUserId, status: r.status,
        peerId, nickname: u.nickname || "", profilePicture: u.profilePicture || "",
        createdAt: r.createdAt,
      };
    };
    res.json({
      incoming: incoming.map(r => decorate(r, r.fromUserId)),
      outgoing: outgoing.map(r => decorate(r, r.toUserId)),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/friends/requests/:requestId", async (req, res) => {
  try {
    const userId = String(req.query.userId || "");
    const doc = await FriendRequest.findById(req.params.requestId);
    if (!doc) return res.status(404).json({ error: "Request not found" });
    if (doc.fromUserId !== userId && doc.toUserId !== userId) return res.status(403).json({ error: "Not allowed" });
    await FriendRequest.deleteOne({ _id: doc._id });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/friends/:friendId", async (req, res) => {
  try {
    const userId = String(req.query.userId || "");
    const friendId = req.params.friendId;
    if (!userId || !friendId) return res.status(400).json({ error: "Missing parameters" });
    const [a, b] = sortPair(userId, friendId);
    await Friend.deleteOne({ userA: a, userB: b });
    await FriendRequest.deleteMany({
      $or: [
        { fromUserId: userId, toUserId: friendId },
        { fromUserId: friendId, toUserId: userId },
      ],
    });
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/friends/:friendId/lists", async (req, res) => {
  try {
    const viewerId = String(req.query.viewerId || "");
    const friendId = req.params.friendId;
    if (!viewerId || !friendId) return res.status(400).json({ error: "Missing parameters" });
    if (!(await areFriends(viewerId, friendId))) return res.status(403).json({ error: "Not friends" });
    const [user, lists, cards] = await Promise.all([
      User.findOne({ userId: friendId }).lean(),
      ListModel.find({ userId: friendId, isPrivate: { $ne: true } }).lean(),
      Card.find({ userId: friendId }).sort({ createdAt: -1 }).lean(),
    ]);
    const publicListIds = new Set(lists.map(l => l.listId));
    const visibleCards = cards.filter(c => publicListIds.has(String(c.listId)));
    res.json({
      user: user
        ? { userId: user.userId, nickname: user.nickname, profilePicture: user.profilePicture }
        : { userId: friendId, nickname: "", profilePicture: "" },
      lists,
      cards: visibleCards,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── REST API: Blog / Feed ───────────────────────────────────────────────────
app.post("/api/posts/image", postImageUpload.single("image"), async (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: "No file uploaded" });
    const userId = req.body.userId || 'unknown';
    const ext = path.extname(req.file.originalname) || '.jpg';
    const key = `post-${userId}-${Date.now()}${ext}`;
    const publicUrl = await uploadToR2(req.file.buffer, key, req.file.mimetype);
    res.json({ imageUrl: publicUrl });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/posts", async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    const text = String(req.body?.text || "").trim();
    const imageUrl = String(req.body?.imageUrl || "").trim();
    const cardRefRaw = req.body?.cardRef || null;
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    if (!text && !imageUrl && !cardRefRaw) return res.status(400).json({ error: "Post is empty" });
    if (text.length > 4000) return res.status(400).json({ error: "Post text too long" });
    const cardRef = cardRefRaw && typeof cardRefRaw === "object" ? {
      apiId:    String(cardRefRaw.apiId || ""),
      name:     String(cardRefRaw.name || ""),
      imageUrl: String(cardRefRaw.imageUrl || ""),
      set:      String(cardRefRaw.set || ""),
      game:     String(cardRefRaw.game || ""),
    } : undefined;
    const doc = await Post.create({ userId, text, imageUrl, cardRef });
    // Notify followers/friends of new post
    setImmediate(async () => {
      try {
        const author = await User.findOne({ userId }).lean();
        // All friends get notified if they have newPost pref on
        const friends = await Friend.find({ $or: [{ userA: userId }, { userB: userId }] }).lean();
        const friendIds = friends.map(f => f.userA === userId ? f.userB : f.userA);
        // Also users who explicitly follow this userId
        const explicitFollowers = await NotifPrefs.find({ followedUsers: userId }).lean();
        const extraIds = explicitFollowers.map(p => p.userId);
        const recipientIds = Array.from(new Set([...friendIds, ...extraIds])).filter(id => id !== userId);
        for (const rid of recipientIds) {
          pushNotification(rid, "new_post", {
            byUserId: userId,
            byNickname: author?.nickname || "",
            byProfilePicture: author?.profilePicture || "",
            postId: String(doc._id),
            preview: (text || "").slice(0, 120),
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

app.get("/api/posts/feed", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || "50"), 10) || 50));
    const before = req.query.before ? new Date(String(req.query.before)) : null;
    const scope = String(req.query.scope || "friends");
    const ranked = String(req.query.ranked || "") === "1" || scope === "global";
    const excludeIds = String(req.query.excludeIds || "")
      .split(",").map(s => s.trim()).filter(Boolean);

    if (scope === "global" && ranked) {
      // ── Algorithmic feed ────────────────────────────────────────────────
      // Fetch a larger window of recent posts, score them, return top `limit`.
      const fetchWindow = 500;
      const query = {};
      if (before && !isNaN(+before)) query.createdAt = { $lt: before };
      if (excludeIds.length) query._id = { $nin: excludeIds };

      const [candidates, friendIds, prefs, myCards] = await Promise.all([
        Post.find(query).sort({ createdAt: -1 }).limit(fetchWindow).lean(),
        listFriendIds(userId),
        NotifPrefs.findOne({ userId }).lean(),
        // Distinct games the user collects (fast, small result)
        Card.distinct("game", { userId }),
      ]);

      const userWeights = await getUserWeights(userId);
      const topicProfile = await getTopicProfile(userId);

      const friendSet      = new Set(friendIds);
      const followedSet    = new Set((prefs?.followedUsers) || []);
      const myGamesSet     = new Set((myCards || []).filter(Boolean).map(String));

      // Users I've interacted with (liked or commented on their posts)
      const interactedSet = new Set(
        (await Post.find(
          { $or: [{ likes: userId }, { "comments.userId": userId }] },
          { userId: 1 }
        ).lean()).map(p => p.userId).filter(id => id && id !== userId)
      );

      // Impressions for just the candidate set (keeps query bounded).
      const candidateIds = candidates.map(p => String(p._id));
      const impressionRows = await Impression.find(
        { userId, postId: { $in: candidateIds } },
        { postId: 1, count: 1 }
      ).lean();
      const impressionMap = new Map(impressionRows.map(r => [r.postId, r.count || 0]));

      // ── Cold-start detection ────────────────────────────────────────────
      // A user is "cold" when we have almost no personal signal: no friends,
      // no one they follow, no past interactions. Tiny collections also count.
      // For cold users, we lean harder on engagement and any game match we
      // can find, and give a slightly slower recency decay so good older
      // posts aren't instantly buried.
      const isCold =
        friendSet.size === 0 &&
        followedSet.size === 0 &&
        interactedSet.size === 0;
      const coldWeights = {
        engagement: isCold ? 0.7 : 0.4,
        gameMatch:  isCold ? 0.45 : 0.25,
        recencyTau: isCold ? 48 : 24, // hours to half-decay
      };

      const now = Date.now();

      function scorePost(p) {
        const ageHours = Math.max(0, (now - new Date(p.createdAt).getTime()) / 36e5);
        // Exponential decay (configurable per cold-start)
        const recency = Math.max(0.02, Math.exp(-ageHours / coldWeights.recencyTau));

        const likes    = Array.isArray(p.likes)    ? p.likes.length    : 0;
        const comments = Array.isArray(p.comments) ? p.comments.length : 0;
        // Log-scaled engagement so viral posts don't dominate completely
        const engagement = Math.log(1 + likes + comments * 2);

        let affinity = 0;
        if (p.userId === userId)           affinity += 0.0;   // own posts: neutral in global
        if (friendSet.has(p.userId))       affinity += 0.6;
        if (followedSet.has(p.userId))     affinity += 0.4;
        if (interactedSet.has(p.userId))   affinity += 0.3;

        let gameMatch = 0;
        const game = p.cardRef?.game || "";
        if (game && myGamesSet.has(game))  gameMatch = coldWeights.gameMatch;

        const hasImage = p.imageUrl ? userWeights.imageBoost : 0;
        const hasCard  = p.cardRef?.apiId ? userWeights.cardBoost : 0;

        // Content similarity against the user's topic profile (cosine in [0,1]).
        // We scale into a boost comparable to other additive terms.
        const topic = topicSimilarity(p, topicProfile);
        const topicBoost = topic * 0.5;

        // Impression penalty: each prior view multiplies score by 0.6,
        // asymptoting toward ~0 after many views. Posts never fully die (a
        // sudden burst of engagement can still resurface them), just fade.
        const seen = impressionMap.get(String(p._id)) || 0;
        const repeatPenalty = Math.pow(0.6, Math.min(seen, 6));

        // Combine multiplicatively (recency gates everything) + additive boosts.
        // engagementScale is a per-user nudge toward how much raw engagement matters.
        return repeatPenalty * recency * (1 + engagement * coldWeights.engagement * userWeights.engagementScale + affinity + gameMatch + hasImage + hasCard + topicBoost);
      }

      const scored = candidates
        .map(p => ({ post: p, score: scorePost(p) }))
        .sort((a, b) => b.score - a.score);

      // Diversity cap: max 3 posts per author in the returned slice
      const perAuthor = new Map();
      const picked = [];
      for (const s of scored) {
        const uid = s.post.userId;
        const count = perAuthor.get(uid) || 0;
        if (count >= 3) continue;
        perAuthor.set(uid, count + 1);
        picked.push(s.post);
        if (picked.length >= limit) break;
      }

      const withAuthors = await attachAuthors(picked);
      return res.json(withAuthors);
    }

    // ── Simple chronological path (friends scope, or ranked=0) ──────────
    let authorIds;
    if (scope === "global") {
      authorIds = null;
    } else {
      const friendIds = await listFriendIds(userId);
      authorIds = Array.from(new Set([userId, ...friendIds]));
    }
    const query = authorIds ? { userId: { $in: authorIds } } : {};
    if (before && !isNaN(+before)) query.createdAt = { $lt: before };
    if (excludeIds.length) query._id = { $nin: excludeIds };
    const rows = await Post.find(query).sort({ createdAt: -1 }).limit(limit).lean();
    const withAuthors = await attachAuthors(rows);
    res.json(withAuthors);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Batch-log post impressions from the client (posts that scrolled into view).
// Body: { userId, postIds: ["id1","id2",...] }
app.post("/api/posts/impressions", async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    const postIds = Array.isArray(req.body?.postIds) ? req.body.postIds : [];
    if (!userId) return res.status(400).json({ error: "Missing userId" });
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

// ── Feed-event helpers for per-user weight tuning ────────────────────────────
async function logFeedEvent(userId, postDoc, kind) {
  if (!userId || !postDoc || !kind) return;
  try {
    await FeedEvent.create({
      userId,
      postId: String(postDoc._id),
      kind,
      hasImage: !!postDoc.imageUrl,
      hasCard:  !!(postDoc.cardRef && postDoc.cardRef.apiId),
      game:     postDoc.cardRef?.game || "",
      authorId: postDoc.userId || "",
    });
  } catch { /* non-critical */ }
}

// Cache of per-user weight multipliers so we don't aggregate on every request.
const userWeightCache = new Map(); // userId -> { expires, weights }
const USER_WEIGHT_TTL_MS = 5 * 60 * 1000;

async function getUserWeights(userId) {
  const now = Date.now();
  const cached = userWeightCache.get(userId);
  if (cached && cached.expires > now) return cached.weights;

  const events = await FeedEvent.find(
    { userId },
    { hasImage: 1, hasCard: 1, game: 1, kind: 1 }
  ).sort({ createdAt: -1 }).limit(200).lean();

  const n = events.length;
  const weights = {
    imageBoost: 0.1,
    cardBoost:  0.15,
    engagementScale: 1.0,
  };
  if (n >= 10) {
    const imgRatio  = events.filter(e => e.hasImage).length / n;
    const cardRatio = events.filter(e => e.hasCard).length  / n;
    // Nudge weights toward user's historical preferences: up to 2x, down to 0.4x
    weights.imageBoost = Math.min(0.3, Math.max(0.03, imgRatio * 0.4));
    weights.cardBoost  = Math.min(0.4, Math.max(0.05, cardRatio * 0.5));
    // Users who engage a lot get a slightly bolder engagement weight (loosens
    // recency's grip); quiet users keep baseline.
    weights.engagementScale = Math.min(1.5, 0.8 + Math.min(n, 150) / 300);
  }

  userWeightCache.set(userId, { expires: now + USER_WEIGHT_TTL_MS, weights });
  return weights;
}

// ── Lightweight content-similarity (TF-IDF-style) ────────────────────────────
// A stand-in for proper text embeddings. We tokenize post text + card ref,
// build a per-user "topic profile" from posts they've liked or commented on,
// and compute cosine similarity against each candidate. Swap this for real
// embeddings (OpenAI/Cohere/bge) without touching callers.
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

// Cache topic profiles: userId -> { expires, profile: Map<token,weight>, norm }
const topicProfileCache = new Map();
const TOPIC_PROFILE_TTL_MS = 10 * 60 * 1000;

async function getTopicProfile(userId) {
  const now = Date.now();
  const cached = topicProfileCache.get(userId);
  if (cached && cached.expires > now) return cached;

  // Source corpus: posts the user liked or commented on recently.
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
  // Log-dampen so a single verbose post can't dominate
  const profile = new Map();
  let sumSq = 0;
  for (const [tok, count] of tf) {
    const w = Math.log(1 + count);
    profile.set(tok, w);
    sumSq += w * w;
  }
  const norm = Math.sqrt(sumSq) || 1;
  const entry = { expires: now + TOPIC_PROFILE_TTL_MS, profile, norm, size: source.length };
  topicProfileCache.set(userId, entry);
  return entry;
}

function topicSimilarity(post, profileEntry) {
  if (!profileEntry || profileEntry.size < 3) return 0;
  const tokens = postTokens(post);
  if (!tokens.length) return 0;
  // TF for this post
  const ptf = new Map();
  for (const t of tokens) ptf.set(t, (ptf.get(t) || 0) + 1);
  let dot = 0;
  let pSumSq = 0;
  for (const [tok, count] of ptf) {
    const w = Math.log(1 + count);
    pSumSq += w * w;
    const uW = profileEntry.profile.get(tok);
    if (uW) dot += w * uW;
  }
  const pNorm = Math.sqrt(pSumSq) || 1;
  return dot / (pNorm * profileEntry.norm);
}

// Log arbitrary client-side feed interactions (card-click, expand-comments, etc.).
// Body: { userId, postId, kind }
app.post("/api/posts/feed-event", async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    const postId = String(req.body?.postId || "").trim();
    const kind   = String(req.body?.kind   || "").trim();
    if (!userId || !postId || !kind) return res.status(400).json({ error: "Missing fields" });
    const allowed = new Set(["cardClick", "expand", "like", "comment"]);
    if (!allowed.has(kind)) return res.status(400).json({ error: "Bad kind" });
    const post = await Post.findById(postId).lean();
    if (!post) return res.json({ logged: false });
    await logFeedEvent(userId, post, kind);
    // Invalidate caches so the next feed load sees updated weights/topics
    userWeightCache.delete(userId);
    topicProfileCache.delete(userId);
    res.json({ logged: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/posts/user/:userId", async (req, res) => {
  try {
    const authorId = req.params.userId;
    if (!authorId) return res.status(400).json({ error: "Missing userId" });
    const rows = await Post.find({ userId: authorId }).sort({ createdAt: -1 }).limit(100).lean();
    const withAuthors = await attachAuthors(rows);
    res.json(withAuthors);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/posts/user/:userId/replies", async (req, res) => {
  try {
    const authorId = req.params.userId;
    if (!authorId) return res.status(400).json({ error: "Missing userId" });
    const rows = await Post.find({ "comments.userId": authorId }).sort({ createdAt: -1 }).limit(100).lean();
    const withAuthors = await attachAuthors(rows);
    res.json(withAuthors);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/posts/:postId/like", async (req, res) => {
  try {
    const postId = req.params.postId;
    const userId = String(req.body?.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });
    const has = post.likes.includes(userId);
    if (has) post.likes = post.likes.filter(u => u !== userId);
    else post.likes.push(userId);
    await post.save();
    if (!has) logFeedEvent(userId, post, "like").catch(() => {});
    res.json({ liked: !has, likes: post.likes.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/posts/:postId/report", async (req, res) => {
  try {
    const postId = req.params.postId;
    const userId = String(req.body?.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });
    if (post.userId === userId) return res.status(400).json({ error: "Cannot report your own post" });
    const reason = String(req.body?.reason || '').trim().slice(0, 100);
    const notes  = String(req.body?.notes  || '').trim().slice(0, 500);
    if (!post.reports.includes(userId)) {
      post.reports.push(userId);
    }
    // Upsert reportDetails entry for this user
    const existing = (post.reportDetails || []).find(r => r.userId === userId);
    if (existing) {
      existing.reason = reason;
      existing.notes  = notes;
      existing.createdAt = new Date();
    } else {
      post.reportDetails.push({ userId, reason, notes });
    }
    await post.save();
    res.json({ reported: true, reports: post.reports.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/posts/:postId/report", async (req, res) => {
  try {
    const postId = req.params.postId;
    const userId = String(req.body?.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });
    post.reports = post.reports.filter(id => id !== userId);
    post.reportDetails = (post.reportDetails || []).filter(r => r.userId !== userId);
    await post.save();
    res.json({ reported: false, reports: post.reports.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/posts/:postId/comments", async (req, res) => {
  try {
    const postId = req.params.postId;
    const userId = String(req.body?.userId || "").trim();
    const text = String(req.body?.text || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    if (!text) return res.status(400).json({ error: "Missing text" });
    if (text.length > 1000) return res.status(400).json({ error: "Comment too long" });
    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });
    post.comments.push({ userId, text });
    await post.save();
    logFeedEvent(userId, post, "comment").catch(() => {});
    // Notify post author of new comment (unless they commented on their own post)
    if (post.userId && post.userId !== userId) {
      const commenter = await User.findOne({ userId }).lean();
      pushNotification(post.userId, "new_comment", {
        byUserId: userId,
        byNickname: commenter?.nickname || "",
        byProfilePicture: commenter?.profilePicture || "",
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

// Soft-delete a comment. Allowed if the requester is either the commenter
// (removes their own comment) or the post author (moderates their post).
// The tombstone records who removed it so the client can render distinct text.
// The original text is preserved in `originalText` so the same user can undo.
app.delete("/api/posts/:postId/comments/:commentId", async (req, res) => {
  try {
    const { postId, commentId } = req.params;
    const userId = String(req.body?.userId || req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });
    const comment = post.comments.id(commentId);
    if (!comment) return res.status(404).json({ error: "Comment not found" });
    if (comment.deleted) return res.status(400).json({ error: "Already removed" });

    let deletedBy = "";
    // If the commenter is also the post author, attribute to "author" so the
    // tombstone reads "removed by the post author" rather than "by the commenter".
    if (post.userId === userId) deletedBy = "author";
    else if (comment.userId === userId) deletedBy = "commenter";
    else return res.status(403).json({ error: "Not allowed" });

    comment.originalText = comment.text || "";
    comment.deleted = true;
    comment.deletedBy = deletedBy;
    comment.deletedAt = new Date();
    comment.text = ""; // scrub visible content
    await post.save();

    const [withAuthor] = await attachAuthors([post.toObject()]);
    res.json(withAuthor);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Restore a soft-deleted comment. Only the user who performed the deletion
// may restore it (commenter can restore their own; author can restore ones
// they moderated). Restores `text` from `originalText`.
app.post("/api/posts/:postId/comments/:commentId/restore", async (req, res) => {
  try {
    const { postId, commentId } = req.params;
    const userId = String(req.body?.userId || req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const post = await Post.findById(postId);
    if (!post) return res.status(404).json({ error: "Post not found" });
    const comment = post.comments.id(commentId);
    if (!comment) return res.status(404).json({ error: "Comment not found" });
    if (!comment.deleted) return res.status(400).json({ error: "Not removed" });

    const isCommenter = comment.userId === userId && comment.deletedBy === "commenter";
    const isAuthor = post.userId === userId && comment.deletedBy === "author";
    if (!isCommenter && !isAuthor) return res.status(403).json({ error: "Not allowed" });

    comment.text = comment.originalText || "";
    comment.originalText = "";
    comment.deleted = false;
    comment.deletedBy = "";
    comment.deletedAt = null;
    await post.save();

    const [withAuthor] = await attachAuthors([post.toObject()]);
    res.json(withAuthor);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/posts/:postId", async (req, res) => {
  try {
    const postId = req.params.postId;
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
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

// ─── REST API: Notifications ─────────────────────────────────────────────────
app.get("/api/notifications", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const sincePosts = req.query.sincePosts ? new Date(String(req.query.sincePosts)) : null;
    const sinceFriends = req.query.sinceFriends ? new Date(String(req.query.sinceFriends)) : null;
    const friendIds = await listFriendIds(userId);
    const [incomingCount, newPostsCount, newFriends] = await Promise.all([
      FriendRequest.countDocuments({ toUserId: userId, status: "pending" }),
      friendIds.length && sincePosts && !isNaN(+sincePosts)
        ? Post.countDocuments({ userId: { $in: friendIds }, createdAt: { $gt: sincePosts } })
        : Promise.resolve(0),
      sinceFriends && !isNaN(+sinceFriends)
        ? Friend.find({
            $or: [{ userA: userId }, { userB: userId }],
            createdAt: { $gt: sinceFriends },
          }).lean()
        : Promise.resolve([]),
    ]);
    const newFriendIds = (newFriends || []).map(f => (f.userA === userId ? f.userB : f.userA));
    const newFriendUsers = newFriendIds.length
      ? await User.find({ userId: { $in: newFriendIds } }).lean()
      : [];
    res.json({
      incomingRequests: incomingCount,
      newPosts: newPostsCount,
      newFriends: newFriendUsers.map(u => ({
        userId: u.userId,
        nickname: u.nickname || "",
        profilePicture: u.profilePicture || "",
      })),
      now: new Date().toISOString(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── REST API: Notification inbox ────────────────────────────────────────────
app.get("/api/notifications/inbox", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const limit = Math.min(100, Math.max(1, parseInt(String(req.query.limit || "50"), 10) || 50));
    const items = await Notification.find({ userId }).sort({ createdAt: -1 }).limit(limit).lean();
    const unreadCount = await Notification.countDocuments({ userId, read: false });
    res.json({ items, unreadCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/notifications/mark-read", async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(String) : [];
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    await Notification.updateMany(
      { userId, _id: { $in: ids } },
      { $set: { read: true } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/notifications/mark-all-read", async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    await Notification.updateMany({ userId, read: false }, { $set: { read: true } });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/notifications/clear-all", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    await Notification.deleteMany({ userId });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── REST API: Notification prefs ────────────────────────────────────────────
app.get("/api/notification-prefs", async (req, res) => {
  try {
    const userId = String(req.query.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const prefs = await NotifPrefs.findOne({ userId }).lean() || {
      userId, friendRequest: true, friendAccepted: true, newPost: true,
      newComment: true, appUpdate: true, conventionUpdate: true,
      followedUsers: [], followedConventions: [],
    };
    res.json(prefs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put("/api/notification-prefs", async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const allowed = ["friendRequest","friendAccepted","newPost","newComment","appUpdate","conventionUpdate","followedUsers","followedConventions"];
    const update = {};
    for (const key of allowed) {
      if (req.body[key] !== undefined) update[key] = req.body[key];
    }
    const prefs = await NotifPrefs.findOneAndUpdate(
      { userId },
      { $set: update },
      { upsert: true, new: true, setDefaultsOnInsert: true }
    );
    res.json(prefs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── REST API: App updates (admin) ───────────────────────────────────────────
const ADMIN_KEY = process.env.ADMIN_KEY || "";

app.get("/api/app-updates", async (req, res) => {
  try {
    const limit = Math.min(20, Math.max(1, parseInt(String(req.query.limit || "10"), 10) || 10));
    const rows = await AppUpdate.find().sort({ createdAt: -1 }).limit(limit).lean();
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/app-updates", async (req, res) => {
  try {
    const authKey = String(req.headers["x-admin-key"] || "").trim();
    if (!ADMIN_KEY || authKey !== ADMIN_KEY) return res.status(403).json({ error: "Forbidden" });
    const version = String(req.body?.version || "").trim();
    const title = String(req.body?.title || "").trim();
    const body = String(req.body?.body || "").trim();
    const notify = req.body?.notify !== false;
    if (!version || !title) return res.status(400).json({ error: "Missing version or title" });
    const doc = await AppUpdate.create({ version, title, body, notify, authorId: String(req.body?.authorId || "") });
    // Push to all users who have appUpdate pref enabled
    if (notify) {
      setImmediate(async () => {
        try {
          // All users in NotifPrefs with appUpdate !== false, or all users in User collection
          const optedOut = await NotifPrefs.find({ appUpdate: false }).distinct("userId");
          const allUsers = await User.find({ userId: { $nin: optedOut } }).distinct("userId");
          const notifs = allUsers.map(uid => ({
            userId: uid, type: "app_update", data: { version, title, body, updateId: String(doc._id) }
          }));
          if (notifs.length) await Notification.insertMany(notifs, { ordered: false });
        } catch {}
      });
    }
    res.status(201).json(doc);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─── REST API: Conventions ───────────────────────────────────────────────────
app.get("/api/conventions", async (req, res) => {
  try {
    const filter = {};
    if (String(req.query.mineOnly || "") === "1" && req.query.userId) {
      filter.userId = String(req.query.userId);
    }
    if (String(req.query.attendingOnly || "") === "1" && req.query.userId) {
      filter.attendees = String(req.query.userId);
    }
    if (req.query.region) {
      const raw = Array.isArray(req.query.region)
        ? req.query.region
        : String(req.query.region).split(",");
      const regions = raw
        .map(r => String(r).trim())
        .filter(r => CONVENTION_REGIONS.includes(r));
      if (regions.length === 1) filter.region = regions[0];
      else if (regions.length > 1) filter.region = { $in: regions };
    }
    const rows = await Convention.find(filter).sort({ startDate: 1 }).lean();
    const authorIds = rows.map(r => r.userId);
    const attendeeIds = rows.flatMap(r => Array.isArray(r.attendees) ? r.attendees : []);
    const ids = Array.from(new Set([...authorIds, ...attendeeIds]));
    const users = await User.find({ userId: { $in: ids } }).lean();
    const byId = new Map(users.map(u => [u.userId, u]));
    const toLite = (uid) => {
      const u = byId.get(uid);
      return u
        ? { userId: u.userId, nickname: u.nickname || "", profilePicture: u.profilePicture || "" }
        : { userId: uid, nickname: "", profilePicture: "" };
    };
    res.json(rows.map(r => ({
      ...r,
      attendees: Array.isArray(r.attendees) ? r.attendees : [],
      attendeeCount: Array.isArray(r.attendees) ? r.attendees.length : 0,
      attendeesInfo: (Array.isArray(r.attendees) ? r.attendees : []).map(toLite),
      author: toLite(r.userId),
    })));
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/conventions/regions", (_req, res) => {
  res.json({ regions: CONVENTION_REGIONS });
});

app.post("/api/conventions", async (req, res) => {
  try {
    const userId = String(req.body?.userId || "").trim();
    const title = String(req.body?.title || "").trim();
    const location = String(req.body?.location || "").trim();
    const regionRaw = String(req.body?.region || "").trim();
    const region = CONVENTION_REGIONS.includes(regionRaw) ? regionRaw : "Other";
    const startDate = req.body?.startDate ? new Date(String(req.body.startDate)) : null;
    const endDate = req.body?.endDate ? new Date(String(req.body.endDate)) : null;
    const url = String(req.body?.url || "").trim();
    const notes = String(req.body?.notes || "").trim();
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    if (!title) return res.status(400).json({ error: "Missing title" });
    if (!startDate || isNaN(+startDate)) return res.status(400).json({ error: "Invalid start date" });
    if (endDate && isNaN(+endDate)) return res.status(400).json({ error: "Invalid end date" });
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

app.post("/api/conventions/:id/attend", async (req, res) => {
  try {
    const id = req.params.id;
    const userId = String(req.body?.userId || "").trim();
    const attending = req.body?.attending;
    if (!userId) return res.status(400).json({ error: "Missing userId" });
    const conv = await Convention.findById(id);
    if (!conv) return res.status(404).json({ error: "Not found" });
    const set = new Set(conv.attendees || []);
    const want = attending === undefined ? !set.has(userId) : !!attending;
    if (want) set.add(userId); else set.delete(userId);
    conv.attendees = Array.from(set);
    await conv.save();
    res.json({ ok: true, attending: want, attendeeCount: conv.attendees.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/conventions/:id", async (req, res) => {
  try {
    const id = req.params.id;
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

app.get("*", (_, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

// ─── Socket.io ────────────────────────────────────────────────────────────────
io.on("connection", (socket) => {
  console.log(`  → client connected  [${socket.id}]`);
  socket.on("disconnect", () => console.log(`  ← client disconnected [${socket.id}]`));
});

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT = 3000;
connectDB().then(() =>
  server.listen(PORT, () => console.log(`\n🃏  Babel  →  http://localhost:${PORT}\n`))
);
