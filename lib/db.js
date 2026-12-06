// ─── Database: Mongoose connections + schemas + models ─────────────────────────
// Two named connections keep core data (cards, users, lists, shares) isolated
// from social data (posts, friends, notifications, conventions) so each can
// point to a different MongoDB cluster in production.

const mongoose = require("mongoose");

// ─── Schemas ──────────────────────────────────────────────────────────────────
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
    cardId:    { type: String, required: true, trim: true },
    groupId:   { type: String, required: true, trim: true },
    oracleId:  { type: String, default: "", trim: true },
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
    stackKey:        { type: String, default: "" },
  },
  { timestamps: true }
);
cardSchema.index({ userId: 1, listId: 1, cardId: 1, stackKey: 1 }, { unique: true });
cardSchema.index({ userId: 1, groupId: 1 });
cardSchema.index({ userId: 1, oracleId: 1 });

const userSchema = new mongoose.Schema({
  userId:         { type: String, required: true, unique: true, index: true },
  nickname:       { type: String, default: "" },
  nicknameLower:  { type: String, default: "", index: true },
  profilePicture: { type: String, default: "" },
  settings:       { type: Object, default: {} },
  plan:           { type: String, enum: ['free', 'premium'], default: 'free' },
  scanCount:      { type: Number, default: 0 },
  scanDate:       { type: String, default: '' },  // 'YYYY-MM-DD'
  isAdmin:         { type: Boolean, default: false },  // may use the admin tools without the ADMIN_KEY
  suspended:       { type: Boolean, default: false },
  suspendedReason: { type: String, default: '' },
  suspendedAt:     { type: Date, default: null },
  blockedUsers:    { type: [String], default: [] },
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

const deckCardSchema = new mongoose.Schema({
  apiId:      { type: String, default: "", trim: true },
  cardId:     { type: String, default: "", trim: true },
  name:       { type: String, default: "", trim: true },
  set:        { type: String, default: "", trim: true },
  setCode:    { type: String, default: "", trim: true },
  number:     { type: String, default: "", trim: true },
  rarity:     { type: String, default: "", trim: true },
  typeLine:   { type: String, default: "", trim: true },
  description:{ type: String, default: "", trim: true },
  imageUrl:   { type: String, default: "", trim: true },
  color:      { type: String, default: "", trim: true },
  cost:       { type: Number, default: null },
  power:      { type: Number, default: null },
  domains:    { type: [String], default: [] },
  section:    { type: String, default: "", trim: true },
  quantity:   { type: Number, default: 1, min: 1 },
}, { _id: true });

const deckSchema = new mongoose.Schema({
  userId:      { type: String, required: true, index: true },
  name:        { type: String, required: true, trim: true, maxlength: 80 },
  game:        { type: String, default: "One Piece", trim: true },
  format:      { type: String, default: "", trim: true, maxlength: 60 },
  description: { type: String, default: "", trim: true, maxlength: 1000 },
  lastOpenedAt: { type: Date, default: Date.now, index: true },
  thumbnailPosition: { type: String, default: "50% 50%", trim: true, maxlength: 32 },
  faceCardEntryId: { type: String, default: "", trim: true },
  cards:       { type: [deckCardSchema], default: [] },
}, { timestamps: true });
deckSchema.index({ userId: 1, updatedAt: -1 });
deckSchema.index({ userId: 1, lastOpenedAt: -1, updatedAt: -1 });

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
  deckRef:    {
    deckId:    { type: String, default: "" },
    shareCode: { type: String, default: "" },
    shareUrl:  { type: String, default: "" },
    name:      { type: String, default: "" },
    game:      { type: String, default: "" },
    format:    { type: String, default: "" },
    imageUrl:  { type: String, default: "" },
    cardCount: { type: Number, default: 0 },
  },
  likes:      { type: [String], default: [] },
  hidden:     { type: Boolean, default: false },   // auto-hidden after enough reports
  reports:    { type: [String], default: [] },
  reportDetails: [{
    userId:    { type: String, required: true },
    reason:    { type: String, default: '' },
    notes:     { type: String, default: '', maxlength: 500 },
    createdAt: { type: Date, default: Date.now },
  }],
  comments:   [{
    userId:      { type: String, required: true },
    text:        { type: String, default: '', maxlength: 1000 },
    createdAt:   { type: Date, default: Date.now },
    deleted:     { type: Boolean, default: false },
    deletedBy:   { type: String, enum: ['', 'commenter', 'author'], default: '' },
    deletedAt:   { type: Date, default: null },
    originalText:{ type: String, default: '' },
  }],
}, { timestamps: true });
postSchema.index({ userId: 1, createdAt: -1 });

