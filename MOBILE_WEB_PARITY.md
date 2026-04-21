# Mobile/Web Parity Contract

This document defines how Binder web and Binder mobile should behave when a feature exists in both clients.

## Shared Behavior Rules

1. Data source
- Both clients must use the same backend API routes and the same normalized card/set payloads from `server.js`.

2. Supported games
- `MTG`
- `Pokémon`
- `Yu-Gi-Oh!`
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

### ✅ IN PARITY
- Shared backend/API shape
- Game coverage (MTG, Pokémon, Yu-Gi-Oh!, Lorcana, One Piece, Riftbound)
- Card language coverage (EN, JP, KO, ZH, FR, DE)
- Card details descriptions
- Set/card sorting semantics (number, name, rarity)
- Card add/remove/edit actions
- Custom lists and wishlist-style lists
- Offline queue with conflict policies
- No-account vault key session management
- Realtime Socket.io sync on Lists and Set Cards screens
- Top-level set pagination (24 cards/page with page controls)
- Card editing modal with quantity/condition/foil/notes/priority and list reassignment
- Shared wishlist flows (generate/view share codes, 30-day expiry, read-only snapshots)
- Localized image fallback badges (language indicators, missing image badges, foil/priority)
- Theme parity: 4 selectable themes (Obsidian Gold, Ivory Mint, Forest Atlas, Sunset Ember)

### 🌐 WEB ONLY (not yet on mobile)

| Feature | Status |
|-|-|
| **Socials / Conventions tab** | Web only — post photos, like, report (with reason + notes), undo report, delete with undo |
| **AI Card Scanner** | Web only — WIP/mock mode; camera capture (getUserMedia + mobile fallback); results shown as confidence-ranked list with CardDetailsModal integration |
| **List delete confirm + undo** | Web only — confirm modal + 5s undo toast |
| **Toast action system** | Web only — toast supports inline undo/action buttons |

### 📱 MOBILE ONLY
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

### High priority mobile gaps to close
1. **Socials tab** — port post feed, like, report modal, delete with undo
2. **List delete confirm + undo** — match web confirm modal + 5s undo toast behavior
3. **Scanner** — once web scanner exits mock/WIP mode, implement equivalent Gemini-backed scan on mobile using native camera

### Scanner roadmap (web)
1. ~~Mock mode for UI testing~~ ✅
2. ~~Camera capture (getUserMedia)~~ ✅
3. ~~Confidence-ranked results list~~ ✅
4. ~~CardDetailsModal integration~~ ✅
5. Re-enable Gemini scanning (remove mock block in `server.js`)
6. Multi-card detection UI (currently flattened to single list)
