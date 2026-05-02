require("dotenv").config();
const express = require("express");
const cors = require("cors");
const path = require("path");

function createApp(options = {}) {
  const enableSpaFallback = options.enableSpaFallback !== false;
  const app = express();

  app.use(cors({
    origin: true,
    credentials: true,
    allowedHeaders: ["Content-Type", "X-Client-Id"],
    methods: ["GET", "POST", "PUT", "DELETE"],
  }));
  app.use(express.json());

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
        "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://cdn.jsdelivr.net https://unpkg.com https://cdnjs.cloudflare.com",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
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

  // Client-ID resolver
  app.use((req, res, next) => {
    const hdr = String(req.headers["x-client-id"] || "").trim();
    if (hdr) {
      req.clientId = hdr;
      if (req.query && !req.query.userId) req.query.userId = hdr;
      if (req.body && typeof req.body === "object" && !req.body.userId) req.body.userId = hdr;
    } else {
      req.clientId = String((req.body && req.body.userId) || req.query.userId || "").trim();
    }
    next();
  });

  app.use(express.static(path.join(__dirname, "public")));

  app.use(require("./routes/cards"));
  app.use(require("./routes/sharing"));
  app.use(require("./routes/users"));
  app.use(require("./routes/friends"));
  app.use(require("./routes/posts"));
  app.use(require("./routes/notifications"));
  app.use(require("./routes/conventions"));
  app.use(require("./routes/valuation"));
  app.use(require("./routes/search"));
  app.use(require("./routes/feedback"));

  if (enableSpaFallback) {
    app.get("*", (_, res) => res.sendFile(path.join(__dirname, "public", "index.html")));
  }

  return app;
}

module.exports = { createApp };
