# Changelog

All notable changes to Atrium. Versions match `package.json`, `src-tauri/tauri.conf.json`, `src-tauri/Cargo.toml` and `src/lib/core/version.ts`.

## 1.4.2 — 2026-12-29

Anti-AI-Slop design polish, Clock & widget typography unification, zero-clipping Compact layouts, Feed above-the-fold density, and Finance Screener / Quote Sheet refinements.

### Typography, Weather & Compact Parity
- **Clock & widget typography unification**: standardized numeric displays (`font-sans font-medium tabular-nums`) across the Clock widget, Clock view, Weather hero, and Calendar day numerals (`font-normal`), with matching mono uppercase eyebrows (including `MANILA`).
- **Weather polish**: removed corner ambient glow wash for a flatter, calmer card surface and aligned the `°C` / `°F` unit near cap-height clear of rain copy.
- **Compact mode zero-clipping**: raised compact grid row height to `196px`, gated 1-row Compact Weather strips cleanly (re-enabling automatically when resized to 2 rows), bounded 1-row Compact Feed rows without breaking the `Compact headlines` toggle, and tightened Calendar day-hero spacing (`15.35px` clearance above `+ Add event...`).

### Feed, Finance & Cross-App Polish
- **Feed polish**: converted headline action buttons to in-flow flex siblings (zero overlap), added a live time-of-day 3-column `DigestHero`, compacted `SummaryBlock` and the `Stories` search toolbar to pull stories above the fold, removed duplicate `"Saved"` heading, and deduplicated the Topics sidebar `+ Follow a topic` button.
- **Finance Screener & Quote Sheet**: unified 4-dropdown fundamental filter bar with vertically centered `FIELD_SELECT` text, tucked secondary screens behind `More screens`, added PH-only local PSE session screening (`Gainers` / `Losers` / `Active`), expanded ticker monograms to 4 letters (`SMPH`, `AAPL`), pulled the first Screener row above `y < 600px`, fixed the non-bleeding Quote Sheet header, trimmed repetitive copy, and balanced the 2-ticker Dashboard Finance card with **Session Movers** (`Gainers` / `Losers`) and **Market Pulse**.
- **System, Notes, Calendar, Options & Quotes**: hid dead CPU/GPU placeholders in System Web preview for a clean 2-col live telemetry grid, softened the resting `NoteFormat` bar on Board notes, calmed Calendar Month/Week borders with a monochrome today ring, rebalanced Options `General & profile` to single-column `max-w-3xl`, and added the `·` separator on inline Quotes attribution.

## 1.4.1 — 2026-12-26

Security, offline typography, storage safety, widget modularization, compact/Gestalt parity, multi-source Feed performance, and real-browser E2E smoke testing.

### Security, Offline & Storage Reliability
- **True offline typography**: removed live Google Fonts `<link>` tags from `index.html` and cleaned `tauri.conf.json` CSP/devCsp; switched `@theme` font tokens to crisp local system stacks (`Segoe UI Variable` / `Georgia` / `Cascadia Mono`).
- **DNS-rebinding SSRF hardening (`src-tauri/src/net.rs`)**: `fetch_text` now resolves hostnames and rejects private, loopback, link-local, ULA, and IPv4-mapped loopback targets before making requests.
- **Vite proxy redirect guard (`vite.config.ts`)**: replaced `redirect: "follow"` with a manual 6-hop loop validating every `Location` target via `publicHttpUrl()`.
- **Rolling `.bak` recovery (`src-tauri/src/state_file.rs`)**: keeps the previous valid `atrium.v1.json.bak` on every atomic write and falls back automatically if primary state is missing or truncated.
- **Web IndexedDB revision tracking (`big-storage.ts`)**: tracks monotonic `atrium.v1.rev` on web writes so IndexedDB overflow recovery always picks the newest revision.

