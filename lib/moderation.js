"use strict";
// Moderation helpers: account gating, suspension, blocking, admin auth.

const crypto = require("crypto");
const { User } = require("./db");

const REPORT_HIDE_THRESHOLD = Math.max(1, Number(process.env.REPORT_HIDE_THRESHOLD) || 3);

// Short cache so every social write does not cost a database read.
const SUSPEND_TTL_MS = 60 * 1000;
const suspendCache = new Map();

async function isSuspended(userId) {
  const now = Date.now();
  const hit = suspendCache.get(userId);
  if (hit && hit.expires > now) return hit.value;
  const user = await User.findOne({ userId }, { suspended: 1 }).lean();
  const value = !!user?.suspended;
  suspendCache.set(userId, { value, expires: now + SUSPEND_TTL_MS });
  return value;
}

function forgetSuspension(userId) {
  suspendCache.delete(userId);
}

// Social writes need a verified, non-anonymous, non-suspended account.
async function requireAccount(req, res, next) {
  const p = req.principal;
  if (!p) return res.status(401).json({ error: "Authentication required" });
  if (p.isAnonymous) {
    return res.status(403).json({ error: "Create an account to use social features", code: "ACCOUNT_REQUIRED" });
  }
  try {
    if (await isSuspended(p.userId)) {
      return res.status(403).json({ error: "This account has been suspended", code: "SUSPENDED" });
    }
  } catch (err) {
    return next(err);
  }
  next();
}

function safeEqual(a, b) {
  const ba = Buffer.from(String(a));
  const bb = Buffer.from(String(b));
  return ba.length === bb.length && crypto.timingSafeEqual(ba, bb);
}

// Admin key lives in ADMIN_KEY and is sent in the x-admin-key header. Disabled when unset.
function isAdminRequest(req) {
  const expected = String(process.env.ADMIN_KEY || "").trim();
  if (!expected) return false;
  const received = String(req.headers["x-admin-key"] || "").trim();
  return !!received && safeEqual(received, expected);
}

function requireAdmin(req, res, next) {
  if (!isAdminRequest(req)) return res.status(403).json({ error: "Forbidden" });
  next();
}

async function getBlockedIds(userId) {
  if (!userId) return [];
  const user = await User.findOne({ userId }, { blockedUsers: 1 }).lean();
  return Array.isArray(user?.blockedUsers) ? user.blockedUsers : [];
}

// True when either user has blocked the other.
async function isBlockedEitherWay(a, b) {
  if (!a || !b) return false;
  const [users] = await Promise.all([
    User.find({ userId: { $in: [a, b] } }, { userId: 1, blockedUsers: 1 }).lean(),
  ]);
  return users.some((u) => (u.userId === a && (u.blockedUsers || []).includes(b))
    || (u.userId === b && (u.blockedUsers || []).includes(a)));
}

module.exports = {
  REPORT_HIDE_THRESHOLD,
  requireAccount, requireAdmin, isAdminRequest,
  isSuspended, forgetSuspension,
  getBlockedIds, isBlockedEitherWay,
};
