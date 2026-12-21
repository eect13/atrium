/** Bound a promise that may never settle (Tauri invoke has no abort). */
export function withTimeout<T>(work: Promise<T>, ms: number, label = "Timed out"): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label)), ms);
    work.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      },
    );
  });
}


export function isTauri() {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

const BODY_CAP = 1_500_000;

/** Longest Retry-After we honour (Scout 148/153: cap 15 min). */
export const RETRY_AFTER_CAP_S = 15 * 60;

/**
 * RFC 9110 §10.2.3 Retry-After → whole seconds, capped at 15 min.
 * Accepts delay-seconds ("120") or an HTTP-date ("Wed, 21 Oct 2026 07:28:00 GMT"); null when absent/invalid.
 */
export function retryAfterSeconds(raw: string | null | undefined, now = Date.now()): number | null {
  const v = (raw ?? "").trim();
  if (!v) return null;
  if (/^\d+$/.test(v)) return Math.min(Number(v), RETRY_AFTER_CAP_S);
  const t = Date.parse(v);
  if (!Number.isFinite(t)) return null;
  return Math.min(Math.max(0, Math.ceil((t - now) / 1000)), RETRY_AFTER_CAP_S);
}

function blockedHost(host: string) {
  const h = host.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  if (
    !h ||
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".local") ||
    h.endsWith(".internal") ||
    h === "metadata.google.internal"
  ) {
    return true;
  }
  // Reject non-dotted integer / hex IPv4 forms (e.g. 2130706433, 0x7f000001)
  if (/^(0x[0-9a-f]+|\d+)$/i.test(h)) return true;
  // IPv6 loopback, unspecified, ULA, link-local, or IPv4-mapped IPv6 (::ffff:127.0.0.1 / ::ffff:7f00:1)
  if (h === "::1" || h === "::" || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd")) return true;
  if (h.startsWith("::ffff:")) {
    const mapped = h.slice("::ffff:".length);
    if (mapped.includes(".")) return blockedHost(mapped);
    const hexParts = mapped.split(":");
    if (hexParts.length === 2) {
      const hi = parseInt(hexParts[0] || "", 16);
      const lo = parseInt(hexParts[1] || "", 16);
      if (Number.isFinite(hi) && Number.isFinite(lo)) {
        return blockedHost(`${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`);
      }
    }
    return true;
  }
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
  if (!m) return false;
  const a = Number(m[1]);
  const b = Number(m[2]);
  if ([a, b, Number(m[3]), Number(m[4])].some((n) => n > 255)) return true;
  if (a === 10 || a === 127 || a === 0) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  return false;
}

/** Public http(s) only. Rewrites webcal. Rejects loopback, private, and link-local hosts. */
export function publicHttpUrl(raw: string): string | null {
  const s = raw.trim().replace(/^webcal:/i, "https:");
  try {
    const u = new URL(s);
    if (u.protocol !== "http:" && u.protocol !== "https:") return null;
    if (u.username || u.password) return null;
    if (blockedHost(u.hostname)) return null;
    return u.toString();
  } catch {
    return null;
  }
}

function findHeader(headers: Record<string, string> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === target) return v;
  }
  return undefined;
}

/** Public APIs that natively send browser CORS headers; other hosts proxy directly on localhost preview to avoid CORS noise. */
const LOCAL_DIRECT_CORS_HOSTS = new Set([
  "api.open-meteo.com",
  "air-quality-api.open-meteo.com",
  "geocoding-api.open-meteo.com",
  "api.frankfurter.dev",
  "open.er-api.com",
  "api.binance.com",
  "data-api.binance.vision",
  "api.coingecko.com",
  "api.zippopotam.us",
  "get.geojs.io",
  "ipwho.is",
  "nominatim.openstreetmap.org",
]);
const learnedCorsProxyHosts = new Set<string>();

