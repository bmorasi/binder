// ─── Social utilities: friendship, notifications, author enrichment ────────────

const { User, Friend, FriendRequest, Notification, NotifPrefs } = require("./db");
const { publishRealtime } = require("./realtimeBridge");

// ─── Notification ──────────────────────────────────────────────────────────────
async function pushNotification(userId, type, data = {}) {
  try {
    if (!userId) return;
    const prefs = await NotifPrefs.findOne({ userId }).lean();
    const prefKey = {
      friend_request:   "friendRequest",
      friend_accepted:  "friendAccepted",
      new_post:         "newPost",
      new_comment:      "newComment",
      app_update:       "appUpdate",
      convention_update:"conventionUpdate",
    }[type];
    if (prefKey && prefs && prefs[prefKey] === false) return;
    const notif = await Notification.create({ userId, type, data });
    await publishRealtime({ event: "notif:new", room: userId, payload: notif });
  } catch (err) {
    console.error("[social] pushNotification failed:", err);
  }
}

// ─── Friendship helpers ────────────────────────────────────────────────────────
function sortPair(a, b) {
  return String(a) < String(b) ? [String(a), String(b)] : [String(b), String(a)];
}

async function areFriends(userA, userB) {
  if (!userA || !userB || userA === userB) return false;
  const [a, b] = sortPair(userA, userB);
  return !!(await Friend.findOne({ userA: a, userB: b }).lean());
}

async function listFriendIds(userId) {
  if (!userId) return [];
  const rows = await Friend.find({ $or: [{ userA: userId }, { userB: userId }] }).lean();
  return rows.map(r => (r.userA === userId ? r.userB : r.userA));
}

// ─── Author enrichment ─────────────────────────────────────────────────────────
async function attachAuthors(posts) {
  const postIds    = posts.map(p => p.userId);
  const commentIds = posts.flatMap(p => (p.comments || []).map(c => c.userId));
  const ids        = Array.from(new Set([...postIds, ...commentIds]));
  const users      = await User.find({ userId: { $in: ids } }).lean();
  const byId       = new Map(users.map(u => [u.userId, u]));

  return posts.map(p => {
    const u = byId.get(p.userId);
    return {
      ...p,
      author: u
        ? { userId: u.userId, nickname: u.nickname || "", profilePicture: u.profilePicture || "" }
        : { userId: p.userId, nickname: "", profilePicture: "" },
      comments: (p.comments || []).map(c => {
        const cu = byId.get(c.userId);
        const { originalText, ...safe } = c;
        return { ...safe, authorNickname: cu?.nickname || "" };
      }),
    };
  });
}

module.exports = { pushNotification, sortPair, areFriends, listFriendIds, attachAuthors };
