# 🃏 Binder

A real-time TCG card collection tracker. Track your collection and wishlist, share wishlists via a code, and see changes sync instantly across all open tabs/browsers.

## Stack

* **Backend**: Node.js + Express
* **Database**: MongoDB (local or Atlas)
* **Real-time**: MongoDB Change Streams + Socket.io
* **Frontend**: React (served as a static file from Express)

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

|Feature|Details|
|-|-|
|**Collection tracking**|Name, set, game, condition (NM→DMG), quantity, language, foil, notes|
|**Wishlist**|Same fields + priority (High/Med/Low) + max price budget|
|**Real-time sync**|Changes appear instantly in all open tabs via WebSocket|
|**Share lists**|Generates a 6-char code; others enter it to see a read-only snapshot|
|**Share expiry**|Snapshots auto-delete after 30 days (MongoDB TTL index)|
|**Price links**|Every card links to Cardmarket search + eBay sold listings|
|**Search \& filter**|Filter by name, set, or game type|

## Clients

- Web app: current primary client in `public/`
- Mobile app: Expo client starter in `mobile/`
- Shared parity contract: see [MOBILE_WEB_PARITY.md](MOBILE_WEB_PARITY.md)

## Stretch goal: live price API

To add real price data, you'll need API credentials:

### Cardmarket API

1. Create a seller account at cardmarket.com
2. Request API access in Account → API
3. Use OAuth 1.0a to hit `GET /ws/v2.0/products/{game}/singles/{expansion}/{idProduct}`

### eBay Finding API

1. Register at developer.ebay.com
2. Create an app and get a `AppID`
3. Call `findCompletedItems` with `HideGrossItemDescription=true\&LH\_Sold=1`

Once you have keys, add a `/api/price/:name` endpoint in `server.js` that fetches
from both APIs and returns `{ cardmarket: { low, trend }, ebay: { avg30d } }`.
The frontend card items can then fetch and display these on hover or on expand.

## Project structure

```
tcg-vault/
├── server.js          ← Express + Mongoose + Socket.io + Change Streams
├── public/
│   └── index.html     ← React frontend (single file, no build step needed)
├── .env               ← Your local config (git-ignored)
├── .env.example       ← Template
└── package.json
```

