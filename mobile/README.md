# Babel Mobile (Expo)

This is the cross-platform mobile client starter for Babel.

Behavior parity expectations with the web app are tracked in [../docs/MOBILE_WEB_PARITY.md](../MOBILE_WEB_PARITY.md).

## Run

1. Install dependencies (already done once when scaffolded):
   npm install
2. Start dev server:
   npm run start
3. Launch target:
   npm run android
   npm run ios
   npm run web

## Backend Connection

The app calls the existing Babel API server.

Base URL resolution in `lib/api.ts`:
- Android emulator default: `http://10.0.2.2:3000`
- iOS simulator / web default: `http://localhost:3000`
- Override (recommended for physical devices): `EXPO_PUBLIC_API_BASE_URL`

Example (PowerShell):

```powershell
$env:EXPO_PUBLIC_API_BASE_URL = "http://192.168.1.25:3000"
npm run start
```

## Current Scope

- Lists tab: live cards + stats from backend (+ cached fallback)
- Search tab: game/language set browsing (+ cached fallback)
- Set cards screen with filter, sort, pagination, and Add/Remove actions
- Card details screen
- Pending offline action queue (add/remove replay on next sync)
- Realtime mobile updates via Socket.io on Lists and Set Cards screens
- No-account session strategy via portable Vault Key
- Custom list management parity (create/delete/toggle wishlist behavior)
- Conflict resolution policy for queued duplicate adds (`merge`, `duplicate`, `skip`)

## Next Steps

- Add theme parity with web app
- Add richer offline conflict handling + background sync
- Add mobile editing for existing cards and list reassignment
