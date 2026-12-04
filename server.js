require("dotenv").config();
const http        = require("http");
const { Server }  = require("socket.io");

const { connectDB, startChangeStream, Share } = require("./lib/db");
const { attachSocketAuth } = require("./lib/socketAuth");
const { setIo } = require("./lib/socketIo");
const { createApp } = require("./lib/createApp");
const APP_NAME = process.env.APP_NAME;

// ─── App setup ────────────────────────────────────────────────────────────────
const app    = createApp();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: true, credentials: true, methods: ["GET", "POST"] },
});

// ─── Socket.io ────────────────────────────────────────────────────────────────
setIo(io);

// Rooms are assigned from the verified JWT, never from client-supplied ids.
attachSocketAuth(io, { getShare: (code) => Share.findOne({ code }).select("type userId").lean() });

// ─── Start ────────────────────────────────────────────────────────────────────
const PORT = process.env.PORT || 3000;
connectDB().then(() => require('./lib/cardStack').migrateCardStacks(require('./lib/db').Card)).then(() => require('./lib/catalogStore').connectGameCatalogs()).then(() => {
  startChangeStream(io);
  server.listen(PORT, () => console.log(`\n  ${APP_NAME}  ->  http://localhost:${PORT}\n`));
});
