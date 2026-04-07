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

## Current Parity Status

### ✅ IN PARITY (All gaps closed!)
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

### 🚀 READY FOR NEW FEATURES
Mobile and web clients are now fully aligned on core functionality and can progress together on new features without parity drift.

## Rule For Future Work

When adding or changing any shared feature:

1. Update backend/API normalization first if payload shape changes.
2. Update this parity contract if behavior changes.
3. Note whether the behavior applies to:
- both web and mobile
- web only
- mobile only

## Recommended Priority Order For Remaining Parity

**NONE - All parity gaps have been closed! 🎉**

The mobile and web clients are now feature-complete equivalents on all core functionality. Both clients can now:
- Browse and manage cards identically
- Edit and organize collections the same way  
- Share wishlists with the same code system
- Sync in realtime when connected
- Support offline queuing when disconnected
- Apply custom lists and themes
- View all card metadata consistently

**Next Steps:**
New features should be implemented simultaneously on both web and mobile to maintain parity going forward. Track any new feature requests in the parity contract to ensure synchronized development.