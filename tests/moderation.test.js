"use strict";
// Moderation access control. Every request here is rejected before any database query.
process.env.SUPABASE_JWT_SECRET = "test-secret-test-secret-test-secret-123";
process.env.ADMIN_KEY = "admin-test-key";
delete process.env.SUPABASE_URL;
delete process.env.NEXT_PUBLIC_SUPABASE_URL;
delete process.env.ALLOW_LEGACY_CLIENT_ID;

const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const { createApp } = require("../lib/createApp");

let server, base;
async function token(sub, extra = {}) {
  const { SignJWT } = await import("jose");
  return new SignJWT({ role: "authenticated", ...extra })
    .setProtectedHeader({ alg: "HS256" }).setSubject(sub).setIssuedAt().setExpirationTime("1h")
    .sign(Buffer.from(process.env.SUPABASE_JWT_SECRET, "utf8"));
}
const call = (method, path, headers = {}, body) => fetch(base + path, {
  method, headers: { "Content-Type": "application/json", ...headers }, body: body ? JSON.stringify(body) : undefined,
});

test.before(async () => {
  server = http.createServer(createApp());
  await new Promise((r) => server.listen(0, r));
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(() => server.close());

const SOCIAL_WRITES = [
  ["POST", "/api/posts", { text: "hi" }],
  ["POST", "/api/posts/abc/like"],
  ["POST", "/api/posts/abc/report", { reason: "spam" }],
  ["POST", "/api/posts/abc/comments", { text: "hi" }],
  ["DELETE", "/api/posts/abc"],
  ["POST", "/api/friends/request", { toUserId: "x" }],
  ["POST", "/api/conventions", { title: "t", userId: "victim" }],
  ["POST", "/api/conventions/abc/attend", { attending: true, userId: "victim" }],
  ["POST", "/api/users/blocks/someone"],
  ["GET", "/api/users/blocks"],
];

test("social writes need a signed-in account (401 with no token)", async () => {
  for (const [m, p, b] of SOCIAL_WRITES) {
    const res = await call(m, p, {}, b);
    assert.equal(res.status, 401, `${m} ${p}`);
  }
});

test("anonymous accounts cannot use social writes (403 ACCOUNT_REQUIRED)", async () => {
  const anon = await token("anon-1", { is_anonymous: true });
  for (const [m, p, b] of SOCIAL_WRITES) {
    const res = await call(m, p, { Authorization: `Bearer ${anon}` }, b);
    assert.equal(res.status, 403, `${m} ${p}`);
    assert.equal((await res.json()).code, "ACCOUNT_REQUIRED");
  }
});

test("admin endpoints are closed without the admin key", async () => {
  for (const [m, p] of [
    ["GET", "/api/admin/reports"],
    ["POST", "/api/admin/posts/abc/dismiss"],
    ["POST", "/api/admin/posts/abc/remove"],
    ["POST", "/api/admin/users/u1/suspend"],
    ["POST", "/api/admin/users/u1/unsuspend"],
    ["DELETE", "/api/admin/conventions/abc"],
  ]) {
    assert.equal((await call(m, p)).status, 403, `${m} ${p} no key`);
    assert.equal((await call(m, p, { "x-admin-key": "wrong" })).status, 403, `${m} ${p} wrong key`);
  }
  // a regular user's token is not an admin credential either
  const user = await token("user-1");
  assert.equal((await call("GET", "/api/admin/reports", { Authorization: `Bearer ${user}` })).status, 403);
});

test("admin endpoints are disabled entirely when ADMIN_KEY is unset", async () => {
  const saved = process.env.ADMIN_KEY;
  process.env.ADMIN_KEY = "";
  try {
    assert.equal((await call("GET", "/api/admin/reports", { "x-admin-key": "" })).status, 403);
    assert.equal((await call("GET", "/api/admin/reports", { "x-admin-key": "anything" })).status, 403);
  } finally {
    process.env.ADMIN_KEY = saved;
  }
});
