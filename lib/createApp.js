require("dotenv").config();
require("./supabaseEnv");
const express = require("express");
const cors = require("cors");
const cookieParser = require("cookie-parser");
const path = require("path");
const rateLimit = require("express-rate-limit");
const { optionalAuth, legacyClientIdAllowed } = require("./auth");
const fs = require("fs");

const ROUTER_ASYNC_METHODS = ["use", "all", "get", "post", "put", "patch", "delete", "options", "head"];

function wrapAsyncHandler(handler) {
  if (typeof handler !== "function" || handler.length === 4) {
    return handler;
  }

  return function wrappedHandler(req, res, next) {
    try {
      const result = handler(req, res, next);
      if (result && typeof result.then === "function") {
        result.catch(next);
      }
    } catch (error) {
      next(error);
    }
  };
}

function wrapAsyncHandlers(items) {
  return items.map((item) => {
    if (Array.isArray(item)) {
      return wrapAsyncHandlers(item);
    }
    return wrapAsyncHandler(item);
  });
}

function patchExpressRouter() {
  if (express.Router.__asyncPatched) {
    return;
  }

  const originalRouter = express.Router;
  function patchedRouter(...args) {
    const router = originalRouter(...args);

    for (const method of ROUTER_ASYNC_METHODS) {
      const originalMethod = router[method];
      if (typeof originalMethod !== "function") continue;

      router[method] = function patchedMethod(...handlers) {
        return originalMethod.call(this, ...wrapAsyncHandlers(handlers));
      };
    }

    return router;
  }

  Object.assign(patchedRouter, originalRouter);
  patchedRouter.__asyncPatched = true;
  express.Router = patchedRouter;
}

function isApiRequest(req) {
  return String(req.path || req.url || "").startsWith("/api/");
}

function escapeHtmlScriptValue(value) {
  return JSON.stringify(String(value || "")).replace(/</g, "\\u003c");
}

function buildClientConfigScript() {
  const realtimeBridgeUrl = String(process.env.REALTIME_BRIDGE_URL || "").trim();
  const supabaseUrl = String(process.env.SUPABASE_URL || "").trim();
  const supabaseAnonKey = String(process.env.SUPABASE_ANON_KEY || "").trim();
  const captchaSiteKey = String(process.env.CAPTCHA_SITE_KEY || "").trim();
  return `<script>window.__APP_CONFIG = Object.assign({}, window.__APP_CONFIG, { realtimeBridgeUrl: ${escapeHtmlScriptValue(realtimeBridgeUrl)}, supabaseUrl: ${escapeHtmlScriptValue(supabaseUrl)}, supabaseAnonKey: ${escapeHtmlScriptValue(supabaseAnonKey)}, captchaSiteKey: ${escapeHtmlScriptValue(captchaSiteKey)} });</script>`;
}

function renderInjectedIndexHtml(indexHtml) {
  const configScript = buildClientConfigScript();
  if (indexHtml.includes("</head>")) {
    return indexHtml.replace("</head>", `${configScript}\n</head>`);
  }
  return `${configScript}\n${indexHtml}`;
}

function createApp(options = {}) {
  const enableSpaFallback = options.enableSpaFallback !== false;
  patchExpressRouter();
  const app = express();
  const publicDir = path.join(__dirname, "..", "public");
  const indexPath = path.join(publicDir, "index.html");
  const rawIndexHtml = fs.readFileSync(indexPath, "utf8");

  function sendIndexHtml(_req, res) {
    res.type("html").send(renderInjectedIndexHtml(rawIndexHtml));
  }

  // Render (and most hosts) sit behind one proxy hop; needed for correct client IPs.
  app.set("trust proxy", 1);

  const limiter = (windowMs, max) => rateLimit({
    windowMs, max, standardHeaders: true, legacyHeaders: false,
    message: { error: "Too many requests, please slow down." },
  });
  app.use("/api/", limiter(60 * 1000, 300));
  app.use(["/api/scan-card", "/api/feedback", "/api/auth", "/api/account"], limiter(60 * 1000, 20));

  app.use(cors({
    origin: true,
    credentials: true,
    allowedHeaders: ["Content-Type", "X-Client-Id", "Authorization", "X-Price-Source"],
    exposedHeaders: ["X-Request-Id"],
    methods: ["GET", "POST", "PUT", "DELETE"],
  }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());
  app.use(require("./priceSource").priceSourceMiddleware);

  // Security headers
  app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Permissions-Policy", "camera=(self), microphone=(), geolocation=()");
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com https://cdn.socket.io https://docs.opencv.org https://js.hcaptcha.com https://*.hcaptcha.com",
        "worker-src 'self' blob:",
        "frame-src 'self' https://*.hcaptcha.com https://hcaptcha.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://*.hcaptcha.com https://hcaptcha.com",
        "font-src 'self' https://fonts.gstatic.com data:",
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

  // Client-ID resolver: derive req.clientId from the X-Client-Id header only.
  // Body/query userId fields are NOT trusted for authorization — routes must use
  // resolveUserId(req) from lib/auth to get the canonical actor identity.
  // The header is spoofable, so it is ignored unless the temporary migration
  // flag ALLOW_LEGACY_CLIENT_ID=1 is set. A verified JWT always wins.
  app.use((req, res, next) => {
    req.clientId = legacyClientIdAllowed()
      ? String(req.headers["x-client-id"] || "").trim()
      : "";
    next();
  });
  app.use(optionalAuth);

  app.get("/healthz", (_req, res) => res.json({ ok: true }));
  app.get("/", sendIndexHtml);
  app.get("/index.html", sendIndexHtml);

  app.use(express.static(publicDir, { index: false }));

  app.use(require("../routes/auth"));
  app.use(require("../routes/cards"));
  app.use(require("../routes/decks"));
  app.use(require("../routes/sharing"));
  // Mounted before users: /api/users/blocks must not be captured by /api/users/:userId.
  app.use(require("../routes/moderation"));
  app.use(require("../routes/users"));
  app.use(require("../routes/friends"));
  app.use(require("../routes/posts"));
  app.use(require("../routes/notifications"));
  app.use(require("../routes/conventions"));
  app.use(require("../routes/valuation"));
  app.use(require("../routes/search"));
  app.use(require("../routes/feedback"));
  app.use(require("../routes/cron"));

  if (enableSpaFallback) {
    app.get("*", sendIndexHtml);
  }

  app.use((error, req, res, next) => {
    if (res.headersSent) {
      return next(error);
    }

    const status = Number(error?.status || error?.statusCode || 500);
    console.error("[app] request failed:", error?.stack || error?.message || error);

    if (isApiRequest(req)) {
      const payload = {
        error: error?.code || "internal_server_error",
        message: String(error?.message || "Unexpected server error"),
      };

      if (process.env.NODE_ENV !== "production") {
        payload.stack = String(error?.stack || "");
      }

      return res.status(status).json(payload);
    }

    return res.status(status).type("text/plain").send("Internal Server Error");
  });

  return app;
}

module.exports = { createApp };