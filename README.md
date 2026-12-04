# 🃏 Babel

A real-time TCG card collection tracker. Track your collection and wishlist, share wishlists via a code, and see changes sync instantly across all open tabs/browsers.

## Stack

* **Backend**: Node.js + Express
* **Database**: MongoDB (local or Atlas)
* **Real-time**: MongoDB Change Streams + Socket.io
* **Frontend**: React (served as a static file from Express)
* **Storage**: Cloudflare R2 (profile pictures, post images)
* **Auth**: Supabase (anonymous sessions by default, email accounts optional) with hCaptcha
* **AI Vision**: Anthropic Claude (card scanner)
* **Charts**: Chart.js 4.4.4 (CDN, price trend visualization)

## How real-time sync works

```
User adds card → REST API → MongoDB insert
                                  ↓
                         Change Stream fires
                                  ↓
                       Socket.io broadcasts to
                       ALL connected clients
                                  ↓
                  Every open browser tab updates instantly
```

## Features

| Feature | Details |
|-|-|
| **Collection tracking** | Name, set, game, condition (NM→DMG), quantity, language, foil, graded (company + grade), notes |
| **Wishlist** | Same fields + priority (High/Med/Low) + max price budget |
| **Real-time sync** | Changes appear instantly in all open tabs via WebSocket |
| **Share lists** | Generates a 6-char code; others enter it to see a read-only snapshot |
| **Share expiry** | Snapshots auto-delete after 30 days (MongoDB TTL index) |
| **Price links** | Every card links to Cardmarket search + eBay sold listings |
| **Price trend chart** | Card details modal shows a live price trend chart (Cardmarket avg/trend, TCGplayer low/mid/market/high) with source + variant tabs; data from TCGdex (Pokémon), Scryfall (MTG), Cardmarket (Lorcana/One Piece) |
| **Search & filter** | Filter by name, set, or game type; Pokémon search returns up to 300 results (paginated via TCGdex) |
| **Socials / Conventions** | Post card photos from conventions; like, report, and delete posts |
| **Report system** | Report posts with a reason + notes; undo report; confirm-before-delete with 5s undo |
| **List management** | Confirm-before-delete with 5s undo toast for lists |
| **AI Card Scanner** | Upload or capture a card photo; Claude vision identifies the card across all games. Requires a signed-in (non-anonymous) account; free accounts are limited per day. |
| **Camera capture** | Scanner supports direct camera capture (getUserMedia) with front/back flip, plus mobile file-capture fallback |
| **Themes** | 14 selectable themes: Obsidian Gold, Ivory Mint, Forest Atlas, Sunset Ember, Aurora Drift, Graphite Glow, Rosewood Dust, Glacier Tide, Lavender Dream, Mint Breeze, Peach Blossom, Sky Horizon, Lilac Whisper, Sage Meadow - plus fully custom color editor |
| **Audit logging** | Structured server-side logs for all card CRUD, search, scan, set, and pricing actions |

## Running the server

```powershell
# Kill any existing process on port 3000, then start
$p = Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -ne 0 } | Select-Object -ExpandProperty OwningProcess -Unique
if ($p) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }
node server.js
```

> Use `node server.js` directly - avoid `npm start` to prevent port conflict issues.

## Environment variables (`.env`)

| Variable | Purpose |
|-|-|
| `MONGODB_URI` | Core MongoDB (cards, lists, decks, users) |
| `MONGODB_URI_SOCIAL` | Social MongoDB (posts, friends, conventions, notifications) |
| `MONGODB_URI_CATALOG` | Catalog MongoDB (sets, cards, printings, variants, prices) |
| `SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_URL` | Supabase project URL (either name works) |
| `SUPABASE_ANON_KEY` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Supabase public key |
| `SUPABASE_JWT_SECRET` | Optional legacy HS256 secret |
| `CAPTCHA_SITE_KEY` | hCaptcha public site key (needed when Supabase captcha protection is on) |
| `ANTHROPIC_API_KEY` | Claude API key for the card scanner |
| `ANTHROPIC_SCAN_MODEL` | Override the scanner model (default `claude-haiku-4-5`) |
| `CRON_SECRET` | Bearer secret for `/api/cron/*`; the endpoint is disabled if unset |
| `ALLOW_LEGACY_CLIENT_ID` | Set to `1` only to temporarily accept the old, spoofable `X-Client-Id` header (needed by the old mobile app). Leave unset. |
| `PORT` | Server port (default 3000) |
| `R2_ENDPOINT`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_PUBLIC_URL` | Cloudflare R2 storage |

> No API key is required for Pokémon card data - all Pokémon search, set, and pricing data is sourced from [TCGdex](https://tcgdex.dev) (free, no auth).

## AI Card Scanner

The scanner sends a resized photo to the Anthropic API from the server (the browser never calls it directly).

Flow: `Browser -> POST /api/scan-card -> Anthropic vision -> catalog search -> results`

Scans are limited per verified user per day (`lib/scanLimit.js`).

## Deployment

One free Render web service (`render.yaml`) serves the web app, the API and Socket.io. Scheduled catalog and price syncs run from GitHub Actions (`.github/workflows/sync-*.yml`). Diagnose login problems at `/diag.html`.

## Tests

```bash
npm test
```

## Clients

- Web app: current primary client in `public/`
- Mobile app: Expo/React Native client in `mobile/` - full feature parity pass completed (see [MOBILE_WEB_PARITY.md](docs/MOBILE_WEB_PARITY.md))
- Shared parity contract: see [MOBILE_WEB_PARITY.md](docs/MOBILE_WEB_PARITY.md)

## Utility scripts

```powershell
# Generate a device link code for a userId
node scripts/generate-link-code.js <userId>

