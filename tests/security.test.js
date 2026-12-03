"use strict";
// Regression tests for the Phase 1 security fixes. They need no database:
// every request here is rejected (or served) before any query runs.
process.env.SUPABASE_JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.CRON_SECRET = "";
delete process.env.SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.ALLOW_LEGACY_CLIENT_ID;

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { Server } = require("socket.io");
const { io: connect } = require("socket.io-client");

const { createApp } = require("../lib/createApp");
const { attachSocketAuth } = require("../lib/socketAuth");

let server, base, ioServer;

async function signToken(sub, extra = {}) {
  const { SignJWT } = await import("jose");
  const key = Buffer.from(process.env.SUPABASE_JWT_SECRET, "utf8");
  return new SignJWT({ role: "authenticated", ...extra })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(sub)
    .setIssuedAt()
    .setExpirationTime("1h")
    .sign(key);
}

test.before(async () => {
  server = http.createServer(createApp());
  ioServer = new Server(server, { cors: { origin: true } });
  attachSocketAuth(ioServer, { getShare: async (code) => (code === "LIVE1" ? { type: "live", userId: "owner" } : null) });
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => { ioServer.close(); server.close(); });

const get = (path, headers = {}, method = "GET") => fetch(base + path, { method, headers });

test("app and health endpoints are served", async () => {
  assert.equal((await get("/")).status, 200);
  assert.equal((await get("/healthz")).status, 200);
});

test("user data routes reject unauthenticated and spoofed requests", async () => {
  for (const [path, headers] of [
    ["/api/cards", {}],
    ["/api/cards", { "X-Client-Id": "victim" }],
    ["/api/stats?userId=victim", {}],
    ["/api/stats", { "X-Client-Id": "victim" }],
  ]) {
    const res = await get(path, headers);
    assert.equal(res.status, 401, `${path} with ${JSON.stringify(headers)}`);
  }
});

test("scanner requires a signed-in, non-anonymous account", async () => {
  assert.equal((await get("/api/scan-card", { "X-Client-Id": "victim" }, "POST")).status, 401);
  const anon = await signToken("anon-user", { is_anonymous: true });
  assert.equal((await get("/api/scan-card", { Authorization: `Bearer ${anon}` }, "POST")).status, 401);
});

test("cron endpoint fails closed and ignores URL tokens", async () => {
  assert.equal((await get("/api/cron/prices")).status, 503);
  process.env.CRON_SECRET = "s3cret";
  try {
    assert.equal((await get("/api/cron/prices?token=s3cret")).status, 401);
    assert.equal((await get("/api/cron/prices", { Authorization: "Bearer wrong" })).status, 401);
  } finally {
    process.env.CRON_SECRET = "";
  }
});

test("a valid token identifies the user; a forged one does not", async () => {
  const token = await signToken("user-1");
  const ok = await (await get("/api/auth/session/check", { Authorization: `Bearer ${token}` })).json();
  assert.equal(ok.userId, "user-1");
  const bad = await (await get("/api/auth/session/check", { Authorization: `Bearer ${token}x` })).json();
  assert.equal(bad.userId, undefined);
});

test("claim-legacy needs auth and validates the legacy id", async () => {
  const post = (body, headers = {}) => fetch(base + "/api/account/claim-legacy", {
    method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
  });
  assert.equal((await post({ legacyId: "abc" })).status, 401);
  const token = await signToken("user-1");
  assert.equal((await post({ legacyId: "" }, { Authorization: `Bearer ${token}` })).status, 400);
  assert.equal((await post({ legacyId: "user-1" }, { Authorization: `Bearer ${token}` })).status, 400);
});

function waitFor(socket, event, ms = 400) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(null), ms);
    socket.once(event, (payload) => { clearTimeout(t); resolve(payload); });
  });
}

test("sockets only receive events for their own verified room", async () => {
  const token = await signToken("user-1");
  const owner = connect(base, { auth: { token }, transports: ["websocket"] });
  const anon = connect(base, { transports: ["websocket"] });
  await Promise.all([waitFor(owner, "connect", 2000), waitFor(anon, "connect", 2000)]);
  anon.emit("join", "user-1"); // old behaviour: client picks its own room
  await new Promise((r) => setTimeout(r, 100));

  const ownerGot = waitFor(owner, "card:created");
  const anonGot = waitFor(anon, "card:created");
  ioServer.to("user-1").emit("card:created", { _id: "c1" });
  assert.deepEqual(await ownerGot, { _id: "c1" });
  assert.equal(await anonGot, null, "anonymous socket must not receive another user's cards");
  owner.close(); anon.close();
});

test("share viewers get a change signal only for shares they watch", async () => {
  const viewer = connect(base, { transports: ["websocket"] });
  await waitFor(viewer, "connect", 2000);
  viewer.emit("watch", "LIVE1");
  await new Promise((r) => setTimeout(r, 150));
  const got = waitFor(viewer, "share:changed");
  ioServer.to("watch:owner").emit("share:changed", { userId: "owner" });
  assert.deepEqual(await got, { userId: "owner" });
  const other = waitFor(viewer, "share:changed");
  ioServer.to("watch:somebody-else").emit("share:changed", {});
  assert.equal(await other, null);
  viewer.close();
});
