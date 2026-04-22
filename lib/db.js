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
  createdAt: { type: Date,    default: Date.now, index: true },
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

// ─── Two named Mongoose connections ──────────────────────────────────────────
// coreConn   → MONGODB_URI        (Card, List, Share, User, LinkCode)
// socialConn → MONGODB_URI_SOCIAL (Post, Friend, FriendRequest, Convention,
//                                   Notification, NotifPrefs, AppUpdate)
const coreConn   = mongoose.createConnection();
const socialConn = mongoose.createConnection();

const Card               = coreConn.model("Card",               cardSchema);
const Share              = coreConn.model("Share",              shareSchema);
const User               = coreConn.model("User",               userSchema);
const ListModel          = coreConn.model("List",               listSchema);
const LinkCode           = coreConn.model("LinkCode",           linkCodeSchema);
const CollectionSnapshot = coreConn.model("CollectionSnapshot", collectionSnapshotSchema);
const CardImageHash      = coreConn.model("CardImageHash",      cardImageHashSchema);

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
async function connectDB() {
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
}

// ─── Change stream (pass the Socket.io `io` instance) ────────────────────────
function startChangeStream(io) {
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
    setTimeout(() => startChangeStream(io), 5000);
  });
  console.log("✓ Change stream active");
}

module.exports = {
  // connections (rarely needed directly)
  coreConn,
  socialConn,
  // core models
  Card,
  Share,
  User,
  ListModel,
  LinkCode,
  CollectionSnapshot,
  CardImageHash,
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
