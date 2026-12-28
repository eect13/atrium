#!/usr/bin/env node
/**
 * Zero-dependency real-browser E2E smoke suite for Atrium (`npm run test:e2e`).
 * Serves `dist/` via Vite preview, launches local Chrome/Edge headless with CDP
 * (using Node 22 built-in `WebSocket`), and verifies rendering, offline font hygiene,
 * Compact mode toggles, Light mode computed contrast, float cascade, and plaque fit.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import net from "node:net";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function findBrowser() {
  const candidates = [
    process.env.ATRIUM_E2E_BROWSER,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ].filter(Boolean);
  return candidates.find((p) => existsSync(p)) ?? null;
}

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHttp(url, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(1000) });
      if (r.ok) return r;
    } catch {
      /* keep polling */
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ${url}`);
}

class CdpClient {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Map();
  }
  async open() {
    await new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve, { once: true });
      this.ws.addEventListener("error", reject, { once: true });
    });
    this.ws.addEventListener("message", (ev) => {
      const msg = JSON.parse(String(ev.data));
      if (msg.id && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
        else resolve(msg.result);
      } else if (msg.method && this.listeners.has(msg.method)) {
        for (const fn of this.listeners.get(msg.method)) fn(msg.params);
      }
    });
  }
  on(method, fn) {
    if (!this.listeners.has(method)) this.listeners.set(method, []);
    this.listeners.get(method).push(fn);
  }
  send(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }
  async eval(expression) {
    const res = await this.send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(res.exceptionDetails.text || res.exceptionDetails.exception?.description || "Eval failed");
    }
    return res.result?.value;
  }
  close() {
    try {
      this.ws.close();
    } catch {
      /* ignore */
    }
  }
}

async function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function main() {
  if (!existsSync(join(ROOT, "dist", "index.html"))) {
    throw new Error("dist/index.html not found — run `npm run build` first.");
  }
  const browserPath = findBrowser();
  if (!browserPath) {
    throw new Error("No Chrome/Edge binary found (set ATRIUM_E2E_BROWSER).");
  }

  const previewPort = await getFreePort();
  const baseUrl = `http://127.0.0.1:${previewPort}/`;
  const userDataDir = mkdtempSync(join(tmpdir(), "atrium-e2e-"));

  const previewProc = spawn(
    process.execPath,
    [join(ROOT, "node_modules", "vite", "bin", "vite.js"), "preview", "--host", "127.0.0.1", "--port", String(previewPort), "--strictPort"],
    { cwd: ROOT, stdio: "ignore", windowsHide: true },
  );

  let browserProc = null;
  let cdp = null;
  const results = [];
  const consoleErrors = [];
  const pageExceptions = [];
  const requestedUrls = [];

  const record = (name, ok, detail = "") => {
    results.push({ name, ok, detail });
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  };

  try {
    await waitForHttp(baseUrl);

    browserProc = spawn(
      browserPath,
      [
        "--headless=new",
        "--disable-gpu",
        "--disable-extensions",
        "--no-first-run",
        "--no-default-browser-check",
        "--disable-background-networking",
        "--remote-debugging-port=0",
        "--remote-allow-origins=*",
        `--user-data-dir=${userDataDir}`,
        "about:blank",
      ],
      { stdio: ["ignore", "ignore", "pipe"], windowsHide: true },
    );

    const wsBase = await new Promise((resolve, reject) => {
      let buf = "";
      const t = setTimeout(() => reject(new Error("Timed out waiting for CDP endpoint")), 12_000);
      browserProc.stderr.on("data", (chunk) => {
        buf += chunk.toString();
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
        if (m) {
          clearTimeout(t);
          resolve(m[1]);
        }
      });
      browserProc.on("exit", (code) => {
        clearTimeout(t);
        reject(new Error(`Browser exited early with code ${code}`));
      });
    });

    const debugPort = new URL(wsBase).port;
    const targetsRes = await waitForHttp(`http://127.0.0.1:${debugPort}/json/list`);
    const targets = await targetsRes.json();
    const pageTarget = targets.find((t) => t.type === "page");
    if (!pageTarget?.webSocketDebuggerUrl) throw new Error("No page target found in CDP");

    cdp = new CdpClient(pageTarget.webSocketDebuggerUrl);
    await cdp.open();

    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Network.enable");
    await cdp.send("Fetch.enable", {
      patterns: [{ urlPattern: "*__atrium_proxy*" }],
    });
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1440,
      height: 900,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const SEED_RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel><title>Seed Feed</title>
<item><title>Local-first desk headline one for compact line wrap testing across narrow cards</title><link>https://example.com/1</link><pubDate>${new Date().toUTCString()}</pubDate><category>World</category></item>
<item><title>Second deterministic headline verifying light mode source badge contrast</title><link>https://example.com/2</link><pubDate>${new Date().toUTCString()}</pubDate><category>Tech</category></item>
<item><title>Third headline checking multi-source monogram color diversity in light mode</title><link>https://example.com/3</link><pubDate>${new Date().toUTCString()}</pubDate><category>Markets</category></item>
</channel></rss>`;

    cdp.on("Fetch.requestPaused", (p) => {
      void cdp.send("Fetch.fulfillRequest", {
        requestId: p.requestId,
        responseCode: 200,
        responseHeaders: [{ name: "content-type", value: "application/rss+xml; charset=utf-8" }],
        body: Buffer.from(SEED_RSS, "utf8").toString("base64"),
      }).catch(() => {});
    });

    cdp.on("Network.requestWillBeSent", (p) => {
      if (p?.request?.url) requestedUrls.push(p.request.url);
    });
    cdp.on("Runtime.consoleAPICalled", (p) => {
      if (p?.type === "error") {
        const msg = (p.args ?? []).map((a) => a.value ?? a.description ?? "").join(" ");
        consoleErrors.push(msg);
      }
    });
    cdp.on("Runtime.exceptionThrown", (p) => {
      pageExceptions.push(p?.exceptionDetails?.text ?? "Unknown exception");
    });

    // Navigate & seed deterministic local state (note + cached news stories) so tests are 100% offline-safe.
    await cdp.send("Page.navigate", { url: baseUrl });
    await sleep(1200);

    await cdp.eval(`(() => {
      const now = new Date().toISOString();
      const items = [
        { title: "Local-first desk headline one for compact line wrap testing across narrow cards", link: "https://example.com/1", src: "Inquirer Sports", date: now },
        { title: "Second deterministic headline verifying light mode source badge contrast", link: "https://example.com/2", src: "Cebu Daily News", date: now },
        { title: "Third headline checking multi-source monogram color diversity in light mode", link: "https://example.com/3", src: "BBC World", date: now },
      ];
      localStorage.setItem("atrium.news.snap", JSON.stringify({ key: "seed-1,seed-2", items, missed: [], all: items }));
      const raw = JSON.parse(localStorage.getItem("atrium.v1") || '{"state":{},"version":35}');
      raw.state = raw.state || {};
      raw.version = raw.version || 35;
      raw.state.modules = {
        calendar: true, weather: true, clock: true, notes: true,
        finance: true, news: true, quotes: true, system: true,
      };
      raw.state.feeds = [
        { id: "seed-1", name: "Inquirer Sports", url: "https://example.com/rss-1.xml", tag: "Sports", enabled: true },
        { id: "seed-2", name: "Cebu Daily News", url: "https://example.com/rss-2.xml", tag: "News", enabled: true },
      ];
      raw.state.notes = [
        {
          id: "e2e-note-1",
          title: "Smoke note",
          text: "Body snippet line for compact toggle verification",
          color: "#ffffff",
          x: 16, y: 16, w: 220, h: 180, z: 1, pinned: false,
        },
      ];
      raw.state.windows = [];
      raw.state.theme = "dark";
      raw.state.dashPrefs = {
        widgets: {
          news: { mode: "latest", categories: true, compact: false, showActions: true, align: "auto" },
          notes: { snippets: true, align: "auto" },
        },
        look: {
          clockStyle: "digital",
          compact: false,
          deskOpacity: 86,
          deskShadow: 50,
          deskShadowOn: true,
          deskShadowStyle: "soft",
          deskSnap: "off",
          deskDim: true,
          deskNew: { lock: false, behind: false, frame: false },
        },
      };
      localStorage.setItem("atrium.v1", JSON.stringify(raw));
    })()`);

    await cdp.send("Page.reload", { ignoreCache: true });
    await sleep(1600);

    // Check 1: Version stamp + zero external Google Fonts
    const verInfo = await cdp.eval(`(() => ({
      hasVer: document.body.innerText.includes("V1.4.2") || document.body.innerText.includes("1.4.2"),
      isDark: !document.documentElement.classList.contains("light"),
      cardCount: document.querySelectorAll("[data-dash]").length,
    }))()`);
    record("Version 1.4.2 rendered on Dashboard", Boolean(verInfo?.hasVer && verInfo?.cardCount >= 6), `cards=${verInfo?.cardCount}`);

    const fontRequests = requestedUrls.filter((u) => u.includes("fonts.googleapis.com") || u.includes("fonts.gstatic.com"));
    record("Zero external Google Fonts requests", fontRequests.length === 0, fontRequests.length ? fontRequests.join(", ") : "0 requests");

    // Check 2: Weather unpinned empty state vertical centering (Dark Normal 2-row card)
    const weatherCenter = await cdp.eval(`(() => {
      const card = document.querySelector('[data-dash="weather"]');
      if (!card) return null;
      const body = card.querySelector(':scope > div.scroll-auto') || card.lastElementChild;
      const prompt = [...card.querySelectorAll('p')].find((p) => p.textContent?.includes('No place pinned'));
      const btnRow = prompt?.nextElementSibling;
      if (!body || !prompt || !btnRow) return null;
      const br = body.getBoundingClientRect();
      const bcs = getComputedStyle(body);
      const padTop = parseFloat(bcs.paddingTop) || 0;
      const padBot = parseFloat(bcs.paddingBottom) || 0;
      const pr = prompt.getBoundingClientRect();
      const rr = btnRow.getBoundingClientRect();
      const topGap = pr.top - (br.top + padTop);
      const botGap = (br.bottom - padBot) - rr.bottom;
      return { topGap: Math.round(topGap), botGap: Math.round(botGap), diff: Math.round(Math.abs(topGap - botGap)) };
    })()`);
    record(
      "Weather unpinned empty state vertically centered",
      Boolean(weatherCenter && weatherCenter.diff <= 8),
      weatherCenter ? `top=${weatherCenter.topGap}px, bottom=${weatherCenter.botGap}px` : "missing",
    );

    // Check 3: Light Mode Feed SourceFavicon contrast (real getComputedStyle luminance!)
    const lightCheck = await cdp.eval(`(async () => {
      const btn = [...document.querySelectorAll('button')].find((b) => /Switch to light|Toggle theme|Light/i.test(b.getAttribute('aria-label') || b.title || ''));
      if (btn) btn.click();
      else document.documentElement.classList.add('light');
      await new Promise((r) => setTimeout(r, 350));
      const isLight = document.documentElement.classList.contains('light');
      const badges = [...document.querySelectorAll('[data-dash="news"] span[aria-hidden]')].filter((s) => s.textContent && s.textContent.trim().length === 1 && getComputedStyle(s).width !== '0px');
      const parseLum = (col) => {
        const oklch = col.match(/oklch\\(\\s*([\\d.]+)/i);
        if (oklch) return Number(oklch[1]);
        const m = col.match(/\\d+(\\.\\d+)?/g);
        if (!m || m.length < 3) return 1;
        const [r, g, b] = m.slice(0, 3).map((v) => {
          const c = Number(v) / 255;
          return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
        });
        return 0.2126 * r + 0.7152 * g + 0.0722 * b;
      };
      const samples = badges.slice(0, 4).map((el) => {
        const color = getComputedStyle(el).color;
        return { letter: el.textContent.trim(), color, lum: Number(parseLum(color).toFixed(3)) };
      });
      return { isLight, samples };
    })()`);
    const badgesOk =
      Boolean(lightCheck?.isLight) &&
      Array.isArray(lightCheck?.samples) &&
      lightCheck.samples.length >= 1 &&
      lightCheck.samples.every((s) => (s.color.startsWith("oklch") ? s.lum < 0.65 : s.lum < 0.35));
    record(
      "Light mode SourceFavicon contrast (dark text wins)",
      badgesOk,
      lightCheck?.samples?.map((s) => `${s.letter}:${s.color}(lum=${s.lum})`).join(" ") || "no badges found",
    );

    // Check 4: Switch back to Dark + enable Compact widgets & verify toggles don't silently break
    const compactCheck = await cdp.eval(`(async () => {
      const btn = [...document.querySelectorAll('button')].find((b) => /Switch to dark|Toggle theme|Dark/i.test(b.getAttribute('aria-label') || b.title || ''));
      if (btn) btn.click();
      else document.documentElement.classList.remove('light');
      const raw = JSON.parse(localStorage.getItem("atrium.v1") || "{}");
      raw.state.dashPrefs.look.compact = true;
      localStorage.setItem("atrium.v1", JSON.stringify(raw));
      return true;
    })()`);
    if (compactCheck) {
      await cdp.send("Page.reload", { ignoreCache: true });
      await sleep(1400);
    }

    const compactState = await cdp.eval(`(() => {
      const hasCompact = Boolean(document.querySelector('.dash-grid[data-compact]'));
      const calCard = document.querySelector('[data-dash="calendar"]');
      const calHasAgenda = Boolean(calCard && (calCard.innerText.includes('Nothing today') || calCard.innerText.includes('Add event')));
      const noteCard = document.querySelector('[data-dash="notes"]');
      const noteHasSnippet = Boolean(noteCard && noteCard.innerText.includes('Body snippet line'));
      const wCard = document.querySelector('[data-dash="weather"]');
      const wH = wCard ? Math.round(wCard.getBoundingClientRect().height) : 0;
      return { hasCompact, calHasAgenda, noteHasSnippet, wH };
    })()`);
    record(
      "Compact mode keeps Calendar agenda & Notes snippet",
      Boolean(compactState?.hasCompact && compactState?.calHasAgenda && compactState?.noteHasSnippet && compactState?.wH <= 210),
      JSON.stringify(compactState),
    );

    // Open Weather ⋯ in Compact mode and verify 1-row Size preset is checked
    const weatherMenuOk = await cdp.eval(`(async () => {
      const btn = document.querySelector('[data-dash="weather"] button[aria-label*="menu" i]');
      if (!btn) return { ok: false, reason: "no menu trigger" };
      btn.click();
      await new Promise((r) => setTimeout(r, 200));
      const items = [...document.querySelectorAll('[role="menuitemradio"], [role="menuitemcheckbox"], [role="menuitem"]')];
      const checked = items.filter((el) => el.getAttribute('aria-checked') === 'true').map((el) => el.textContent?.trim());
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return { ok: checked.some((t) => /1 row/i.test(t || '')), checked };
    })()`);
    record("Compact Weather ⋯ checks 1-row Size preset", Boolean(weatherMenuOk?.ok), JSON.stringify(weatherMenuOk?.checked ?? weatherMenuOk?.reason));

    // Toggle Feed 'Compact headlines' via ⋯ and confirm headline height changes
    const feedToggle = await cdp.eval(`(async () => {
      const measure = () => {
        const a = document.querySelector('[data-dash="news"] a');
        return a ? Math.round(a.getBoundingClientRect().height) : 0;
      };
      const before = measure();
      const btn = document.querySelector('[data-dash="news"] button[aria-label*="menu" i]');
      if (!btn) return { ok: false, reason: "no feed menu" };
      btn.click();
      await new Promise((r) => setTimeout(r, 200));
      const item = [...document.querySelectorAll('[role="menuitemcheckbox"], [role="menuitem"]')].find((el) => /Compact headlines/i.test(el.textContent || ''));
      if (!item) return { ok: false, reason: "no Compact headlines item" };
      item.click();
      await new Promise((r) => setTimeout(r, 250));
      const after = measure();
      return { ok: before > 0 && after > 0 && before !== after, before, after };
    })()`);
    record(
      "Compact headlines toggle changes row height under global Compact",
      Boolean(feedToggle?.ok),
      feedToggle?.reason ? feedToggle.reason : `before=${feedToggle?.before}px after=${feedToggle?.after}px`,
    );

    // Check 5: Float cascade + narrow 220x220 Calendar plaque + Shadow toggle
    await cdp.eval(`(() => {
      const raw = JSON.parse(localStorage.getItem("atrium.v1") || "{}");
      raw.state.dashPrefs.look.compact = false;
      raw.state.windows = [];
      raw.state.winBox = {};
      localStorage.setItem("atrium.v1", JSON.stringify(raw));
    })()`);
    await cdp.send("Page.reload", { ignoreCache: true });
    await sleep(1300);

    const floatCheck = await cdp.eval(`(async () => {
      const deskBtn = [...document.querySelectorAll('button')].find((b) => /Floating widgets/i.test(b.getAttribute('aria-label') || ''));
      if (!deskBtn) return { ok: false, reason: "no Desk button" };
      const openKind = async (label) => {
        deskBtn.click();
        await new Promise((r) => setTimeout(r, 150));
        const item = [...document.querySelectorAll('[role="menuitem"]')].find((el) => el.textContent?.includes(label) && el.textContent?.includes('Open'));
        if (item) item.click();
        await new Promise((r) => setTimeout(r, 200));
      };
      await openKind("Weather");
      await openKind("Calendar");
      const floats = [...document.querySelectorAll('[aria-label="Floating windows"] article')];
      if (floats.length < 2) return { ok: false, reason: "floats=" + floats.length };
      const r0 = floats[0].getBoundingClientRect();
      const r1 = floats[1].getBoundingClientRect();
      const dist = Math.round(Math.hypot(r1.left - r0.left, r1.top - r0.top));
      const calFloat = floats.find((f) => f.textContent?.toUpperCase().includes('CALENDAR'));
      const calMenuBtn = calFloat?.querySelector('button[aria-label*="menu" i]');
      let hasShadow = false;
      let pillHidden = false;
      let noVScroll = false;
      if (calMenuBtn) {
        calMenuBtn.click();
        await new Promise((r) => setTimeout(r, 180));
        const menuItems = [...document.querySelectorAll('[role="menuitemcheckbox"], [role="menuitemradio"], [role="menuitem"]')];
        hasShadow = menuItems.some((el) => (el.textContent || '').trim() === 'Shadow');
        const plaqueItem = menuItems.find((el) => /Today plaque/i.test(el.textContent || ''));
        if (plaqueItem) plaqueItem.click();
        await new Promise((r) => setTimeout(r, 250));
        const group = calFloat.querySelector('[aria-label="Calendar view"]');
        pillHidden = !group || getComputedStyle(group.parentElement).display === 'none';
        const body = calFloat.querySelector(':scope > div.scroll-auto');
        noVScroll = !body || body.scrollHeight <= body.clientHeight + 2;
      }
      return { ok: dist >= 20 && hasShadow && pillHidden && noVScroll, dist, hasShadow, pillHidden, noVScroll };
    })()`);
    record(
      "Floats cascade + Shadow toggle + 220×220 plaque fits",
      Boolean(floatCheck?.ok),
      JSON.stringify(floatCheck),
    );

    // Check 6: Zero runtime errors / console errors
    record("Zero uncaught exceptions & console errors", pageExceptions.length === 0 && consoleErrors.length === 0, `exceptions=${pageExceptions.length} consoleErrors=${consoleErrors.length}`);
    if (pageExceptions.length) console.log("  Exceptions:", pageExceptions);
    if (consoleErrors.length) console.log("  Console errors:", consoleErrors);
  } finally {
    cdp?.close();
    browserProc?.kill("SIGTERM");
    previewProc.kill("SIGTERM");
    await sleep(300);
    try {
      rmSync(userDataDir, { recursive: true, force: true });
    } catch {
      /* ignore Windows lock tail */
    }
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\nE2E summary: ${results.length - failed.length}/${results.length} passed.`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error("E2E FATAL:", err);
  process.exit(1);
});
