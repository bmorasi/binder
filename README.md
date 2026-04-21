# 🃏 Binder

A real-time TCG card collection tracker. Track your collection and wishlist, share wishlists via a code, and see changes sync instantly across all open tabs/browsers.

## Stack

* **Backend**: Node.js + Express
* **Database**: MongoDB (local or Atlas)
* **Real-time**: MongoDB Change Streams + Socket.io
* **Frontend**: React (served as a static file from Express)
* **Storage**: Cloudflare R2 (profile pictures, post images)
* **AI Vision**: Google Gemini (card scanner — currently in mock mode)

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
| **Collection tracking** | Name, set, game, condition (NM→DMG), quantity, language, foil, notes |
| **Wishlist** | Same fields + priority (High/Med/Low) + max price budget |
| **Real-time sync** | Changes appear instantly in all open tabs via WebSocket |
| **Share lists** | Generates a 6-char code; others enter it to see a read-only snapshot |
| **Share expiry** | Snapshots auto-delete after 30 days (MongoDB TTL index) |
| **Price links** | Every card links to Cardmarket search + eBay sold listings |
| **Search & filter** | Filter by name, set, or game type |
| **Socials / Conventions** | Post card photos from conventions; like, report, and delete posts |
| **Report system** | Report posts with a reason + notes; undo report; confirm-before-delete with 5s undo |
| **List management** | Confirm-before-delete with 5s undo toast for lists |
| **AI Card Scanner** | Upload or capture a card photo; Gemini vision identifies the card across all games. Currently in mock/WIP mode. |
| **Camera capture** | Scanner supports direct camera capture (getUserMedia) with front/back flip, plus mobile file-capture fallback |
| **Themes** | 4 selectable themes: Obsidian Gold, Ivory Mint, Forest Atlas, Sunset Ember |

## Running the server

```powershell
# Kill any existing process on port 3000, then start
$p = Get-NetTCPConnection -LocalPort 3000 -ErrorAction SilentlyContinue | Where-Object { $_.OwningProcess -ne 0 } | Select-Object -ExpandProperty OwningProcess -Unique
if ($p) { Stop-Process -Id $p -Force -ErrorAction SilentlyContinue }
node server.js
```

> Use `node server.js` directly — avoid `npm start` to prevent port conflict issues.

## Environment variables (`.env`)

| Variable | Purpose |
|-|-|
| `MONGODB_URI` | MongoDB connection string |
| `PORT` | Server port (default 3000) |
| `GEMINI_API_KEY` | Google Gemini API key for AI card scanning |
| `GEMINI_SCAN_MODEL` | Override Gemini model (default: `gemini-2.0-flash`) |
| `R2_ENDPOINT` | Cloudflare R2 endpoint URL |
| `R2_BUCKET` | R2 bucket name |
| `R2_ACCESS_KEY_ID` | R2 access key |
| `R2_SECRET_ACCESS_KEY` | R2 secret key |
| `R2_PUBLIC_URL` | Public base URL for R2 assets |

## AI Card Scanner

The scanner uses **Google Gemini** (free tier, `gemini-2.0-flash`) as a backend proxy — the browser never calls Gemini directly, avoiding CORS issues.

Flow: `Browser → POST /api/scan-card → Gemini API → card search → results`

**Current state**: Mock mode is enabled in `server.js` for testing. To re-enable real scanning, remove the `// ── MOCK MODE ──` block in the `/api/scan-card` handler.

Free tier limits: 15 requests/minute. The server returns a clear message if rate-limited.

## Clients

- Web app: current primary client in `public/`
- Mobile app: Expo client starter in `mobile/`
- Shared parity contract: see [MOBILE_WEB_PARITY.md](MOBILE_WEB_PARITY.md)

## Utility scripts

```powershell
# Generate a device link code for a userId
node scripts/generate-link-code.js <userId>
```

## Project structure

```
tcg-vault/
├── server.js              ← Express + Mongoose + Socket.io + Gemini proxy
├── public/
│   ├── index.html         ← Entry point
│   ├── styles.css         ← All styles
│   └── js/
│       ├── app.js         ← Root React app
│       ├── data.js        ← API client + global hooks
│       └── components/    ← Feature components
├── mobile/                ← Expo React Native client
├── scripts/               ← Utility scripts
├── .env                   ← Local config (git-ignored)
└── package.json
```

