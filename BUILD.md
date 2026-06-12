# OFMPro — Desktop Build Guide

OFMPro runs as both a **web app** (Next.js) and a **desktop app** (Electron).
These two modes share the same codebase; the build target is controlled by a flag.

---

## Prerequisites

```bash
npm install
```

This installs all dependencies including Electron, electron-builder, concurrently, and idb.

---

## Development

### Web browser (standard Next.js dev server)
```bash
npm run dev
```
Open http://localhost:3000 in your browser. No changes to existing workflow.

### Electron desktop (dev mode)
```bash
npm run electron:dev
```
This runs two processes in parallel:
1. `next dev` — starts the Next.js dev server on port 3000
2. `electron .` — launches Electron and loads http://localhost:3000

DevTools open automatically in a detached window.
A splash screen shows while the dev server starts up.

---

## Production Builds

### Windows installer (.exe)
```bash
npm run electron:build:win
```
- Builds Next.js as a static export (`out/` folder)
- Packages with electron-builder using NSIS installer
- Output: `dist/OFMPro Setup x.x.x.exe`

Requires: Windows (or cross-compilation tools on Linux/Mac)

### macOS DMG
```bash
npm run electron:build:mac
```
- Output: `dist/OFMPro-x.x.x.dmg`

Requires: macOS with Xcode command line tools

### Both platforms
```bash
npm run electron:build:all
```

---

## Output

All built installers are placed in the `dist/` folder:

| File                          | Platform |
|-------------------------------|----------|
| `OFMPro Setup x.x.x.exe`     | Windows  |
| `OFMPro-x.x.x.dmg`           | macOS    |
| `OFMPro-x.x.x.AppImage`      | Linux    |

---

## App Icons

Before building for distribution, add app icons to `electron/assets/`:

| File         | Size       | Platform     |
|--------------|------------|--------------|
| `icon.png`   | 512×512 px | Linux + tray |
| `icon.ico`   | 256×256 px | Windows      |
| `icon.icns`  | 512×512 px | macOS        |

See `electron/assets/README.md` for icon generation tools.

Without icons: the app still runs, but installer and tray will use OS defaults.

---

## Offline Support

### How it works
- **IndexedDB** (via `lib/offline-store.ts`) caches tables locally in the browser
- **Action queue** stores creates/updates/deletes made while offline
- **`useSyncOnReconnect`** hook automatically replays the queue when connectivity returns
- **`OfflineBanner`** shows a yellow bar when offline and a green "Sync complete" flash on reconnect

### Caching data
In any page component, after a Supabase fetch succeeds, also save to the local cache:
```typescript
import { saveOffline, getOffline } from '@/lib/offline-store'

// After successful Supabase fetch:
await saveOffline('social_accounts', accounts)

// As fallback when offline:
const cached = await getOffline('social_accounts')
```

### Queueing mutations while offline
Wrap Supabase writes with a try/catch and queue on network failure:
```typescript
import { queueAction } from '@/lib/offline-store'

try {
  const { error } = await supabase.from('social_accounts').insert(payload)
  if (error) throw error
} catch (err) {
  // Network error — queue for later sync
  await queueAction('social_accounts', 'insert', payload)
  // Show "Saved offline" toast to the user
}
```

### Native notifications (Electron only)
```typescript
if (typeof window !== 'undefined' && window.electronAPI) {
  window.electronAPI.notify('Shift Reminder', 'No chatter on @accountname for 2+ hours')
}
```

---

## Notes

### API Routes in Electron
Next.js API routes (`app/api/…`) **do not run** in the static Electron build — they
require a Node.js server. In the desktop app:
- **Supabase reads/writes** work fine (client-side SDK)
- **Scraper routes** (`/api/scrape/…`) will be unavailable offline
- If you need scrapers in desktop mode, extract them into standalone serverless
  functions (Supabase Edge Functions) and call them from the client

### Supabase Auth in Electron
The app uses `@supabase/ssr` with cookie-based sessions, which works fine in the
Electron webview (Chromium handles cookies normally).

### Code Signing
For distribution outside the Mac App Store or without SmartScreen warnings on Windows,
you will need a code-signing certificate. Configure it in `package.json` under `"build"`:
```json
"mac":  { "identity": "Developer ID Application: Your Name (XXXXXXXXXX)" },
"win":  { "certificateFile": "cert.p12", "certificatePassword": "..." }
```

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `electron: command not found` | Run `npm install` first |
| Splash screen hangs | Dev server may still be starting; wait-on retries automatically |
| White screen in Electron | Check that dev server is running on port 3000 |
| Build fails: icon not found | Add icons to `electron/assets/` or remove icon references from `package.json` build config |
| `output: 'export'` errors | Some pages use dynamic routes or `headers()` — see Next.js static export docs |