const CONVENTION_REGIONS = ["North America", "Europe", "Asia", "Oceania"];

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

const deckShareSchema = new mongoose.Schema({
  code:        { type: String, required: true, unique: true, uppercase: true },
  userId:      { type: String, required: true, index: true },
  deckId:      { type: String, required: true, index: true },
  name:        { type: String, default: "" },
  game:        { type: String, default: "" },
  format:      { type: String, default: "" },
  description: { type: String, default: "" },
  thumbnailPosition: { type: String, default: "50% 50%", trim: true, maxlength: 32 },
  cards:       { type: [Object], default: [] },
  createdAt:   { type: Date, default: Date.now, expires: 60 * 60 * 24 * 30 },
});
deckShareSchema.index({ userId: 1, createdAt: -1 });

const linkCodeSchema = new mongoose.Schema({
  code:      { type: String, required: true, unique: true, uppercase: true },
  userId:    { type: String, required: true, index: true },
  expiresAt: { type: Date, required: true },
  used:      { type: Boolean, default: false },
});
linkCodeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

const notificationSchema = new mongoose.Schema({
  userId:    { type: String, required: true, index: true },
  type:      { type: String, required: true },
  read:      { type: Boolean, default: false },
  data:      { type: Object, default: {} },
}, { timestamps: true });
notificationSchema.index({ userId: 1, createdAt: -1 });
notificationSchema.index({ userId: 1, read: 1 });

const appUpdateSchema = new mongoose.Schema({
  version:   { type: String, required: true },
  title:     { type: String, required: true, maxlength: 200 },
  body:      { type: String, default: "", maxlength: 2000 },
  notify:    { type: Boolean, default: true },
  authorId:  { type: String, default: "" },
}, { timestamps: true });

const collectionSnapshotSchema = new mongoose.Schema({
  userId:      { type: String, required: true, index: true },
  listType:    { type: String, enum: ['collection', 'wishlist', 'list'], default: 'collection' },
  listId:      { type: String, default: '' },
  totalUSD:    { type: Number, default: 0 },
  totalEUR:    { type: Number, default: 0 },
  perGame:     { type: Object, default: {} },
  cardCount:   { type: Number, default: 0 },
  pricedCount: { type: Number, default: 0 },
  // Which price source the totals were computed with; history is shown per source.
  priceSource: { type: String, enum: ['auto', 'cardmarket', 'tcgplayer'], default: 'auto' },
}, { timestamps: true });
collectionSnapshotSchema.index({ userId: 1, createdAt: -1 });
collectionSnapshotSchema.index({ userId: 1, listType: 1, listId: 1, createdAt: -1 });

const notifPrefsSchema = new mongoose.Schema({
  userId:          { type: String, required: true, unique: true, index: true },
  friendRequest:   { type: Boolean, default: true },
  friendAccepted:  { type: Boolean, default: true },
  newPost:         { type: Boolean, default: true },
  newComment:      { type: Boolean, default: true },
  appUpdate:       { type: Boolean, default: true },
  conventionUpdate:{ type: Boolean, default: true },
  followedUsers:   { type: [String], default: [] },
  followedConventions: { type: [String], default: [] },
});

