# Atrium

Local-first personal command center for **Windows Desktop** (Tauri 2) and **Android** (arm64 APK). Clock, tape currency, and market books are independent settings. All personal data stays on your device (`atrium.v1`, mirrored atomically to local app data on desktop).

**Version 1.4.0**

## Look

![Dashboard](docs/shots/dashboard.png)
![Markets](docs/shots/markets.png)
![Notes](docs/shots/notes.png)
![Calendar](docs/shots/calendar.png)
![Books](docs/shots/books.png)

## Features

- **Command bar** (`Ctrl+K`): jump to views, search tickers (`BDO`, `AAPL`), create notes (`note: buy rice`), log expenses (`spend 500 Grab`), or add events (`Lunch Friday 1pm`).
- **Dashboard**: modular card grid (Weather, Calendar, Agenda, Clock, Quotes, Finance, Notes, Feed) with Arrange mode, width cycling, and per-module toggles in Options.
- **Calendar**: Month / Week / Day / Agenda views, recurring rules (`BYDAY`, `EXDATE`, `DURATION`, multi-day all-day ranges), `.ics` import/export, read-only iCal URL subscriptions, and **local-only native Google Calendar two-way sync** (OAuth 2.0 PKCE directly in Rust — no hosted server or database; refresh tokens sealed with Windows DPAPI / AndroidKeyStore).
- **Weather**: city or ZIP search, GPS/network location pin, hourly + 7-day forecast (Open-Meteo + MET Norway fallback), RealFeel, UV, US AQI, and sunrise/sunset.
- **World Clock**: live digital/analog clocks, customizable city list, DST change notices, and cross-midnight shared work-hours finder.
- **Notes**: colored sticky notes with rich text, checklists, photos, freehand ink with undo/redo, HTML sanitization, and desktop floating sticky windows.
- **Finance**: Markets (PSEi 30, global indices, crypto, FX, screener, sparks, CFA desk & research PDF, Facts vs Rumors) and Cash Books (cash, bank, e-wallet, cards, budgets, masked balances, CSV/JSON export).
- **Feed & Topics**: RSS reader with country packs, daily digest, topic clustering, Saved hub (.md / PDF export), and mute/hide curation.
- **Quotes**: Wikiquote MediaWiki live quotes with 7-day offline cache, author/topic search, and CC BY-SA attribution.
- **Floating Desk (Windows)**: pop out notes or widgets into native always-on-top / behind-windows / click-through desktop windows with edge snapping, tray menu, and `Ctrl+Alt+Shift+U` global unlock.

## Folder layout

```text
Atrium/
├── src/
│   ├── components/         # Feature-grouped UI (shell, floats, widgets, calendar, finance, feed, notes, weather, clock, quotes, options, ui)
│   └── lib/                # Domain-grouped logic (core, state, desktop, calendar, finance, feed, weather, clock, quotes, notes, export, __tests__)
├── src-tauri/              # Rust backend (net, gcal OAuth PKCE, state_file, desk, android/MainActivity.kt)
├── scripts/                # Build, test, and packaging scripts
├── docs/                   # Setup guide & screenshots
├── releases/               # Built Windows (.exe) and Android (.apk) installers (git-ignored)
├── preview-web.bat         # One-click local web preview (http://127.0.0.1:4173)
├── build-windows.bat       # Build Windows NSIS installer -> releases/
├── build-android.bat       # Build Android arm64 APK -> releases/
└── build-all.bat           # Build both Windows & Android installers -> releases/
```

## Build & Develop

### Prerequisites
- Node 22+, Rust toolchain, WebView2 (Windows)
- For Android APK: Microsoft JDK 17, Android SDK (`%LOCALAPPDATA%\Android\Sdk`), NDK, Rust `aarch64-linux-android` (see [docs/SETUP.md](docs/SETUP.md))

### Commands
```bash
npm install
npm run dev          # Vite dev server (127.0.0.1:8080)
npm run desktop      # Tauri desktop dev window
npm run typecheck    # TypeScript strict check
npm run lint         # ESLint check
npm test             # Full src + scripts test suite
npm run build        # Production SPA bundle -> dist/
```

### Packaging & Local Preview
- **Local Web Preview**: double-click `preview-web.bat` → opens `http://127.0.0.1:4173`
- **Windows NSIS installer**: run `build-windows.bat` (or `npm run build:windows`) → `releases/Atrium-1.4.0-windows-x64-setup.exe`
- **Android arm64 APK**: run `build-android.bat` (or `npm run build:android`) → `releases/Atrium-1.4.0-android-arm64.apk`
- **Both installers**: run `build-all.bat` (or `npm run build:all`) → writes both into `releases/`