### Performance, Architecture & Polish
- **Modularized widgets**: split `widgets.tsx` (`2,280` lines) into 7 focused per-widget modules (`weather-widget.tsx`, `quote-widget.tsx`, `finance-widget.tsx`, `notes-widget.tsx`, `news-widget.tsx`, `clock-widget.tsx`, `system-widget.tsx`) behind a 75-line barrel coordinator.
- **Isolated root shell (`atrium-app.tsx`)**: removed `windows` and `notes` subscriptions from the root shell so typing in notes and dragging floats no longer re-render the entire app frame.
- **Multi-source Feed performance**: 135× faster `mixStories`, inverted token index, per-URL parsed feed cache, `AbortSignal` cancellation, throttled progressive rendering, and debounced snapshot writes.
- **Compact mode & Gestalt UI/UX parity**: fixed Tailwind v4 `@custom-variant dark` for `<html class="light">`, fixed `SourceFavicon` light-mode contrast, fixed Weather unpinned vertical centering, stopped global Compact from disabling explicit per-widget toggles, fixed stale Dashboard Size radio checkmarks, added `Shadow` toggle to web floats, hid narrow Calendar pill below `240px`, normalized legacy `"agenda"` float menus, and added `cascadeBox` so sequential floats don't stack identically.
- **Real-browser E2E smoke suite (`npm run test:e2e`)**: zero-dependency headless Chrome/Edge CDP script verifying zero external font requests, zero runtime errors, Dark Normal/Compact toggles, real Light-mode computed contrast, float cascade, and narrow plaque fit.

### Release Hygiene
- **Build traceability (`scripts/deploy.mjs`)**: logs the git short SHA and warns when packaging from a dirty working tree.

## 1.4.0 — 2026-12-21

UX, contrast, widget parity, Google Calendar onboarding, Finance clarity, FX & Crypto expansion, Feed modes & HTML fixes, System Resource Monitor (with GPU & Android JNI), Dashboard `+ Widgets` picker, zero-latency Win32 snapping, app-wide context menu, Windows startup, unlimited storage, and GitHub Pages deployment.