// One-time record that a legacy browser/device ID has been moved to a verified account.
const legacyClaimSchema = new mongoose.Schema({
  legacyId:  { type: String, required: true, unique: true },
  userId:    { type: String, required: true, index: true },
  moved:     { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true });

const feedbackSchema = new mongoose.Schema({
  userId:    { type: String, default: '' },
  message:   { type: String, required: true, maxlength: 2000 },
  category:  { type: String, enum: ['general', 'bug', 'feature', 'other'], default: 'general' },
  userAgent: { type: String, default: '' },
}, { timestamps: true });
feedbackSchema.index({ createdAt: -1 });

const impressionSchema = new mongoose.Schema({
  userId:     { type: String, required: true, index: true },
  postId:     { type: String, required: true, index: true },
  count:      { type: Number, default: 1 },
  lastSeenAt: { type: Date,   default: Date.now },
}, { timestamps: true });
impressionSchema.index({ userId: 1, postId: 1 }, { unique: true });
impressionSchema.index({ lastSeenAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 30 });

const feedEventSchema = new mongoose.Schema({
  userId: { type: String, required: true, index: true },
  postId: { type: String, required: true },
  kind:   { type: String, required: true },
  hasImage:  { type: Boolean, default: false },
  hasCard:   { type: Boolean, default: false },
  game:      { type: String,  default: "" },
  authorId:  { type: String,  default: "" },
  createdAt: { type: Date,    default: Date.now },
});
feedEventSchema.index({ createdAt: 1 }, { expireAfterSeconds: 60 * 60 * 24 * 60 });

const cardImageHashSchema = new mongoose.Schema({
  game:       { type: String, required: true },
  apiId:      { type: String, required: true },
  imageUrl:   { type: String },
  dhash:      { type: String },
  hashSize:   { type: Number, default: 8 },
  computedAt: { type: Date,   default: Date.now },
});
cardImageHashSchema.index({ game: 1, apiId: 1 }, { unique: true });
cardImageHashSchema.index({ dhash: 1 });

const catalogSetSchema = new mongoose.Schema({
  game: { type: String, required: true },
  setKey: { type: String, required: true },
  setCode: { type: String, default: "" },
  setName: { type: String, default: "" },
  // main | starter | special | promo | other (lib/catalogCategories.js classifySet)
  setType: { type: String, default: "" },
  setLogo: { type: String, default: "" },
  releaseDate: { type: Date, default: null },
  languageAvailability: { type: [String], default: [] },
  providerSetIds: { type: Object, default: {} },
}, { timestamps: true, collection: "catalog_sets" });
catalogSetSchema.index({ game: 1, setKey: 1 }, { unique: true });
catalogSetSchema.index({ game: 1, setCode: 1 });

const catalogCardSchema = new mongoose.Schema({
  game: { type: String, required: true },
  oracleKey: { type: String, required: true },
  canonicalCode: { type: String, default: "" },
  canonicalName: { type: String, default: "" },
  normalizedName: { type: String, default: "", index: true },
  color: { type: String, default: "" },
  power: { type: Number, default: null },
  cost: { type: Number, default: null },
  counter: { type: Number, default: null },
  rarityHint: { type: String, default: "" },
  cardType: { type: String, default: "" },
  // Main type across games: Creature, Trainer, Character, Leader, Unit... (lib/catalogRarity.js)
  primaryType: { type: String, default: "" },
  // The source's own category when it has one (Pokémon: Pokemon / Trainer / Energy).
  cardCategory: { type: String, default: "" },
  subtypes: { type: [String], default: [] },
  names: { type: Map, of: String, default: {} },
  effects: { type: Map, of: String, default: {} },
  imageUrls: { type: Map, of: String, default: {} },
  providerIds: { type: Object, default: {} },
  aliases: { type: [String], default: [] },
  searchTokens: { type: [String], default: [] },
  gameplayAttributes: { type: Object, default: {} },
}, { timestamps: true, collection: "catalog_cards" });
catalogCardSchema.index({ game: 1, oracleKey: 1 }, { unique: true });
catalogCardSchema.index({ canonicalCode: 1 });
catalogCardSchema.index({ searchTokens: 1 });

const catalogPrintingSchema = new mongoose.Schema({
  game: { type: String, required: true },
  printingKey: { type: String, required: true },
  oracleKey: { type: String, required: true, index: true },
  setKey: { type: String, required: true },
  number: { type: String, default: "" },
  releaseDate: { type: Date, default: null },
  images: { type: Object, default: {} },
  providerPrintIds: { type: Object, default: {} },
  metadata: { type: Object, default: {} },
}, { timestamps: true, collection: "catalog_printings" });
catalogPrintingSchema.index({ game: 1, printingKey: 1 }, { unique: true });
catalogPrintingSchema.index({ setKey: 1, number: 1 });

const catalogVariantSchema = new mongoose.Schema({
  game: { type: String, required: true },
  variantKey: { type: String, required: true },
  printingKey: { type: String, required: true },
  language: { type: String, default: "en" },
  finish: { type: String, default: "normal" },
  rarity: { type: String, default: "" },
  edition: { type: String, default: "standard" },
  artVersion: { type: String, default: "v1" },
  artVariantLabel: { type: String, default: "" },
  variantLabel: { type: String, default: "" },
  // Standard version category (lib/catalogCategories.js); displayOrder follows it.
  category: { type: String, default: "" },
  displayOrder: { type: Number, default: 10 },
  // Consistent rarity name and sort rank (lib/catalogRarity.js); raw `rarity` is kept for keys.
  rarityLabel: { type: String, default: "" },
  rarityRank: { type: Number, default: 0 },
  providerVariantIds: { type: Object, default: {} },
  links: { type: Object, default: {} },
  imageOverride: { type: Object, default: {} },
  price: { type: Object, default: { sources: {} } },
  priceStatus: { type: Object, default: { status: "pending" } },
  // Compact tuples [epochSeconds, cents, pairCode] (legacy objects still readable).
  // See lib/priceHistory.js. Always decode before sending to clients.
  priceHistory: { type: [mongoose.Schema.Types.Mixed], default: [] },
}, { timestamps: true, collection: "catalog_variants" });
catalogVariantSchema.index({ game: 1, variantKey: 1 }, { unique: true });
catalogVariantSchema.index({ printingKey: 1, language: 1, finish: 1, rarity: 1, edition: 1, artVersion: 1 });

// ─── Two named Mongoose connections ──────────────────────────────────────────
// coreConn   → MONGODB_URI        (Card, List, Share, User, LinkCode)
// socialConn → MONGODB_URI_SOCIAL (Post, Friend, FriendRequest, Convention,
//                                   Notification, NotifPrefs, AppUpdate)
const coreConn   = mongoose.createConnection();
const socialConn = mongoose.createConnection();
const catalogConn = mongoose.createConnection();

const Card               = coreConn.model("Card",               cardSchema);
const Share              = coreConn.model("Share",              shareSchema);
const DeckShare          = coreConn.model("DeckShare",          deckShareSchema);
const User               = coreConn.model("User",               userSchema);
const ListModel          = coreConn.model("List",               listSchema);
const Deck               = coreConn.model("Deck",               deckSchema);
const LinkCode           = coreConn.model("LinkCode",           linkCodeSchema);
const CollectionSnapshot = coreConn.model("CollectionSnapshot", collectionSnapshotSchema);
const Feedback           = coreConn.model("Feedback",           feedbackSchema);
const LegacyClaim        = coreConn.model("LegacyClaim",        legacyClaimSchema);
const CardImageHash      = coreConn.model("CardImageHash",      cardImageHashSchema);

const CatalogSet      = catalogConn.model("CatalogSet",      catalogSetSchema);
const CatalogCard     = catalogConn.model("CatalogCard",     catalogCardSchema);
const CatalogPrinting = catalogConn.model("CatalogPrinting", catalogPrintingSchema);
const CatalogVariant  = catalogConn.model("CatalogVariant",  catalogVariantSchema);

const FriendRequest = socialConn.model("FriendRequest", friendRequestSchema);
const Friend        = socialConn.model("Friend",        friendSchema);
const Post          = socialConn.model("Post",          postSchema);
const Convention    = socialConn.model("Convention",    conventionSchema);
const Notification  = socialConn.model("Notification",  notificationSchema);
const AppUpdate     = socialConn.model("AppUpdate",     appUpdateSchema);
const NotifPrefs    = socialConn.model("NotifPrefs",    notifPrefsSchema);
const Impression    = socialConn.model("Impression",    impressionSchema);
const FeedEvent     = socialConn.model("FeedEvent",     feedEventSchema);

// ─── DB connection ────────────────────────────────────────────────────────────
let connectPromise = null;

// The shared catalog database is only needed while some game has no catalog of its own. Once every
// game has its own MONGODB_URI_CATALOG_<GAME> (and CATALOG_PER_GAME=1) it is never opened, so the
// old shared cluster can be deleted.
function sharedCatalogNeeded(env = process.env) {
  const { KNOWN_GAMES, uriForGame, perGameEnabled } = require("./catalogUri");
  return !(perGameEnabled(env) && KNOWN_GAMES.every((game) => uriForGame(game, env)));
}

function allConnectionsReady() {
  const conns = sharedCatalogNeeded() ? [coreConn, socialConn, catalogConn] : [coreConn, socialConn];
  return conns.every((conn) => conn.readyState === 1);
}

async function connectDB() {
  if (allConnectionsReady()) return;
  if (connectPromise) {
    await connectPromise;
    return;
  }

  const isDev = process.env.NODE_ENV === "development";
  const coreUri   = (isDev ? process.env.MONGODB_URI_DEV        : process.env.MONGODB_URI)        || "mongodb://localhost:27017/tcg-vault";
  const socialUri = (isDev ? process.env.MONGODB_URI_DEV_SOCIAL : process.env.MONGODB_URI_SOCIAL) || coreUri;
  const catalogUri = (isDev ? process.env.MONGODB_URI_DEV_CATALOG : process.env.MONGODB_URI_CATALOG) || coreUri;
  if (isDev) console.log("⚙️  Using development databases");

  connectPromise = (async () => {
    const tasks = [];
    if (coreConn.readyState === 0) tasks.push(coreConn.openUri(coreUri));
    if (socialConn.readyState === 0) tasks.push(socialConn.openUri(socialUri));
    if (sharedCatalogNeeded() && catalogConn.readyState === 0) tasks.push(catalogConn.openUri(catalogUri));
    if (tasks.length) await Promise.all(tasks);
  })();

  try {
    await connectPromise;
  } finally {
    connectPromise = null;
  }

  console.log("✓ MongoDB core connected");
  console.log("✓ MongoDB social connected");
  if (sharedCatalogNeeded()) console.log("✓ MongoDB catalog connected");
  else console.log("• Shared catalog database not used (every game has its own)");
}

// ─── Change stream (pass the Socket.io `io` instance) ────────────────────────
function startChangeStream(io) {
  const cs = Card.watch([], { fullDocument: "updateLookup" });
  cs.on("change", ({ operationType, fullDocument, documentKey }) => {
    if (operationType === "delete") {
      // The owner is unknown on delete; only an opaque ObjectId is sent.
      io.emit("card:deleted", { _id: documentKey._id.toString() });
      return;
    }
    const ownerId = String(fullDocument?.userId || "");
    if (!ownerId) return;
    if (operationType === "insert") io.to(ownerId).emit("card:created", fullDocument);
    else if (operationType === "update" || operationType === "replace") io.to(ownerId).emit("card:updated", fullDocument);
    io.to(`watch:${ownerId}`).emit("share:changed", { userId: ownerId });
  });
  cs.on("error", (err) => {
    console.warn("Change stream error:", err.message);
    setTimeout(() => startChangeStream(io), 5000);
  });
  console.log("✓ Change stream active");
}

module.exports = {
  // catalog schemas, exported so lib/catalogStore.js can bind them to per-game connections
  catalogSchemas: {
    CatalogSet: catalogSetSchema,
    CatalogCard: catalogCardSchema,
    CatalogPrinting: catalogPrintingSchema,
    CatalogVariant: catalogVariantSchema,
  },
  // connections (rarely needed directly)
  coreConn,
  socialConn,
  catalogConn,
  sharedCatalogNeeded,
  // core models
  Card,
  Share,
  DeckShare,
  User,
  ListModel,
  Deck,
  LinkCode,
  CollectionSnapshot,
  Feedback,
  LegacyClaim,
  CardImageHash,
  // catalog models
  CatalogSet,
  CatalogCard,
  CatalogPrinting,
  CatalogVariant,
  // social models
  FriendRequest,
  Friend,
  Post,
  Convention,
  Notification,
  AppUpdate,
  NotifPrefs,
  Impression,
  FeedEvent,
  // constants
  CONVENTION_REGIONS,
  // startup helpers
  connectDB,
  startChangeStream,
};
