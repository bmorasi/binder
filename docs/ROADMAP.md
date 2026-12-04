# Roadmap

Ordered. Each step is small enough to ship and check on its own. Tick them off as they merge.

## Phase 0: Verify what just merged (no code, 30 minutes)

- [ ] Watch the first Render start for `[cards] stack migration failed`. Confirm the old index is gone (`userId_1_listId_1_cardId_1`) and `userId_1_listId_1_cardId_1_stackKey_1` exists.
- [ ] Add the same card twice with different conditions; add it again with the same condition and see the quantity grow.
- [ ] Run "Sync Prices" for MTG and Pokémon and look for `Cardmarket price guide: N rows, M cards matched`. This is the first real test of the Cardmarket join.
- [ ] Fix or delete the stale `MONGODB_URI_DEV_CATALOG` secret (the dev price sync is likely failing).
- [ ] Set `ADMIN_KEY` and the captcha variables on Render if not done; open `/admin.html` once.

## Phase 1: Bugs and data health

1. [ ] Lorcana catalog has 58 variants despite sets being discovered. Add a per-game, per-set count report to `storage-report`, find where cards are lost.
2. [ ] Re-run "Sync Catalog" for MTG (Scryfall 400) now that the User-Agent fix is in. Read the log and fix what remains.
3. [ ] `routes/sharing.js` live-share "add card" creates a card without `cardId` (required), so it always fails. Route it through the same identity code as `/api/cards`.
4. [ ] Check Atlas storage. If near the free quota, run `compact-*` and `drop-redundant-indexes`, or do the first per-game split (see `CATALOG_SPLIT.md`).
5. [ ] Write One Piece Cardmarket ids to prod (`write` on, lenient off) once storage allows.

## Phase 2: Usability, first batch (client only, high traffic)

Done: sort, quantity stepper, undo on remove, search clear, prices on tiles, list total, price sort, keyboard tiles, filter clear.

6. [ ] **Quick-add**: add from search with remembered condition and list, no confirm modal; "x2 owned" badge on search results; "Add another" in the toast.
7. [ ] **URL navigation**: tab and open list in the hash so Back works and links can be shared.
8. [ ] **Replace `alert()` / `confirm()`** in Settings and Socials with the in-app modal and toast.
9. [ ] **Friendly errors**: map offline, expired session and rate limit to plain text with a retry.
10. [ ] **One modal wrapper**: Escape to close, focus trap, restore focus.
11. [ ] **Debounce and memoize** list search; paginate or virtualize past about 300 cards.

## Phase 3: Usability, second batch

12. [ ] **Filter chips** for condition, foil, graded, rarity, with an "x active" summary.
13. [ ] **Bulk select** to move, copy, change condition or delete (also needed after imports and scans).
14. [ ] **Scanner review step**: fix the match, set foil and condition, add all at once.
15. [ ] **First-run path** and better empty states: create list, search or scan, add; offer CSV import.
16. [ ] **Compact table view** for large lists.
17. [ ] **Brand name**: pick one of Mimix / Babel / Binder everywhere.
18. [ ] Defer the cookie banner and ad placeholders until after the first action.
19. [ ] Realtime status tooltip with a retry action.

## Phase 4: Feature improvements

20. [ ] **CSV import and export** of a list (needs the stack key: condition, foil, language, grading as columns).
21. [ ] **Price history and alerts**: wishlist `maxPrice` already exists; notify when a card drops under it.
22. [ ] **Cardmarket prices everywhere**: finish One Piece, Lorcana and Riftbound id matching, show EUR and USD sources side by side, add a per-card price source choice.
23. [ ] **Collection value over time**: store a daily snapshot per list and chart it.
24. [ ] **Set completion**: show owned / total per set with missing cards.
25. [ ] **Deck builder checks** against owned cards ("you own 3 of 4").

## Phase 5: Foundation and scale

Done: ESLint (errors fail CI), docs moved to `docs/`, dependency audit fix, shared price-source helper.

- [ ] Split `routes/search.js` (3,100+ lines) into `lib/search/` modules (catalog reads, provider fallbacks, scan, scoring) behind tests, one module per PR.
- [ ] Remove dead code ESLint reports (unused scan helpers in `search.js`, unused vars in scripts) and tighten the lint rules to fail on unused vars.
- [ ] Split `routes/decks.js` (1,290 lines) the same way.

26. [ ] First real per-game catalog split on a free cluster (Pokémon or Magic), then extend `storage-report`, `compact-*`, index scripts and workflow secrets to per-game.
27. [ ] Refactor `DeckBuilderTab.js` (3,000 lines), `SocialsTab.js` and `SearchTab.js` into smaller components while adding tests.
28. [ ] Client tests for the sort, price and stack logic; a smoke test for the Express routes with an in-memory Mongo.
29. [ ] Move the client from in-browser Babel to a build step (faster first load).
30. [ ] Clean up: delete the old Render realtime service and Vercel project.

## Later (shelved)

- Riftbound data source (probe Riftcodex, RiftHunt, OpenRift from a runner; decide on Riot's license/API key before launch).
- GitHub Actions work: scheduled syncs per game, secret handling per game.
- Mobile client migration.
