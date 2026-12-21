# Atrium

Local-first personal command center for **Windows Desktop** (Tauri 2) and **Android** (arm64 APK). Clock, tape currency, and market books are independent settings. All personal data stays on your device (`atrium.v1`, mirrored atomically to local app data on desktop).

**Version 1.4.0** · [Live Web Preview](https://eect13.github.io/atrium/) · [Download Windows & Android](https://github.com/eect13/atrium/releases/latest)

## Look

![Dashboard](docs/shots/dashboard.png)
![System](docs/shots/system.png)
![Markets](docs/shots/markets.png)
![Calendar](docs/shots/calendar.png)
![Weather](docs/shots/weather.png)
![Notes](docs/shots/notes.png)
![Feed](docs/shots/feed.png)
![Books](docs/shots/books.png)

## Features

- **Command bar** (`Ctrl+K`): jump to views, search tickers (`BDO`, `AAPL`), create notes (`note: buy rice`), log expenses (`spend 500 Grab`), or add events (`Lunch Friday 1pm`).
- **Dashboard**: 8-widget Bento grid (Weather, Calendar, Clock, Quotes, Finance, Notes, Feed, System) with a **`+ Widgets`** visibility picker, per-card hide/show, dedicated autohide top bar, preset sizing, Arrange mode, and per-module toggles in Options.
- **Calendar**: Month / Week / Day / Agenda views, pure Today plaque mode, recurring rules (`BYDAY`, `EXDATE`, `DURATION`, multi-day all-day ranges), `.ics` import/export, read-only iCal URL subscriptions, and **local-only native Google Calendar two-way sync** (OAuth 2.0 PKCE directly in Rust — no hosted server or database; refresh tokens sealed with Windows DPAPI / AndroidKeyStore).
- **Weather**: Atmospheric Minimalist view with city or ZIP search, GPS/network location pin, hourly strip + 7-day thermal range forecast (Open-Meteo + MET Norway fallback), RealFeel, UV, US AQI, and sunrise/sunset.
- **World Clock**: live digital/analog glass clocks, Clock-only mode, customizable city list, and DST change notices.
- **Notes**: colored sticky notes with rich text, checklists, photos, freehand ink with undo/redo, HTML sanitization, search & color-filter bar, **Group by color** mode, top **Floating on desk** strip, and desktop floating sticky windows.
- **Finance**: Markets (PSEi 30, global indices, **26 FX pairs** including `CNY/PHP` and `USD/CNY` with live 1D `%` & sparks, **19 crypto assets** with `BTC/USD` parity across widget/tape/board, universal 50-currency + crypto converter, screener, dedicated Crypto/FX quote sheets, CFA desk & research PDF, Facts vs Rumors) and Cash Books (cash, bank, e-wallet, cards, budgets, masked balances, CSV/JSON export).
- **Feed & Topics**: RSS reader with country packs, daily digest, topic clustering, Saved hub (.md / PDF export), widget `Latest · Topics · Saved · Digest` modes, HTML-safe RSS parsing, zero-network source monogram badges, and mute/hide curation.
- **System**: native OS resource monitor with zero extra Rust crates or admin drivers — **Windows** (CPU + live GHz, universal multi-GPU via runtime DXGI + per-LUID PDH for **AMD, Intel & NVIDIA** + optional `nvml.dll` temp/fan/power, RAM/Commit, fixed drives + Disk R/W I/O, live `GetIfTable2` network ↓/↑, process/thread/handle counts, top 6 processes by RAM), **Linux** (DRM `gpu_busy_percent`/VRAM/hwmon temp), and **Android** (RAM/Swap, `StatFs` internal storage, battery `%` + `°C`, OS thermal status, live `TrafficStats` network, Adreno/Mali sysfs + WebGL GPU identification).
- **Quotes**: Wikiquote MediaWiki live quotes with 7-day offline cache, author/topic search, and CC BY-SA attribution.
- **Floating Desk (Windows)**: pop out notes or widgets into native always-on-top / behind-windows / click-through desktop windows with zero-latency native Win32 snapping & alignment guides, easy resize handles, smart close-to-tray, app-wide right-click context menu, Windows auto-start option, unlimited storage with configurable profile backup destination, tray menu, `Ctrl+Shift+A` summon/hide hotkey, and `Ctrl+Shift+F12` global unlock.

## Folder layout

```text
Atrium/
├── src/
│   ├── components/         # Feature-grouped UI (shell, floats, widgets, calendar, finance, feed, notes, weather, clock, quotes, system, options, ui)
│   └── lib/                # Domain-grouped logic (core, state, desktop, calendar, finance, feed, weather, clock, quotes, notes, system, export, __tests__)
├── src-tauri/              # Rust backend (net, gcal OAuth PKCE, state_file, backup, snap, startup, sysmon, desk, android/MainActivity.kt)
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
