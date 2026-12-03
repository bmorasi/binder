"use strict";
// Socket.io authentication and room scoping.
//
// - A verified Supabase JWT (handshake.auth.token, or the sb-access-token cookie)
//   auto-joins the socket to a room named after the user's id. Clients can no
//   longer pick their own room.
// - Anonymous sockets are allowed (shared-list viewers) but may only `watch` a
//   share by its code; they then receive a lightweight `share:changed` signal
//   and re-fetch through the normal, server-filtered share endpoints.

const { verifyJwt, AUTH_COOKIE_NAME } = require("./auth");

function readCookie(header, name) {
  const match = String(header || "").split(";").map((s) => s.trim()).find((s) => s.startsWith(`${name}=`));
  return match ? decodeURIComponent(match.slice(name.length + 1)) : "";
}

function attachSocketAuth(io, { getShare } = {}) {
  io.use(async (socket, next) => {
    const token = String(socket.handshake.auth?.token || readCookie(socket.handshake.headers?.cookie, AUTH_COOKIE_NAME) || "").trim();
    if (token) {
      try {
        const payload = await verifyJwt(token);
        const userId = String(payload.sub || "");
        if (userId) {
          socket.data.userId = userId;
          socket.join(userId);
        }
      } catch {
        // Invalid/expired token: continue as anonymous rather than failing the connection.
      }
    }
    next();
  });

  io.on("connection", (socket) => {
    socket.on("watch", async (rawCode) => {
      try {
        const code = String(rawCode || "").trim().toUpperCase();
        if (!code || code.length > 16 || !getShare) return;
        const share = await getShare(code);
        if (share && (share.type === "live" || share.type === "profile") && share.userId) {
          socket.join(`watch:${share.userId}`);
        }
      } catch {}
    });
  });
}

module.exports = { attachSocketAuth };
