require("dotenv").config();

const express = require("express");
const http = require("http");
const cors = require("cors");
const { Server } = require("socket.io");

const { connectDB, startChangeStream, Share } = require("./lib/db");
const { attachSocketAuth } = require("./lib/socketAuth");

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: { origin: true, credentials: true, methods: ["GET", "POST"] },
});

const BRIDGE_TOKEN = String(process.env.REALTIME_BRIDGE_TOKEN || "").trim();

app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: "1mb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "realtime-bridge" });
});

app.post("/internal/publish", (req, res) => {
  const token = String(req.headers["x-bridge-token"] || "").trim();
  if (!BRIDGE_TOKEN || token !== BRIDGE_TOKEN) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const event = String(req.body?.event || "").trim();
  const room = String(req.body?.room || "").trim();
  const payload = req.body?.payload ?? {};
  if (!event) return res.status(400).json({ error: "Missing event" });

  if (room) io.to(room).emit(event, payload);
  else io.emit(event, payload);

  return res.json({ ok: true });
});

attachSocketAuth(io, { getShare: (code) => Share.findOne({ code }).select("type userId").lean() });

const PORT = Number(process.env.PORT || 4000);

connectDB().then(() => {
  startChangeStream(io);
  server.listen(PORT, () => {
    console.log(`[realtime-bridge] listening on :${PORT}`);
  });
});