# Backfill development catalog from provider APIs (deprecated alias; forwards to sync)
npm run fetch:catalog:dev

# Sync development catalog (recommended path; upsert/skip unchanged)
npm run sync:catalog:dev

# Faster public dataset build preset
npm run dataset:build:public:fast

# Verify catalog integrity/coverage in development
npm run verify:catalog:dev -- --limit=20

# Verify catalog-backed search behavior
npm run verify:search:catalog:dev

# Verify modal grouping signals from search payloads
npm run verify:modal:grouping:dev

# Build public training/export dataset (optional)
npm run dataset:build:public -- --games="MTG,Pokémon,Lorcana,One Piece,Riftbound" --max-sets-per-game=0 --max-cards-per-set=0

# Push catalog dev -> production (safe: dry-run first)
npm run push:catalog:prod -- --dry-run --since-hours=48 --batch-size=500 --collections=catalog_sets,catalog_cards,catalog_printings,catalog_variants

# Compact existing catalog storage (trim history + remove empty placeholders)
npm run compact:catalog:dev -- --games="onepiece" --price-history-limit=30 --dry-run
```

### Catalog refresh order (development)

Use this order when you want a clean refresh of the development catalog from provider APIs.

```powershell
# 1) Optional: quick smoke test without writes (safe)
npm run sync:catalog:dev -- --games="MTG,Pokémon,Lorcana,One Piece,Riftbound" --max-sets-per-game=3 --max-cards-per-set=30 --dry-run --concurrency=6 --bulk-batch-size=100

# 2) Full sync (writes to catalog DB)
npm run sync:catalog:dev -- --games="MTG,Pokémon,Lorcana,One Piece,Riftbound" --max-sets-per-game=0 --max-cards-per-set=0 --concurrency=10 --bulk-batch-size=250

# 3) Integrity checks
npm run verify:catalog:dev -- --limit=20
npm run verify:search:catalog:dev
npm run verify:modal:grouping:dev
```

### Daily refresh runbook

Use this smaller routine for day-to-day freshness.

```powershell
# One-command daily refresh (dev only)
npm run daily:catalog:dev

# One-command daily refresh + production dry-run push
npm run daily:catalog:all:dry-run

# One-command daily refresh + production push
npm run daily:catalog:all

# --- equivalent explicit commands below ---

# 1) Daily catalog refresh (dev)
npm run sync:catalog:dev -- --games="MTG,Pokémon,Lorcana,One Piece,Riftbound" --max-sets-per-game=0 --max-cards-per-set=0 --concurrency=8 --bulk-batch-size=200

# 2) Optional quick verification
npm run verify:catalog:dev -- --limit=10

# 3) Push changed catalog docs to production (dry-run first)
npm run push:catalog:prod -- --dry-run --since-hours=24 --batch-size=500 --collections=catalog_sets,catalog_cards,catalog_printings,catalog_variants

# 4) Execute production push
npm run push:catalog:prod -- --since-hours=24 --batch-size=500 --collections=catalog_sets,catalog_cards,catalog_printings,catalog_variants
```

Price note:
- There is no separate daily database price-cron script in this repository.
- Price charts are fetched from provider APIs at request time (TCGdex, Scryfall, Cardmarket), so daily catalog sync is the routine data refresh operation.

`0` means unlimited for `--max-sets-per-game` and `--max-cards-per-set`.

Notes:
- `sync:catalog:dev` is the recommended refresh command because it upserts and reports inserted/updated/unchanged stats.
- `fetch:catalog:dev` is deprecated and now forwards to `sync:catalog:dev` for backward compatibility.
- `migrate:catalog:dev` is intended for legacy-to-catalog migration, not routine provider refreshes.
- One Piece catalog ingest now preserves variant labels and reprint metadata. Variants are grouped by appearance set plus print code, so chase reprints (for example SP/TR cards printed in a later set) stay in the set they appear in while retaining their origin set as metadata.
- For direct script calls, `collectOnePiece(0, 0)` returns zero rows because the helper treats `0` literally. The wrapper scripts convert `0` to unlimited before invoking collectors.

## Project structure

```
tcg-vault/
├── server.js              ← Express + Mongoose + Socket.io
├── public/
│   ├── index.html         ← Entry point (loads Chart.js CDN + Babel components)
│   ├── styles.css         ← All styles
│   └── js/
│       ├── app.js         ← Root React app (14 themes, 5 tabs)
│       ├── data.js        ← API client + global hooks
│       └── components/
│           ├── CardDetailsModal.js  ← Card detail view + add-to-list form
│           ├── PriceTrend.js        ← Price trend chart (Chart.js, source/variant tabs)
│           ├── CardImage.js         ← Card image with no-image placeholder
│           └── ...                  ← Other feature components
├── mobile/                ← Expo React Native client
│   ├── app/
│   │   ├── (tabs)/
│   │   │   ├── index.tsx    ← Lists screen
│   │   │   ├── two.tsx      ← Search screen
│   │   │   ├── scanner.tsx  ← Scanner screen
│   │   │   ├── three.tsx    ← Shared screen (snapshot/live/profile)
│   │   │   ├── socials.tsx  ← Socials tab (feed, friends, requests)
│   │   │   └── four.tsx     ← Settings (themes, notif prefs, device link)
│   │   ├── card-details.tsx ← Card detail + graded/priority/maxPrice add/edit
│   │   ├── set-cards.tsx    ← Set card browser with owned count
│   │   └── list-cards.tsx   ← List card browser
│   └── lib/
│       ├── api.ts           ← Typed API client (all endpoints)
│       ├── theme.ts         ← 14 theme presets + custom
│       └── ...              ← session, offline, sync, realtime
├── scripts/               ← Utility scripts
├── .env                   ← Local config (git-ignored)
└── package.json
```

