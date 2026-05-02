require("dotenv").config();
const http        = require("http");
const { Server }  = require("socket.io");

const { connectDB, startChangeStream } = require("./lib/db");
const { setIo } = require("./lib/socketIo");
const { createApp } = require("./lib/createApp");
const APP_NAME = process.env.APP_NAME || "YourAppName";

// ─── App setup ────────────────────────────────────────────────────────────────
const app    = createApp();
const server = http.createServer(app);
const io     = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST", "PUT", "DELETE"] },
});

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
