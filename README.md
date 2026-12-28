<div align="center">

<img src="public/icon-192.png" alt="Atrium icon" width="72" height="72" />

# Atrium

**Local-first personal command center for Windows, Android, and Web.**  
News & Feeds · Sticky Notes & Ink · Stocks & Markets · Calendar · Weather · Native System Monitor

[![Version](https://img.shields.io/badge/version-1.4.2-18181b?style=flat-square)](CHANGELOG.md)
[![Windows](https://img.shields.io/badge/Windows-NSIS%20x64-0078D4?style=flat-square)](https://github.com/eect13/atrium/releases/latest)
[![Android](https://img.shields.io/badge/Android-arm64%20APK-3DDC84?style=flat-square)](https://github.com/eect13/atrium/releases/latest)
[![Web Preview](https://img.shields.io/badge/Web-Live%20Preview-52525b?style=flat-square)](https://eect13.github.io/atrium/)
[![CI](https://github.com/eect13/atrium/actions/workflows/check.yml/badge.svg)](https://github.com/eect13/atrium/actions/workflows/check.yml)

[Download Latest Release](https://github.com/eect13/atrium/releases/latest) · [Live Web Preview](https://eect13.github.io/atrium/) · [Setup Guide](docs/SETUP.md) · [Changelog](CHANGELOG.md)

</div>

---

All personal data stays on your device (`atrium.v1` with IndexedDB overflow and atomic `.json` + rolling `.bak` backup on desktop). Zero hosted accounts, zero tracking, zero external font requests.

## Look

<p align="center">
  <img src="docs/shots/dashboard.png" alt="Atrium Dashboard" width="100%" />
</p>

| System Monitor | Feed & Topics |
| :---: | :---: |
| ![System](docs/shots/system.png) | ![Feed](docs/shots/feed.png) |
| **Markets & Stocks** | **Notes & Ink** |
| ![Markets](docs/shots/markets.png) | ![Notes](docs/shots/notes.png) |
| **Calendar** | **Weather** |
| ![Calendar](docs/shots/calendar.png) | ![Weather](docs/shots/weather.png) |

<details>
<summary>More screenshots — Books ledger</summary>

![Books](docs/shots/books.png)

</details>

## Highlights

- **Feed & Topics**: RSS reader with country packs, daily digest, topic clustering, Saved hub (`.md` / PDF export), widget `Latest · Topics · Saved · Digest` modes, one-click **Clip to note**, HTML-safe parsing, source monogram badges, and fast multi-source mixing.
- **Notes & Ink**: tactile colored sticky notes (8 WCAG-AAA swatches), rich text, interactive checklists, photos, freehand ink with undo/redo, live search & color filter chips, **Group by color** mode, List/Board toggle, and floating desktop sticky windows.
- **Stocks & Markets**: **Stocks-first** default view (PSEi 30, global indices, 26 FX pairs, 19 crypto assets with `BTC/USD` parity, universal 50-currency + crypto converter, screener, dedicated Quote Sheets, and optional Cash Books ledger toggleable anytime).
- **Command Bar (`Ctrl+K`)**: jump to any view, open a ticker Quote Sheet directly (`BTC`, `AAPL`), create notes (`note: buy rice`), log expenses (`spend 500 Grab`), or quick-add events (`Lunch Friday 1pm`).
- **Dashboard & Floating Desk (Windows)**: modular 8-widget Bento grid with `+ Widgets`, `Arrange` drag/resize, compact mode, shadow customization, light/dark themes, native Win32 snapping & alignment guides, cascading floats, tray menu, `Ctrl+Shift+A` summon/hide, and `Ctrl+Shift+F12` global unlock.
- **Weather**: Atmospheric Minimalist forecast with city/ZIP search, city-local timezones, day/night sky icons & ambient washes, hourly strip, 7-day thermal range bars, UV, US AQI, and sunrise/sunset.
- **Calendar**: Month / Week / Day / Agenda views, pure Today plaque, recurring rules (`BYDAY`, `EXDATE`, `DURATION`), `.ics` import/export, iCal subscriptions, and local-only native Google Calendar two-way sync (OAuth 2.0 PKCE directly in Rust; tokens sealed via Windows DPAPI / AndroidKeyStore).
- **System Monitor**: native OS telemetry with zero extra drivers — **Windows** (CPU/GHz, multi-GPU via DXGI + PDH + optional `nvml.dll`, RAM/Commit, fixed drives & Disk R/W I/O, network ↓/↑, top processes), **Linux** (DRM/hwmon), and **Android** (RAM/Swap, storage, battery/thermal, network, GPU).
- **World Clock & Quotes**: optional digital/analog clocks with DST notices and Wikiquote offline-cached quotes.

## What's New in 1.4.2

- **Typography & calm surfaces**: unified sans numerals and mono uppercase eyebrows across Clock, Calendar, Weather, and Clock view; flat Weather cards with cap-height `°C`/`°F` alignment; hover-softened Notes formatting bar; monochrome Calendar today ring; balanced Options `General` layout.
- **Compact mode zero-clipping**: clean `196px` 1-row Compact Weather, Feed, and Calendar layouts with zero mid-row slicing.
- **Feed & Finance upgrades**: in-flow Feed headline actions, live time-of-day 3-column `DigestHero`, stories above the fold, single `"Saved"` heading, unified 4-dropdown Finance Screener with PH-only PSE session screening, 4-char monograms (`SMPH`, `AAPL`), non-bleeding Quote Sheet header, and Dashboard Finance **Session Movers** + **Market Pulse**.
- **Offline-first & secure core (1.4.1)**: zero external Google Fonts requests, DNS-rebinding SSRF guard in Rust, redirect validation in Vite proxy, rolling `.bak` state recovery, fast multi-source Feed mixing, and real-browser CDP E2E smoke tests (`npm run test:e2e`).

## Project Structure

```text
Atrium/
├── src/
│   ├── components/         # Feature-grouped UI (shell, floats, widgets, calendar, finance, feed, notes, weather, clock, quotes, system, options, ui)
│   └── lib/                # Domain-grouped logic (core, state, desktop, calendar, finance, feed, weather, clock, quotes, notes, system, export, __tests__)
├── src-tauri/              # Rust backend (net, gcal OAuth PKCE, state_file, backup, snap, startup, sysmon, desk, android/MainActivity.kt)
├── scripts/                # Build, test, E2E smoke (e2e-smoke.mjs), and packaging scripts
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
npm run test:e2e     # Zero-dependency headless Chrome/Edge CDP smoke suite
npm run build        # Production SPA bundle -> dist/
```

### Packaging
- **Windows NSIS installer**: `npm run build:windows` (or `build-windows.bat`) → `releases/Atrium-1.4.2-windows-x64-setup.exe`
- **Android arm64 APK**: `npm run build:android` (or `build-android.bat`) → `releases/Atrium-1.4.2-android-arm64.apk`
- **Both installers**: `npm run build:all` (or `build-all.bat`) → writes both into `releases/`