function isLocalWebPreview(): boolean {
  return (
    typeof window !== "undefined" &&
    (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost")
  );
}

function hasPreflightHeader(headers?: Record<string, string>): boolean {
  if (!headers) return false;
  for (const k of Object.keys(headers)) {
    const kl = k.toLowerCase();
    if (kl === "user-agent" || kl === "api-user-agent" || kl === "if-none-match") return true;
  }
  return false;
}

function shouldProxyDirectly(url: string, headers?: Record<string, string>): boolean {
  if (!isLocalWebPreview()) return false;
  try {
    const host = new URL(url).hostname.toLowerCase();
    if (learnedCorsProxyHosts.has(host)) return true;
    if (!LOCAL_DIRECT_CORS_HOSTS.has(host)) return true;
    return hasPreflightHeader(headers);
  } catch {
    return false;
  }
}

async function fetchViaLocalProxy(safe: string, cap: number): Promise<string> {
  const proxyRes = await fetch(`/__atrium_proxy?url=${encodeURIComponent(safe)}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!proxyRes.ok) {
    const ra = retryAfterSeconds(proxyRes.headers.get("retry-after"));
    throw new Error(`HTTP ${proxyRes.status}${ra != null ? `; retry-after=${ra}` : ""}`);
  }
  const text = await proxyRes.text();
  if (text.length > cap) throw new Error("Response too large");
  return text;
}

export async function httpText(
  url: string,
  headers?: Record<string, string>,
  opts?: { maxBytes?: number },
) {
  const safe = publicHttpUrl(url);
  if (!safe) throw new Error("That address is not allowed");
  const cap = Math.min(Math.max(opts?.maxBytes ?? BODY_CAP, 64_000), 10_000_000);
  if (isTauri()) {
    const { invoke } = await import("@tauri-apps/api/core");
    const ua = findHeader(headers, "user-agent");
    const extra: Record<string, string> = {};
    for (const [k, v] of Object.entries(headers ?? {})) {
      const kl = k.toLowerCase();
      if (kl === "accept" || kl === "api-user-agent" || kl === "if-none-match") extra[kl] = v;
    }
    const payload: Record<string, unknown> = { url: safe, maxBytes: cap };
    if (ua) payload.ua = ua;
    if (Object.keys(extra).length) payload.headers = extra;
    const text = await withTimeout(invoke<string>("fetch_text", payload), 22_000, "Timed out");
    if (text.length > cap) throw new Error("Response too large");
    return text;
  }
  if (shouldProxyDirectly(safe, headers)) {
    return await fetchViaLocalProxy(safe, cap);
  }
  try {
    const res = await fetch(safe, {
      headers,
      signal: AbortSignal.timeout(12_000),
      redirect: "follow",
    });
    if (!res.ok) {
      const ra = retryAfterSeconds(res.headers.get("retry-after"));
      throw new Error(`HTTP ${res.status}${ra != null ? `; retry-after=${ra}` : ""}`);
    }
    const text = await res.text();
    if (text.length > cap) throw new Error("Response too large");
    return text;
  } catch (err) {
    // Browser local dev/preview (vite dev / vite preview on localhost) hits CORS on RSS/Yahoo endpoints;
    // route through Vite's local-only /__atrium_proxy middleware so web preview matches desktop fidelity.
    if (!isLocalWebPreview() || (err instanceof Error && err.message.startsWith("HTTP "))) throw err;
    try {
      learnedCorsProxyHosts.add(new URL(safe).hostname.toLowerCase());
    } catch {
      /* ignore */
    }
    return await fetchViaLocalProxy(safe, cap);
  }
}

/** JSON GET. Same Tauri path as httpText so finance/Yahoo work from tauri.localhost. */
export async function httpJson<T = unknown>(url: string, headers?: Record<string, string>): Promise<T> {
  const text = await httpText(url, headers);
  return JSON.parse(text) as T;
}

/** Open a public http(s) URL in the system browser (Tauri) or a new tab (web). */
export async function openExternal(url: string): Promise<boolean> {
  const safe = publicHttpUrl(url);
  if (!safe) return false;
  if (isTauri()) {
    try {
      const { invoke } = await import("@tauri-apps/api/core");
      await withTimeout(invoke("open_url", { url: safe }), 8_000, "Timed out");
      return true;
    } catch {
      return false;
    }
  }
  try {
    const w = window.open(safe, "_blank", "noopener,noreferrer");
    return Boolean(w);
  } catch {
    return false;
  }
}

/** Use on <a href> click: always go through openExternal so desktop WebView opens the OS browser. */
export function onExternalAnchorClick(e: {
  preventDefault: () => void;
  currentTarget: { href: string; getAttribute: (name: string) => string | null };
}) {
  const href = e.currentTarget.getAttribute("href") || e.currentTarget.href;
  if (!href || href.startsWith("#") || href.startsWith("javascript:")) return;
  e.preventDefault();
  void openExternal(href);
}
