// ─── Auth Middleware ──────────────────────────────────────────────────────────
// Verifies Supabase-issued JWTs. Verification priority:
//   1. JWKS (RS256/ES256) via Supabase's /.well-known/jwks.json  ← new signing keys
//   2. Legacy HS256 via SUPABASE_JWT_SECRET (if explicitly set)
//   3. Supabase client getUser() – network fallback
// Sets req.principal on success; never trusts caller-supplied userId fields.
//
// Usage:
//   const { requireAuth, optionalAuth } = require('../lib/auth');
//   router.post('/api/cards', requireAuth, handler);

"use strict";

require("./supabaseEnv");
const SUPABASE_URL         = process.env.SUPABASE_URL         || "";
const SUPABASE_JWT_SECRET  = process.env.SUPABASE_JWT_SECRET  || "";
const AUTH_COOKIE_NAME = "sb-access-token";

// ── Lazy ESM import of jose (pure ES Module – cannot be require()'d) ──────────
let _josePromise = null;
function getJose() {
  if (!_josePromise) _josePromise = import("jose");
  return _josePromise;
}

// ── JWKS remote key set (cached, refreshed on key rotation) ──────────────────
let _jwks = null;
async function getJwks() {
  if (!_jwks && SUPABASE_URL) {
    const { createRemoteJWKSet } = await getJose();
    _jwks = createRemoteJWKSet(new URL(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`));
  }
  return _jwks;
}

// ── Internal helpers ───────────────────────────────────────────────────────────

/**
 * Verify via JWKS (asymmetric RS256/ES256) – works with Supabase new signing keys.
 */
async function verifyViaJwks(token) {
  const jwks = await getJwks();
  if (!jwks) throw Object.assign(new Error("SUPABASE_URL not configured"), { code: "AUTH_NOT_CONFIGURED" });
  const { jwtVerify } = await getJose();
  const { payload } = await jwtVerify(token, jwks, { algorithms: ["RS256", "ES256"] });
  return payload;
}

/**
 * Verify via legacy HS256 secret (SUPABASE_JWT_SECRET).
 * Only used if SUPABASE_JWT_SECRET is explicitly set in env.
 */
async function verifyViaSecret(token) {
  const { createSecretKey } = require("crypto");
  const { jwtVerify } = await getJose();
  const key = createSecretKey(Buffer.from(SUPABASE_JWT_SECRET, "utf8"));
  const { payload } = await jwtVerify(token, key, { algorithms: ["HS256"] });
  return payload;
}

/**
 * Verify token via Supabase client getUser() – network fallback.
 */
async function verifyViaSupabase(token) {
  const { supabase } = require("./supabase");
  if (!supabase) throw new Error("Supabase client not configured");
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) throw Object.assign(new Error(error?.message || "Invalid token"), { code: "INVALID_TOKEN" });
  const user = data.user;
  return { sub: user.id, email: user.email || "", role: "authenticated", session_id: "", iat: 0, exp: 0 };
}

/**
 * Verify a JWT using the best available method.
 * Returns the decoded payload or throws.
 */
async function verifyJwt(token) {
  // 1. JWKS (asymmetric RS256/ES256) – preferred for new Supabase projects
  if (SUPABASE_URL) {
    try {
      return await verifyViaJwks(token);
    } catch (jwksErr) {
      // Fall through to next method – JWKS may not cover HS256 tokens
    }
  }
  // 2. Legacy HS256 secret
  if (SUPABASE_JWT_SECRET) {
    try {
      return await verifyViaSecret(token);
    } catch (secretErr) {
      // Fall through to network fallback
    }
  }
  // 3. Supabase client getUser() – network fallback (works for all token types)
  if (SUPABASE_URL) {
    return verifyViaSupabase(token);
  }
  // No auth provider configured
  throw Object.assign(
    new Error("Auth not configured: set SUPABASE_URL or SUPABASE_JWT_SECRET"),
    { code: "AUTH_NOT_CONFIGURED" }
  );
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
    isAnonymous: payload.is_anonymous === true,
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
  verifyJwt(token).then((payload) => {
    req.principal = buildPrincipal(payload);
    req.clientId = req.principal.userId;
    next();
  }).catch((err) => {
    const msg = String(err?.message || err?.code || "");
    if (err?.code === "AUTH_NOT_CONFIGURED") {
      return res.status(503).json({ error: "Auth not configured", code: "AUTH_NOT_CONFIGURED" });
    }
    if (msg.includes("expired") || err?.code === "ERR_JWT_EXPIRED") {
      return res.status(401).json({ error: "Token expired", code: "TOKEN_EXPIRED" });
    }
    res.status(401).json({ error: "Invalid token" });
  });
}

/**
 * optionalAuth – soft gate. Populates req.principal when a valid JWT is present
 * but does not reject requests without one.  Use on routes that support both
 * authenticated and anonymous access.
 */
function optionalAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) return next();
  verifyJwt(token).then((payload) => {
    req.principal = buildPrincipal(payload);
    req.clientId = req.principal.userId;
    next();
  }).catch(() => next());
}

/**
 * resolveUserId – returns the trusted actor identity for the current request.
 * Priority: verified JWT principal > X-Client-Id header (req.clientId).
 * Never reads userId from req.body or req.query (prevents IDOR injection).
 */
function resolveUserId(req) {
  // req.clientId is only populated from the X-Client-Id header when
  // ALLOW_LEGACY_CLIENT_ID=1 (see createApp). Otherwise it equals the verified
  // principal's userId or is empty.
  return String(req.principal?.userId || req.clientId || "").trim();
}

function legacyClientIdAllowed() {
  return String(process.env.ALLOW_LEGACY_CLIENT_ID || "").trim() === "1";
}

module.exports = { requireAuth, optionalAuth, AUTH_COOKIE_NAME, verifyJwt, resolveUserId, extractToken, legacyClientIdAllowed };