### System Resource Monitor & Dashboard Widgets
- **Native System Monitor (Windows)**: CPU load, model name & live GHz (PDH `% Processor Performance`), **universal multi-GPU** via runtime DXGI + per-LUID PDH (**AMD, Intel & NVIDIA**, dedicated & shared iGPU memory) enriched with `nvml.dll` temp °C, fan %, power W when NVIDIA is present, RAM & Commit, fixed drives & live Disk R/W I/O, live `GetIfTable2` network throughput (`↓ / ↑`), Process/Thread/Handle counts, and Top 6 processes by RAM.
- **Native System Monitor (Android & Linux)**: Android RAM & Swap (`/proc/meminfo`), internal storage (`StatFs`), battery `%` + charging + `°C`, OS thermal status (`PowerManager`, API 29+), live network (`TrafficStats`), and Adreno/Mali sysfs + WebGL GPU identification; Linux DRM `gpu_busy_percent` / VRAM / hwmon temp. Honest `cpuAvailable: false` / `utilAvailable: false` gating when OS restricts counters.
- **Gestalt UI/UX Grouping (Options & Notes)**: Options grouped into **General · Workspace · Features · Data & System** with sticky category tabs, context-aware jump pills, and a new **Notes** options card; Notes adds live search, dynamic paper-color filters, **Group by color** mode, and a top **Floating on desk** strip with `Unpin all`. Fixed narrow Feed widget title truncation.
- **System widget & Options parity**: `Overview · Rings · Compact` modes, `Show GPU` / `Show disk` / `Live sparklines` / `Uptime & battery` toggles, dedicated **System widget** section in Options › Widgets, and full Floating Desk parity.
- **Dashboard `+ Widgets` picker & hide/show**: added a **`Widgets`** button next to `Arrange` on Dashboard (plus per-card switches in Options › Dashboard and `Hide from dashboard` in each card's `⋯`/right-click menu) backed by persisted `dashHidden`.

### Desktop, Feed & Storage Improvements
- **Feed widget modes & HTML-safe RSS parsing**: `Latest · Topics · Saved · Digest` inline modes in the widget bar and Options › Widgets; fixed `parseRss` entity-decoding order and sanitized cached headlines/descriptions to eliminate leaked `<a href...>` fragments; refined 2-column widget alignment across Feed, Finance, Weather, Notes, Clock, and Calendar.
- **Zero-latency native Win32 snapping & easier resize handles**: HWND `WM_MOVING` / `WM_SIZING` / `WM_EXITSIZEMOVE` subclass (`src-tauri/src/snap.rs`) with per-monitor DPI scaling, shadow-padding compensation, Alt bypass, magnetic alignment guides, and larger edge/corner resize hit zones.
- **App-wide right-click context menu & Windows startup**: consistent context menu across sidebar nav items, header, and pages (`app-context-menu.ts`); per-user `HKCU\...\Run` auto-start with optional `--startup` minimized-to-tray flag (`src-tauri/src/startup.rs`).
- **Unlimited storage & configurable backup destination**: IndexedDB overflow layer (`big-storage.ts`), removed 5 MB books quota and Feed user-data caps, and native folder/save dialogs in Options › Profile (`src-tauri/src/backup.rs`).

### FX & Crypto Upgrade
- **Expanded FX & Crypto catalog**: 26 FX pairs including `CNY/PHP`, `USD/CNY`, `EUR/USD`, `SGD/PHP`, `HKD/PHP`, `KRW/PHP`, and regional crosses; 19 crypto assets (18 Binance `*USDT` pairs + `USDT`).
- **Live FX 1D `%` change & multi-day sparks**: parallel `open.er-api.com` + cached 14-day Frankfurter range, with Yahoo `BASEQUOTE=X` spark fallback for non-ECB currencies.
- **`BTC/USD` parity across surfaces**: Dashboard/Float Finance widget, top tape strip (now including `CNY/PHP`), and Crypto Movers all respect `USDT last`.
- **Universal FX & Crypto converter**: all 50 `BOOK_CCY` fiat currencies plus live crypto, quick pair presets (`USD → PHP`, `CNY → PHP`, `USD → CNY`, `BTC → USD`, `BTC → PHP`, `ETH → USD`), quick amounts, live rate + inverse rate, and 1-click **Watch**.
- **Dedicated Crypto & FX quote sheets**: asset-appropriate metrics, 24h/period range bars, inline mini converters, and `Spot` / `Inverse` / `Range24h` / `Mcap` glossary tooltips.
- **Search & formatting fixes**: slash/alias matching (`"chinese yuan"`, `"rmb"`, `"btc usd"`), canonical Binance/FX mapping in `resolveSearchWatch`, and high-precision `moneyQuote` for sub-cent crypto and sub-unit `JPY` crosses.

### Widget & Desktop Polish
- **Dedicated autohide top bar & preset sizing**: slim `28px` autohide bar and uniform `24px` buttons across Dashboard, In-page Float, and Native Float; content-suitable size presets and strict `⋯` / right-click parity.
- **Weather Atmospheric Minimalist overhaul**: Hero card, 4 metric pills, borderless hourly strip, 7-day warm-to-cool thermal range bars, and glass Bento stat cards; fixed outer-wash clipping.
- **Calendar pure Today mode & Clock polish**: `D · W · M · List · ‹ ›` in autohide bar, pure Today plaque, Event dots cleanup, minute-aligned Clock ticks, glass cards, and removed decorative useless status dots / work-hours clutter.
- **Desktop readiness fixes**: `Ctrl+Shift+A` global summon/hide hotkey, smart close-to-tray (hides only when detached floats or pinned notes are active), fixed cursor-anchored native right-click menu, zero-network source monogram badges in NewsPeek, and GitHub Pages workflow (`.github/workflows/pages.yml`).

### Notes
- **Refined 8-swatch high-contrast palette**: 4 refined neutrals (Crisp White, Warm Paper, Cool Mist, Charcoal) + 4 classic sticky tints (Soft Butter, Sage Mist, Sky Tint, Lavender) — every preset clears WCAG AAA (≥ 14:1).
- **Dark-mode & custom color polish**: ink-aware hover states (`hover:bg-current/10`), raised placeholder/header contrast, and a live WCAG AA/AAA contrast badge inside the custom color picker.

### Finance
- **Clearer balance status wording**: replaced terse "On hand / In / Out / Post" with **Available balance**, **This month: Income · Spent · Net**, **Add account**, **Add transaction**, and **All types / Income / Expenses**.
- **Command-bar expense fix**: `spend 500 Grab` now automatically charges your primary active account instead of creating an unlinked transaction.
- **Finance widget Watch News toggle**: compact **Overview | Watch News** segmented toggle (and `⋯` menu option) showing ticker badges, headlines, source, and age as clickable links for your watched stocks.
- **Finance analysis tooltips (`QuoteSheet`)**: hover + tap plain-English glossary tooltips for every CFA & technical term (`PE`, `E/P`, `P/B`, `Yield`, `ROE`, `NIM`, `NPL`, `CET1`, `PSEi wt`, `52w`, `Vol`, `52w chg`, `SMA50`, `RSI`, `Spark r / β`, `Support / Pivot / Resistance`, `Standpoint`, `Weighting / MTAR`).

### Widgets & Calendar
- **Calendar widget Day / Week / Month switcher**: inline segmented view toggle + `‹` / `Today` / `›` date stepping + persisted **Auto / Day / Week / Month** mode in `⋯` options.
- **Gestalt UI/UX & Dashboard ↔ Float parity**: unified card header borders, padding, and list-row dividers across Dashboard, In-page Floats, and Native Floats; unified live-updating Weather date/city header across Dashboard and Float; mirrored missed-source notices to Floating News.

### Google Calendar Easy + Secure Sign-in
- **Build-time `.env.local` support (`src-tauri/build.rs` + `.env.local.example`)**: optionally bake your Desktop OAuth Client ID into personal builds (git-ignored) for true 1-click sign-in.
- **1-click Google OAuth JSON import & security badge**: import Google Cloud's downloaded `client_secret_*.json` directly in-app, plus guided 3-step setup and visible DPAPI / Android Keystore security assurance.

### Feed Bug Fixes
- Dashboard & Floating News now respect Feed curation (`muted` sources, `hidden` stories, `pinned` stories) and preserve uncapped `all` stories across reloads.
- Made `Topic · …` and `Source · …` search pills clickable filters.
- Added inline Save (Bookmark) and Hide actions with Undo directly on `Feed › Latest` stories.
- Fixed stock-scoped interest error retry state and eliminated stale double-fetch races when adding sources in `FeedSources`.

## 1.3.0 — 2026-12-09

Full-stack audit, local-first native architecture cleanup, security hardening, bug fixes, and folder restructure (supersedes Cards 161–237).

### Architecture & Workspace
- **Native-only focus (Windows Desktop + Android APK)**: removed all unused web/Vercel/Grok/server/Neon Postgres/Better-Auth scaffolding and pruned 40 unused npm packages.
- **Flattened root layout**: moved source tree directly into `Atrium/` (no nested `Source/` folder); installers output cleanly to `Installers/Windows/` and `Installers/Android/`.
- **Clean domain folder structure**: organized `src/lib/` (`core`, `state`, `desktop`, `calendar`, `finance`, `feed`, `weather`, `clock`, `quotes`, `notes`, `export`, `__tests__`) and `src/components/` (`ui`, `shell`, `floats`, `widgets`, `calendar`, `finance`, `feed`, `notes`, `weather`, `clock`, `quotes`, `options`).
- **Unified build pipeline**: single SPA `vite.config.ts` (`dist/`), `index.html` with external `public/theme-init.js`, cross-platform `scripts/run-tests.mjs`, and zero-warning ESLint/TypeScript/Cargo baseline.

### Pure Native Local-Only Google Calendar (Option A)
- **Zero-backend OAuth 2.0 PKCE in Rust (`src-tauri/src/gcal.rs`)**: 1-click browser sign-in over an ephemeral `127.0.0.1` loopback callback — no Vercel server, no Postgres, no 6-character handoff code.
- **Tokens never enter the WebView**: refresh tokens are sealed with Windows DPAPI / AndroidKeyStore AES-256-GCM; Rust refreshes access tokens and proxies Google Calendar v3 directly.
- **Transient keystore protection**: Android Keystore / DPAPI transient failures never wipe a linked account.
- **Two-way sync & recurrence fixes**: background sync on app mount/focus/online, multi-day all-day date editing, `BYDAY` weekly expansion, `EXDATE` & `DURATION` & `VALARM` & Windows TZID ICS parsing, recurring `timeZone` preservation, and safe Agenda Remove/Skip flows.

### Security & Stability Fixes
- **Eliminated Windows shell injection** in `open_url` (replaced `cmd /C start` with Win32 `ShellExecuteW`) and implemented native Android `Intent.ACTION_VIEW` over JNI.
- **Hardened Rust HTTP proxy (`src-tauri/src/net.rs`)**: per-hop SSRF redirect blocking (trailing dots, IPv4-mapped IPv6, CGNAT/private ranges), streaming byte cap, header allowlist, shared `reqwest::Client`.
- **Hardened CSP & least-privilege Tauri capabilities**: removed `'unsafe-inline'` scripts, split `desktop.json` into `desktop-main.json`, `desktop-floats.json`, and `desktop-menu.json`, set `android:allowBackup="false"`.
- **Sticky note HTML sanitizer (`note-sanitize.ts`)**: strict allowlist sanitizer on paste and render, preventing stored/pasted XSS while preserving checklists.
- **Android `MainActivity.kt` unified**: edge-to-edge system bar insets, WebView pinch-zoom, and hardware Back button now coexist in one tracked file (packaging no longer overwrites it).
- **UI & state fixes**: fixed profile restore revision bump, float theme sync, native float formatting bar, dark-mode Notes list icons, stuck Quotes author dropdown, Clock touch reordering and cross-midnight shared work hours, `PlaceField` blur safety, CSV formula neutralization, and external link routing across all views.

## Unreleased — Card 165 (historical notes)

### Calendar (Cards 161, 162, 164)
- Month grid: the row owns the height and the card fills it (U1); phone rows use 8px bar slots with 2 bars + "+N" on overflow (U2); singles fill the first free slot of their own cell, 28px date track, whole-cell day button (U6).
- One CalendarToolbar (U3): desktop title · ‹ Today › · view switch · Import ICS · Export · Accounts · New event · Float; phone title + New event + ⋯ (Import ICS, Export, Calendar accounts…, Float), nav row, full-width switch.
- Day view is a day agenda: all-day/span strip, timed rows with a mono time column, now line on today; no embedded month grid or second switch (U5). Widget selected-day bars get a 2px keyline (U4).
- Calendar accounts sheet (Card 164) from the toolbar, the phone ⋯ menu and Options › Calendar: Google (sign in, connecting, connected, sync now, disconnect with confirm), Google calendar picker with Atrium-only colours and show/hide, Other calendars (iCal URL / ICS, read-only, refresh, remove with confirm, subscribe / import), sync banners (failed, expired, offline, read-only access).
- Real Google two-way sync behind a `CalendarSource` interface: Google read + write, ICS / iCal read-only. Tokens stay on the server (refresh tokens sealed with AES-256-GCM in Postgres); the web app uses an httpOnly cookie, desktop signs in in the system browser and claims a one-time hand-off. Incremental sync tokens with a full re-sync on 410; writes use If-Match and queue locally when Google is unreachable.
- Events from read-only calendars open view-only; New event offers only writable calendars, primary first.
- Without the server settings the sheet says Google Calendar isn't set up and lists the missing setting names; nothing is faked. The old connector-gateway "Connect calendar" path is removed.

### Widgets (Card 161 A)
- Clock: 44px mono hero, a 24h day/night band per city with work hours (new `clockPrefs.workHours`, default 09:00–18:00, editable in the Clock tab), work/off/night status, a clock-change notice when one is ≤30 days away, optional shared work hours.
- Calendar: + quick add into the New event dialog, Up next with a minute countdown, 08:00–20:00 free/busy strip with a text summary; an empty day reads "Free".
- Clock and Calendar widgets get a ⋯ options menu (`dashPrefs.widgets`); helper text is off by default.

### Topic Finder (Card 161 A)
- Topic Finder replaces the Resource hub: stories grouped across sources and ranked by value with a why-this list; Following = Feed interests, Saved = the hub (same .md / PDF export), Dismissed kept 30 days with Undo and "Less like this".

### Quotes
- Citation lines that name a reporter or source ("Quoted by Legge") are no longer taken as the author; quote caches move to `atrium.quotes.v2` and the old ones are dropped once.

## 1.2.48 — 2026-10-12

Covers Cards 134–154 on `c134/atrium-clock-tab` (since the 1.2.47 pack at `a76307a`).

### Clock (Cards 134, 139)
- Clock sidebar module after Weather (hideable) and a Clock tab: local time, world-clock cards (drag reorder, confirm remove), city search, 24h switch; Options › World clock links to it. Dashboard widget and Clock float share one zone list (`a76307a`).
- Clock widget option A: list rows, 6 shown plus "+N more in Clock tab" (`1248393`).
- 44px targets for Clock remove-confirm, Dashboard header and Float buttons; whole Options switch row toggles (`1248393`).
- The Clock view persists across reloads (`da5cdc6`).

### Calendar (Cards 140, 147, 149)
- Continuous multi-day bars in the Calendar widget and full Calendar from one shared span layout; spans cross week rows and month edges, Card 122 ICS exclusive ends kept (`c931a48`).
- Timed events of 12 hours or more keep their time range; only true all-day events say "All day" (N2).
- Event Delete and agenda Remove ask first with the shared ConfirmRow (N1).
- Event colour swatches get an input-colour ring, a check when selected and hue names (Lavender, Sage, Banana, Flamingo, Grape); selects use the shared field style.
- Range labels show the year outside the current desk year; phone month shows 6px bars instead of one-letter pills; view segments use `rounded-xl`; empty day reads "Nothing scheduled".

### Form 142 hit areas and shared controls (Card 144)
- `--spacing-hit` (44px) token and hit-area utility; 44px Button, Input and Switch hit areas; shared CloseButton and ConfirmRow (Feed source remove, hub, categories, cities); digest pill, Sources dialog, Hub Save, theme toggle, Notes Float and Windows at 44; taller Float title bars (`b9caf5d`, `b5a4f3b`, `a29d3e9`).
- New `--color-input` token: input and select borders reach 3:1 against cards and fills (Form 149).
- Esc cancels an open confirm first; a second Esc closes the dialog (Form 149).

### Quotes (Cards 144, 147, 148, 149)
- Wikiquote MediaWiki API replaces BrainyQuote as the only live source: daily, topics, author, search; 7-day per-view cache that survives reloads and is never replaced by an empty answer; Refresh rechecks the current view only; 42 built-ins stay as the offline set (`d6a157d`).
- Every Wikiquote quote carries its own attribution on the Quotes page, Dashboard widget and float: Wikiquote page link · CC BY-SA 4.0 link · "excerpt edited" (B1, Scout S1).
- The footer gives the true reason when only built-ins show: filter matched none, Wikiquote didn't answer, or offline (N3).
- Day-seeded order instead of A–Z, "Showing N of M" and Show more (16, or 24 for authors), and a "Search Wikiquote for …" step when a filter finds only built-ins. All adds one rotating live topic per day.
- Requests follow Wikimedia etiquette: versioned User-Agent with an issue-tracker contact, `maxlag=5`, one at a time at least 1 s apart, Retry-After or 5 s doubling backoff (3 tries) before falling back to the cache, gzip on desktop.
- Funny reads Wikiquote's Comedy page; four built-ins re-sourced or re-attributed (Will Durant, Marcus Aurelius, Seneca, Nelson Mandela).

### Finance (Cards 147, 149)
- Transaction Remove (dialog and register), watcher Remove, and Account and Budget Delete all ask first with ConfirmRow (N1, Form 149).
- Quote dialog peer tickers and the Quote widget's Random button are 44px (N4, N6).

### Card 154 (Critic 150, Form 152, Scout 153)
- Quote float: the quote and Random scroll; a pinned 44px footer (top border) keeps "— author" (truncated, tooltip), Wikiquote and CC BY-SA always visible. `QuoteAttribution` has stack and inline layouts (B1).
- Selects get the same focus-visible ring as inputs (B2).
- The Dashboard quote widget and its float show the same session quote; Random in one updates the other. Stored in localStorage per app launch (N9).
- Account cards get a 44px ⋯ menu (Edit, Show/Hide number), shared with Hub cards as `ui/overflow-menu`; Enter on the active card opens Edit, Shift+F10 opens the menu (N11).
- The web build sends `AtriumDesk/1.2.48 (…/issues) Node.js/22 undici` to Wikiquote; desktop keeps `reqwest/0.12` (N10).
- Retry-After also accepts an HTTP-date, and waits are capped at 15 minutes on web and desktop (N12).
- Seven built-in quotes corrected per Scout 153: Einstein re-worded (LIFE 1955); Twain ×2, Buddha, Sun Tzu, Confucius, Gandhi swapped for Wikiquote-sourced lines.

### Tests
- Card 154: session-quote mirror and stale-launch tests; Retry-After seconds, HTTP-date and cap tests (TS and Rust).
- `event-cats.test.ts` import fixed so `test:src` runs under Node strip-types (`737db05`).
