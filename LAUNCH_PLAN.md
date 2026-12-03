# Babel Launch and Overhaul Plan

Decisions so far: launch **web only** first, host on **Render free plus GitHub Actions crons**, work in the order **launch blockers, then backend, then frontend (Vite + React, ported component by component)**. Must-have features: collection/wishlist/search/prices, AI scanner, deck builder, socials/friends/conventions.

Audit date: 2026-12-03. Findings below come from reading the code and running `npm audit`. Nothing has been run against production, so items marked "verify" need a check on the live system.

## Audit findings

### Critical: fix before any public launch

1. **User identity can be spoofed.** `resolveUserId()` in `lib/auth.js` falls back to the `X-Client-Id` header. `routes/cards.js` (all CRUD) and `routes/users.js` use it instead of `requireAuth`. Anyone who knows or guesses a user ID can read, edit or delete that user's collection.
2. **Realtime leaks every user's cards.** `startChangeStream` in `lib/db.js:445-451` calls `io.emit(...)` for each card insert, update and delete, so every connected client receives every user's card documents. `server.js` also lets any socket join any user's room via `join(userId)` with no check, and Socket.io CORS is `*`.
3. **Cron endpoint fails open.** `requireCronAuth` in `routes/cron.js` lets everyone in when `CRON_SECRET` is unset. It also accepts the secret as a `?token=` query parameter, which ends up in logs.
4. **Scan limit is bypassable.** `/api/scan-card` limits by `req.clientId`, which is the spoofable header. Rotating the header gives unlimited scans billed to your Anthropic key. It also has no per-IP limit.
5. **Dependencies.** `npm audit --omit=dev` reports 14 vulnerabilities, 2 critical and 7 high. Direct ones are `mongoose` (critical), `multer` and `sharp` (high). `ws`, `socket.io-parser`, `engine.io`, `body-parser` and `proxy-addr` are transitive. Most are fixed by `npm audit fix`. Some need a version bump and a regression run.
6. **No rate limiting or security middleware** anywhere (no `express-rate-limit`, no `helmet`). CORS is `origin: true` with credentials. The CSP allows `unsafe-inline` and `unsafe-eval`, which the in-browser Babel setup requires; the Vite build in Phase 3 removes that need.

### High

7. **No tests and no CI** for the app. The only workflows are the two sync jobs. Nothing runs on a PR.
8. **Upstream sync was failing** (Scryfall 400, Riftbound 403). The header fix was merged in bmorasi/binder#1 but is unverified. The Riftbound 403 may be IP blocking and need a different approach.
9. **Catalog rollout never completed.** Every box in `CATALOG_PROD_ROLLOUT.md` is unchecked. Verify whether production runs with `CATALOG_SEARCH_READS_ENABLED` and `CATALOG_SET_READS_ENABLED` on.
10. **Deployment config conflicts.** `render.yaml` and `vercel.json` both exist. Cron schedules are triplicated across Render, Vercel and GitHub Actions. `render.yaml` uses the paid `starter` plan and runs two services. Vercel cannot host Socket.io or Change Streams.
11. **Database size risk.** Atlas M0 free is 512 MB. Verify catalog, variants and price-history size before committing to free hosting.
12. **Stale documentation.** The README and parity doc describe a Gemini mock scanner. The code uses Anthropic vision (`ANTHROPIC_API_KEY`). The README also says there is no price cron, which is wrong.

### Medium

13. `routes/search.js` is 3,179 lines. It mixes search, sets, scanning, pricing and Anthropic calls. `routes/decks.js` is 1,290 lines.
14. The web client has no build step (in-browser Babel, CDN scripts). `DeckBuilderTab.js` is 3,063 lines.
15. The deck builder backend is complete (CRUD, validate, import/export, share), but it has no tests and no mobile screen. Its web UI needs a QA pass.
16. Socials has no admin or moderation tooling beyond user reports. Verify before opening to the public: blocking, report review, content removal.
17. Mobile has 9 open parity gaps and is out of scope for the first launch.

## Phases

### Phase 1: Launch blockers (target: safe to expose publicly)

1. Auth. Make `requireAuth` the default on every user-data route. Decide the anonymous "vault key" story (see open questions). Remove the `X-Client-Id` fallback from `resolveUserId`.
2. Realtime. Authenticate the socket handshake with the same JWT. Emit card events only to the owner's room. Restrict CORS to the app origin.
3. Cron. Fail closed when `CRON_SECRET` is missing. Header only, no query token.
4. Scanner. Rate limit by authenticated user and by IP, and set a global daily spend cap.
5. Add `helmet`, `express-rate-limit`, a request body size limit and an upload size and type limit.
6. `npm audit fix`, then manual bumps for what remains. Re-run the app.
7. Tests and CI. Add a test runner (node:test or vitest) with API tests for auth, cards, decks and sharing against an in-memory Mongo. Add a `ci.yml` workflow that runs lint, tests and `npm audit --omit=dev` on every PR.
8. Deploy config. Delete `vercel.json` and the Render cron entries. Merge `realtime-server.js` into the main service for the free tier. Write one `render.yaml` with the free plan. Add a health endpoint and an uptime ping to soften cold starts.
9. Data. Confirm the database size against the free tier limit. Finish the catalog rollout checklist. Verify the price sync works end to end in GitHub Actions.
10. Fix the docs: README, parity doc, env var list.

Exit criteria: CI green, no critical or high production audit findings, a spoofed header can't read another user's data (covered by a test), prod catalog verified, the app deployed on Render free and smoke tested.

### Phase 2: Backend cleanup

1. Split `routes/search.js` into `search`, `sets`, `scan` and `pricing` modules plus a `services/` layer for provider calls.
2. Split `routes/decks.js` into routes, deck rules and import/export.
3. Add request validation (zod or similar) and a consistent error format.
4. Add structured logging with request IDs and basic metrics.
5. Moderation basics: block user, report review queue, admin removal.

### Phase 3: Frontend rebuild

1. Introduce Vite + React alongside the current client. Serve the build from Express.
2. Port components one at a time, starting with the shell, auth, search and lists. Keep the 14 themes.
3. Break `DeckBuilderTab` into smaller components while porting.
4. Remove `unsafe-eval` and the CDN scripts, then tighten the CSP.
5. Redesign screens as they are ported (use the ui-consistency flow).

### Phase 4: Features

1. Scanner: multi-card detection, plus cost tracking in logs.
2. Deck builder: QA pass, formats and rules edge cases.
3. Socials and conventions: moderation, notifications.

### Later: mobile

Close the 9 parity gaps, add a deck screen, then set up Expo builds and store accounts.

## Open questions

- Anonymous use: should the "no account vault key" mode survive? If yes, it needs a signed token instead of a bare client ID.
- Free tier headroom: what is the current production database size and request volume?
- Is anything live on production today, and on which URL?
- Which regions or languages matter at launch?
