# Mobile/Web Parity Contract

This document defines how Babel web and Babel mobile should behave when a feature exists in both clients.

## Identity (changed)

The server no longer trusts `X-Client-Id`. Clients must authenticate with a Supabase session (anonymous or email) and send `Authorization: Bearer <access token>`. The web app does this. **The mobile app still uses the old vault key and is broken until it moves to Supabase anonymous sign-in** (with hCaptcha token) or `ALLOW_LEGACY_CLIENT_ID=1` is set temporarily.

## Shared Behavior Rules

1. Data source
- Both clients must use the same backend API routes and the same normalized card/set payloads from `server.js`.

2. Supported games
- `MTG`
- `PokÃ©mon`
- `Lorcana`
- `One Piece`
- `Riftbound`

3. Supported set languages
- `EN`
- `JP`
- `KO`
- `ZH`
- `FR`
- `DE`

4. Card sorting semantics
- `number`: numeric collector/card number first, lexical fallback second
- `name`: case-insensitive lexical compare
- `rarity`: same rarity bucket ordering as web behavior

5. Add/remove semantics
- Adding a card creates a card in the selected target list with quantity `1` by default
- Removing removes the matching card from the selected target list
- Matching prefers `apiId`, then falls back to `name + set + game`

6. Card details semantics
- Show only relevant information
- Show API description text when available
- Preserve language/image fallback metadata when available

7. Set/card pagination
- When pagination exists for a view, changing pages should not silently introduce stale data
- Page changes should either use fresh derived state from the current dataset or trigger a guarded refresh when needed

8. Offline behavior
- Web remains server-first/live-sync
- Mobile may read cached data, but cached results must preserve the same card/set shape as web

9. Confirmation & undo semantics
- Destructive actions (delete list, delete post) use a confirm modal, then a 5-second undo toast before the server call
- Report/unreport actions use a confirm modal with reason + notes fields

## Current Parity Status

### âœ… IN PARITY
- Shared backend/API shape
- Game coverage (MTG, PokÃ©mon, Lorcana, One Piece, Riftbound)
- Card language coverage (EN, JP, KO, ZH, FR, DE)
- Card details descriptions
- Set/card sorting semantics (number, name, rarity)
- Card add/remove/edit actions with condition (NM/LP/MP/HP/DMG)
- Graded card fields (company + grade toggle) on add/edit
- Wishlist priority (high/medium/low) on add/edit
- Max price budget field on wishlist cards
- Custom lists and wishlist-style lists
- Offline queue with conflict policies
- No-account vault key session management
- Realtime Socket.io sync on Lists and Set Cards screens
- Top-level set pagination (24 cards/page with page controls)
- Card editing modal with quantity/condition/foil/graded/notes/priority/maxPrice and list reassignment
- Shared wishlist flows â€” generate/view snapshot, live, and profile share codes; 30-day expiry; read-only snapshots
- Real-time Socket.io updates on live shares (mobile now subscribes to owner's feed)
- Cardmarket â†- and eBay Sold â†- links on shared card view
- Localized image fallback badges (language indicators, missing image badges, foil/priority)
- Theme parity: 14 selectable presets (Obsidian Gold, Ivory Mint, Forest Atlas, Sunset Ember, Aurora Drift, Graphite Glow, Rosewood Dust, Glacier Tide, Lavender Dream, Mint Breeze, Peach Blossom, Sky Horizon, Lilac Whisper, Sage Meadow) + custom color editor
- Owned count shown on set-cards screen ("Owned: X / Y")
- Notification preferences (6 toggles: friend request, accepted, comments, posts, app updates, conventions)
- Socials tab: post feed (global/friends, recent/top), like posts, delete own posts, friend search, send/accept/decline/remove friends, friend request badge

### ðŸŒ WEB ONLY (not yet on mobile)

| Feature | Status |
|-|-|
| **Socials â€” Conventions sub-tab** | Web only â€” convention CRUD, regions, attendance |
| **Socials â€” Post reporting** | Web only â€” report with reason + notes, undo report |
| **Socials â€” Comments** | Web only â€” comment threads on posts |
| **Socials â€” User profile view** | Web only â€” view any user's posts/lists/replies |
| **AI Card Scanner** | Web only â€” WIP/mock mode; camera capture (getUserMedia + mobile fallback); confidence-ranked results with CardDetailsModal integration |
| **Price trend chart** | Web only â€” Chart.js chart in CardDetailsModal; Cardmarket + TCGplayer variants with source/variant tabs and human-readable last-updated timestamp |
| **List delete confirm + undo** | Web only â€” confirm modal + 5s undo toast |
| **Toast action system** | Web only â€” toast supports inline undo/action buttons |
| **List logo** | Web only â€” upload file or pick from card images |
| **Profile picture upload** | Web only â€” file upload to R2; mobile uses URL text input |

### ðŸ“± MOBILE ONLY
- Native camera integration via Expo Camera (separate from web getUserMedia implementation)

## Rule For Future Work

When adding or changing any shared feature:

1. Update backend/API normalization first if payload shape changes.
2. Update this parity contract if behavior changes.
3. Note whether the behavior applies to:
   - both web and mobile
   - web only
   - mobile only

## Next Steps

### Remaining mobile gaps to close
1. **Socials â€” Conventions** â€” port convention tab (CRUD, regions, attendance)
2. **Socials â€” Post report/undo** â€” confirm modal with reason + notes, undo report
3. **Socials â€” Comments** â€” comment threads on posts
4. **Socials â€” User profile view** â€” tap a user's name â†’ view their posts/lists
5. **List delete confirm + undo** â€” match web confirm modal + 5s undo toast
6. **Price trend chart** â€” port `/api/card-prices` fetch + Victory Native or react-native-chart-kit chart
7. **List logo** â€” upload or pick from card images
8. **Profile picture upload** â€” replace URL text input with expo-image-picker â†’ R2 upload
9. **Scanner** â€” wire up the Claude-backed scan (`POST /api/scan-card`, needs a signed-in account) with Expo Camera

### Scanner roadmap (web)
1. ~~Mock mode for UI testing~~ âœ…
2. ~~Camera capture (getUserMedia)~~ âœ…
3. ~~Confidence-ranked results list~~ âœ…
4. ~~CardDetailsModal integration~~ âœ…
5. ~~Re-enable real scanning~~ done: the scanner uses Anthropic vision
6. Multi-card detection UI (currently flattened to single list)

### Pricing data sources (per game)
| Game | Source | Auth |
|-|-|-|
| PokÃ©mon | [TCGdex](https://tcgdex.dev) â€” `GET /cards/:id` â†’ `pricing.cardmarket` + `pricing.tcgplayer` | None |
| MTG | Scryfall â€” `GET /cards/:id` â†’ `prices` object | None |
| Lorcana / One Piece | Cardmarket search link (no programmatic pricing yet) | None |

