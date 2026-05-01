// ─── socketIo singleton ────────────────────────────────────────────────────────
// Holds the Socket.io server instance so route modules and lib helpers can emit
// events without circular-requiring server.js.
//
// Usage:
//   // In server.js (startup):
//   require('./lib/socketIo').setIo(io);
//
//   // Anywhere else:
//   const { getIo } = require('./lib/socketIo');
//   const io = getIo();
//   if (io) io.to(userId).emit('notif:new', payload);

let _io = null;

function setIo(io) {
  _io = io;
}

function getIo() {
  return _io;
}

module.exports = { setIo, getIo };
