require("dotenv").config();
const express     = require("express");
const http        = require("http");
const { Server }  = require("socket.io");
const cors        = require("cors");
const path        = require("path");

const { connectDB, startChangeStream } = require("./lib/db");
const { setIo } = require("./lib/socketIo");
const APP_NAME = process.env.APP_NAME || "YourAppName";

// ─── App setup ────────────────────────────────────────────────────────────────
const app    = express();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST", "PUT", "DELETE"] },
});

app.use(cors({
  origin: true,
  credentials: true,
  allowedHeaders: ["Content-Type", "X-Client-Id"],
  methods: ["GET", "POST", "PUT", "DELETE"],
}));
app.use(express.json());

// ─── Security headers ─────────────────────────────────────────────────────────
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

// ─── Client-ID resolver ───────────────────────────────────────────────────────
app.use((req, res, next) => {
  const hdr = String(req.headers["x-client-id"] || "").trim();
  if (hdr) {
    req.clientId = hdr;
    if (req.query && !req.query.userId) req.query.userId = hdr;
    if (req.body  && typeof req.body === "object" && !req.body.userId) req.body.userId = hdr;
  } else {
    req.clientId =
      String((req.body && req.body.userId) || req.query.userId || "").trim();
  }
  next();
});

app.use(express.static(path.join(__dirname, "public")));

// ─── Route modules ────────────────────────────────────────────────────────────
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

// ─── SPA fallback ─────────────────────────────────────────────────────────────
app.get("*", (_, res) => res.sendFile(path.join(__dirname, "public", "index.html")));

// ─── Socket.io ────────────────────────────────────────────────────────────────
setIo(io);

io.on("connection", (socket) => {
  console.log(`  -> client connected  [${socket.id}]`);

  // Clients emit 'join' with their userId so the server can target them directly.
  socket.on("join", (userId) => {
    if (userId && typeof userId === "string" && userId.length < 200) {
      socket.join(userId);
    }
  });

  socket.on("disconnect", () => console.log(`  <- client disconnected [${socket.id}]`));
});

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
connectDB().then(() => {
  startChangeStream(io);
  server.listen(PORT, () => console.log(`\n  ${APP_NAME}  ->  http://localhost:${PORT}\n`));
});
