// ─── Routes: Authentication session management ────────────────────────────────
// Handles token exchange (Supabase access token → HttpOnly cookie), logout,
// and session inspection.  The frontend calls POST /api/auth/session after
// Supabase's own login flow returns an access token.

"use strict";

const { Router } = require("express");
const { requireAuth, optionalAuth, AUTH_COOKIE_NAME, verifyJwt } = require("../lib/auth");

const router = Router();

const IS_PROD = process.env.NODE_ENV === "production";

// Cookie options shared by set / clear operations
const COOKIE_BASE_OPTS = {
  httpOnly: true,
  secure: IS_PROD,
  sameSite: "Strict",
  path: "/",
};

// ── POST /api/auth/session ─────────────────────────────────────────────────────
// Exchange a Supabase access token for a server-managed HttpOnly cookie session.
// Body: { accessToken: string }
// The token is verified before the cookie is set – we never trust unverified JWTs.
router.post("/api/auth/session", async (req, res) => {
  const body = req.body || {};
  const accessToken = typeof body.accessToken === "string" ? body.accessToken.trim() : "";
  if (!accessToken) {
    return res.status(400).json({ error: "accessToken is required" });
  }

  let payload;
  try {
    payload = await verifyJwt(accessToken);
  } catch (err) {
    const msg = String(err?.message || err?.code || "");
    if (msg.includes("expired") || err?.code === "ERR_JWT_EXPIRED") {
      return res.status(401).json({ error: "Token expired", code: "TOKEN_EXPIRED" });
    }
    return res.status(401).json({ error: "Invalid token", code: "INVALID_TOKEN" });
  }

  // Set cookie expiry to match the token's own expiry time
  const nowMs = Date.now();
  const tokenExpMs = Number(payload.exp || 0) * 1000;
  const maxAge = tokenExpMs > nowMs ? tokenExpMs - nowMs : 0;

  if (maxAge <= 0) {
    return res.status(401).json({ error: "Token already expired", code: "TOKEN_EXPIRED" });
  }

  res.cookie(AUTH_COOKIE_NAME, accessToken, { ...COOKIE_BASE_OPTS, maxAge });

  return res.json({
    ok: true,
    userId: String(payload.sub || ""),
    email: String(payload.email || ""),
  });
});

// ── DELETE /api/auth/session ───────────────────────────────────────────────────
// Logout: clear the auth cookie.  Client should also call Supabase signOut()
// to invalidate the token on the provider side.
router.delete("/api/auth/session", (_req, res) => {
  res.clearCookie(AUTH_COOKIE_NAME, COOKIE_BASE_OPTS);
  return res.json({ ok: true });
});

// ── GET /api/auth/session/check ───────────────────────────────────────────────
// Silent session probe — always returns 200 so the browser never logs a 401.
// Returns { userId, email, role } when a valid cookie is present, {} otherwise.
router.get("/api/auth/session/check", optionalAuth, (req, res) => {
  if (req.principal) {
    const { userId, email, role, isAnonymous } = req.principal;
    return res.json({ userId, email, role, isAnonymous: !!isAnonymous });
  }
  return res.json({});
});

// ── GET /api/auth/session ──────────────────────────────────────────────────────
// Return the current authenticated user's info.  Returns 401 if not logged in.
router.get("/api/auth/session", requireAuth, (req, res) => {
  const { userId, email, role } = req.principal;
  return res.json({ userId, email, role });
});

module.exports = router;
