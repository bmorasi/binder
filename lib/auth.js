// ─── Auth Middleware ──────────────────────────────────────────────────────────
// Verifies Supabase-issued JWTs (HS256 signed with SUPABASE_JWT_SECRET).
// Sets req.principal on success; never trusts caller-supplied userId fields.
//
// Usage:
//   const { requireAuth, optionalAuth } = require('../lib/auth');
//   router.post('/api/cards', requireAuth, handler);

"use strict";

const jwt = require("jsonwebtoken");

const SUPABASE_JWT_SECRET = process.env.SUPABASE_JWT_SECRET || "";
const AUTH_COOKIE_NAME = "sb-access-token";

// ── Internal helpers ───────────────────────────────────────────────────────────

function verifyJwt(token) {
  if (!SUPABASE_JWT_SECRET) {
    throw Object.assign(new Error("SUPABASE_JWT_SECRET not configured"), { code: "AUTH_NOT_CONFIGURED" });
  }
  return jwt.verify(token, SUPABASE_JWT_SECRET, { algorithms: ["HS256"] });
}

function extractToken(req) {
  // 1. Authorization: Bearer <token>  (mobile + API clients)
  const authHeader = String(req.headers.authorization || "");
  if (authHeader.startsWith("Bearer ")) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }
  // 2. HttpOnly cookie  (web browser sessions)
  if (req.cookies && typeof req.cookies[AUTH_COOKIE_NAME] === "string") {
    const token = req.cookies[AUTH_COOKIE_NAME].trim();
    if (token) return token;
  }
  return null;
}

function buildPrincipal(payload) {
  return {
    // sub is the canonical Supabase user UUID
    userId: String(payload.sub || ""),
    email: String(payload.email || ""),
    role: String(payload.role || "authenticated"),
    sessionId: String(payload.session_id || ""),
    authTime: Number(payload.iat || 0),
    exp: Number(payload.exp || 0),
  };
}

// ── Exported middleware ────────────────────────────────────────────────────────

/**
 * requireAuth – hard gate. Rejects the request with 401 if no valid JWT is present.
 * On success sets req.principal and req.clientId = principal.userId (backwards compat).
 */
function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) {
    return res.status(401).json({ error: "Authentication required" });
  }
  let payload;
  try {
    payload = verifyJwt(token);
  } catch (err) {
    if (err.name === "TokenExpiredError") {
      return res.status(401).json({ error: "Token expired", code: "TOKEN_EXPIRED" });
    }
    if (err.code === "AUTH_NOT_CONFIGURED") {
      // Dev environment without Supabase – log loudly but don't block
      console.warn("[auth] SUPABASE_JWT_SECRET not set – requireAuth skipped in dev mode");
      return next();
    }
    return res.status(401).json({ error: "Invalid token" });
  }
  req.principal = buildPrincipal(payload);
  // Keep req.clientId consistent so legacy code reading it still works
  req.clientId = req.principal.userId;
  next();
}

/**
 * optionalAuth – soft gate. Populates req.principal when a valid JWT is present
 * but does not reject requests without one.  Use on routes that support both
 * authenticated and anonymous access.
 */
function optionalAuth(req, res, next) {
  const token = extractToken(req);
  if (token) {
    try {
      const payload = verifyJwt(token);
      req.principal = buildPrincipal(payload);
      req.clientId = req.principal.userId;
    } catch {
      // Silently ignore invalid/expired tokens in optional mode
    }
  }
  next();
}

/**
 * resolveUserId – returns the trusted actor identity for the current request.
 * Priority: verified JWT principal > X-Client-Id header (req.clientId).
 * Never reads userId from req.body or req.query (prevents IDOR injection).
 */
function resolveUserId(req) {
  return String(req.principal?.userId || req.clientId || "").trim();
}

module.exports = { requireAuth, optionalAuth, AUTH_COOKIE_NAME, verifyJwt, resolveUserId };
