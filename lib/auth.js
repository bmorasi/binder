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

const { createRemoteJWKSet, jwtVerify } = require("jose");

const SUPABASE_URL         = process.env.SUPABASE_URL         || "";
const SUPABASE_JWT_SECRET  = process.env.SUPABASE_JWT_SECRET  || "";
const AUTH_COOKIE_NAME = "sb-access-token";

// ── JWKS remote key set (cached by jose, refreshed on key rotation) ────────────
let _jwks = null;
function getJwks() {
  if (!_jwks && SUPABASE_URL) {
    _jwks = createRemoteJWKSet(new URL(`${SUPABASE_URL}/auth/v1/.well-known/jwks.json`));
  }
  return _jwks;
}

// ── Internal helpers ───────────────────────────────────────────────────────────

/**
 * Verify via JWKS (asymmetric RS256/ES256) – works with Supabase new signing keys.
 */
async function verifyViaJwks(token) {
  const jwks = getJwks();
  if (!jwks) throw Object.assign(new Error("SUPABASE_URL not configured"), { code: "AUTH_NOT_CONFIGURED" });
  const { payload } = await jwtVerify(token, jwks, { algorithms: ["RS256", "ES256"] });
  return payload;
}

/**
 * Verify via legacy HS256 secret (SUPABASE_JWT_SECRET).
 * Only used if SUPABASE_JWT_SECRET is explicitly set in env.
 */
async function verifyViaSecret(token) {
  const { createSecretKey } = require("crypto");
  const { jwtVerify: jwtVerifySecret } = require("jose");
  const key = createSecretKey(Buffer.from(SUPABASE_JWT_SECRET, "utf8"));
  const { payload } = await jwtVerifySecret(token, key, { algorithms: ["HS256"] });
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
  // 1. JWKS (new signing keys) – preferred
  if (SUPABASE_URL) {
    return verifyViaJwks(token);
  }
  // 2. Legacy HS256 secret
  if (SUPABASE_JWT_SECRET) {
    return verifyViaSecret(token);
  }
  // 3. Network fallback
  return verifyViaSupabase(token);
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
  verifyJwt(token).then((payload) => {
    req.principal = buildPrincipal(payload);
    req.clientId = req.principal.userId;
    next();
  }).catch((err) => {
    const msg = String(err?.message || err?.code || "");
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
  return String(req.principal?.userId || req.clientId || "").trim();
}

module.exports = { requireAuth, optionalAuth, AUTH_COOKIE_NAME, verifyJwt, resolveUserId };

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
