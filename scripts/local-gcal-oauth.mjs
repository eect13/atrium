/**
 * Local-only 127.0.0.1 Google Calendar OAuth 2.0 PKCE + Calendar v3 proxy for Vite dev & preview (`preview-web.bat`).
 * Mirrors Rust `src-tauri/src/gcal.rs`: refresh & access tokens stay strictly in this local Node process
 * (persisted at ~/.atrium/local-gcal-session.json, mode 0600) and never enter browser JS or localStorage.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v3/userinfo";
const GOOGLE_CAL_API = "https://www.googleapis.com/calendar/v3";
const GCAL_SCOPES =
  "openid email https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly";

const SESSION_DIR = path.join(os.homedir(), ".atrium");
const SESSION_FILE = path.join(SESSION_DIR, "local-gcal-session.json");
const OAUTH_JSON_CACHE = path.join(SESSION_DIR, "google-oauth.json");

function parseOAuthJsonText(raw) {
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    const root =
      (parsed.installed && typeof parsed.installed === "object" ? parsed.installed : null) ||
      (parsed.web && typeof parsed.web === "object" ? parsed.web : null) ||
      parsed;
    const clientId = typeof root.client_id === "string" ? root.client_id.trim() : "";
    const clientSecret = typeof root.client_secret === "string" ? root.client_secret.trim() : "";
    if (!clientId || !/\.apps\.googleusercontent\.com$/i.test(clientId)) return null;
    return { clientId, clientSecret };
  } catch {
    return null;
  }
}

function scanDirForOAuthJson(dir) {
  try {
    if (!fs.existsSync(dir)) return [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    const hits = [];
    for (const ent of entries) {
      if (!ent.isFile()) continue;
      if (!/^(?:google-oauth|client_secret.*)\.json$/i.test(ent.name)) continue;
      const full = path.join(dir, ent.name);
      try {
        const stat = fs.statSync(full);
        if (stat.size > 65_536) continue;
        const creds = parseOAuthJsonText(fs.readFileSync(full, "utf8"));
        if (creds) hits.push({ full, fileName: ent.name, mtimeMs: stat.mtimeMs, ...creds });
      } catch {
        /* ignore unreadable */
      }
    }
    return hits;
  } catch {
    return [];
  }
}

function findLocalOAuthJson({ includeDownloads = false } = {}) {
  const dirs = [process.cwd(), SESSION_DIR];
  if (includeDownloads) dirs.push(path.join(os.homedir(), "Downloads"));
  const hits = dirs.flatMap((d) => scanDirForOAuthJson(d));
  hits.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return hits[0] || null;
}

/** @type {{ token: string; expiresAt: number } | null} */
let accessCache = null;

/** @type {Map<string, { server: http.Server; promise: Promise<{ state: "connected"; email: string; canEdit: boolean }>; cancel: () => void }>} */
const activeFlows = new Map();

function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pkceChallenge(verifier) {
  return b64url(crypto.createHash("sha256").update(verifier).digest());
}

function defaultClientId() {
  return (process.env.VITE_GOOGLE_CLIENT_ID || process.env.ATRIUM_GOOGLE_CLIENT_ID || "").trim();
}

function defaultClientSecret() {
  return (process.env.VITE_GOOGLE_CLIENT_SECRET || process.env.ATRIUM_GOOGLE_CLIENT_SECRET || "").trim();
}

function hasWriteScope(scopes) {
  return String(scopes || "")
    .split(/\s+/)
    .some((s) => s === "https://www.googleapis.com/auth/calendar.events" || s === "https://www.googleapis.com/auth/calendar");
}

function readSession() {
  try {
    if (!fs.existsSync(SESSION_FILE)) return null;
    const raw = JSON.parse(fs.readFileSync(SESSION_FILE, "utf8"));
    if (!raw || typeof raw.refresh_token !== "string" || !raw.refresh_token) return null;
    return raw;
  } catch {
    return null;
  }
}

function writeSession(data) {
  fs.mkdirSync(SESSION_DIR, { recursive: true });
  fs.writeFileSync(SESSION_FILE, JSON.stringify(data, null, 2), { encoding: "utf8", mode: 0o600 });
}

function clearSession() {
  accessCache = null;
  try {
    if (fs.existsSync(SESSION_FILE)) fs.unlinkSync(SESSION_FILE);
  } catch {
    /* ignore */
  }
}

function callbackHtml(title, body) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${title}</title>
<style>body{font-family:system-ui,-apple-system,sans-serif;background:#0c0c0d;color:#f3f1ec;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px;text-align:center}.card{max-width:420px;padding:28px;border-radius:14px;border:1px solid #2b2a27;background:#161513}h1{font-size:18px;margin:0 0 8px}p{font-size:14px;color:#b8b3a8;margin:0;line-height:1.5}</style></head>
<body><div class="card"><h1>${title}</h1><p>${body}</p></div></body></html>`;
}

async function readJsonBody(req) {
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    total += chunk.length;
    if (total > 262_144) throw new Error("Request body too large");
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString("utf8").trim();
  return text ? JSON.parse(text) : {};
}

function sendJson(res, status, data) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("cache-control", "no-store");
  res.end(JSON.stringify(data));
}

async function exchangeToken(params) {
  const upstream = await fetch(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params).toString(),
    signal: AbortSignal.timeout(20_000),
  });
  const body = await upstream.json().catch(() => ({}));
  return { status: upstream.status, body };
}

async function fetchUserEmail(accessToken) {
  try {
    const res = await fetch(GOOGLE_USERINFO_URL, {
      headers: { authorization: `Bearer ${accessToken}` },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return "";
    const data = await res.json().catch(() => ({}));
    return typeof data.email === "string" ? data.email : "";
  } catch {
    return "";
  }
}

async function ensureAccessToken(session) {
  if (accessCache && accessCache.expiresAt > Date.now() + 90_000) {
    return accessCache.token;
  }
  const form = {
    client_id: session.client_id,
    refresh_token: session.refresh_token,
    grant_type: "refresh_token",
  };
  if (session.client_secret) form.client_secret = session.client_secret;
  const { status, body } = await exchangeToken(form);
  if (status < 200 || status >= 300 || !body.access_token) {
    const err = body?.error === "invalid_grant" ? "expired" : body?.error_description || body?.error || "token_refresh_failed";
    const e = new Error(err);
    e.code = body?.error === "invalid_grant" ? "expired" : "refresh_error";
    throw e;
  }
  const expiresIn = Math.min(7200, Math.max(60, Number(body.expires_in) || 3500));
  accessCache = { token: body.access_token, expiresAt: Date.now() + expiresIn * 1000 };
  if (typeof body.scope === "string" && body.scope && body.scope !== session.scopes) {
    writeSession({ ...session, scopes: body.scope });
  }
  return body.access_token;
}

function cancelAllFlows() {
  for (const flow of activeFlows.values()) {
    flow.cancel();
  }
  activeFlows.clear();
}

async function startOAuthFlow(opts) {
  cancelAllFlows();
  const detected = !opts.clientId && !defaultClientId() ? findLocalOAuthJson({ includeDownloads: false }) : null;
  const clientId = String(opts.clientId || defaultClientId() || detected?.clientId || "").trim();
  const clientSecret = String(opts.clientSecret || defaultClientSecret() || detected?.clientSecret || "").trim();
  if (!clientId) throw new Error("missing_client_id");

  const verifier = b64url(crypto.randomBytes(32));
  const state = b64url(crypto.randomBytes(24));
  const challenge = pkceChallenge(verifier);
  const id = b64url(crypto.randomBytes(12));

  let resolveFlow;
  let rejectFlow;
  const promise = new Promise((res, rej) => {
    resolveFlow = res;
    rejectFlow = rej;
  });

  let done = false;
  let timer = null;

  const server = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
    if (reqUrl.pathname !== "/callback") {
      res.statusCode = 404;
      res.end();
      return;
    }
    const err = reqUrl.searchParams.get("error");
    const gotState = reqUrl.searchParams.get("state") || "";
    const code = reqUrl.searchParams.get("code") || "";

    const finishErr = (codeStr, title, msg) => {
      res.statusCode = 200;
      res.setHeader("content-type", "text/html; charset=utf-8");
      res.end(callbackHtml(title, msg));
      if (!done) {
        done = true;
        cleanup();
        rejectFlow(new Error(codeStr));
      }
    };

    if (err) {
      const msg =
        err === "access_denied"
          ? "Sign-in was cancelled in Google. You can close this tab."
          : "Google sign-in could not complete. You can close this tab and try again in Atrium.";
      return finishErr(`oauth_${err}`, "Atrium — Sign-in not completed", msg);
    }
    if (gotState !== state) {
      return finishErr("state_mismatch", "Atrium — Invalid sign-in state", "State mismatch. Close this tab and retry in Atrium.");
    }
    if (!code) {
      return finishErr("missing_code", "Atrium — Missing code", "No authorization code returned. Close this tab and retry.");
    }

    res.statusCode = 200;
    res.setHeader("content-type", "text/html; charset=utf-8");
    res.end(callbackHtml("Connected to Atrium", "Google Calendar is now linked. You can close this tab and return to Atrium."));

    if (done) return;
    done = true;
    const addr = server.address();
    const port = typeof addr === "object" && addr ? addr.port : 0;
    const redirectUri = `http://127.0.0.1:${port}/callback`;
    cleanup();

    (async () => {
      try {
        const form = {
          code,
          client_id: clientId,
          redirect_uri: redirectUri,
          grant_type: "authorization_code",
          code_verifier: verifier,
        };
        if (clientSecret) form.client_secret = clientSecret;
        const { status, body } = await exchangeToken(form);
        if (status < 200 || status >= 300 || !body.access_token) {
          throw new Error(body?.error_description || body?.error || `Token exchange failed (HTTP ${status})`);
        }
        const existing = readSession();
        const refreshToken = body.refresh_token || existing?.refresh_token || "";
        if (!refreshToken) {
          throw new Error("Google did not return a refresh token. Try signing in again and grant consent.");
        }
        const email = (await fetchUserEmail(body.access_token)) || existing?.email || "";
        const scopes = typeof body.scope === "string" && body.scope ? body.scope : GCAL_SCOPES;
        const expiresIn = Math.min(7200, Math.max(60, Number(body.expires_in) || 3500));
        accessCache = { token: body.access_token, expiresAt: Date.now() + expiresIn * 1000 };
        writeSession({
          refresh_token: refreshToken,
          email,
          scopes,
          client_id: clientId,
          ...(clientSecret ? { client_secret: clientSecret } : {}),
        });
        resolveFlow({ state: "connected", email, canEdit: hasWriteScope(scopes) });
      } catch (e) {
        rejectFlow(e instanceof Error ? e : new Error(String(e)));
      }
    })();
  });

  function cleanup() {
    if (timer) clearTimeout(timer);
    activeFlows.delete(id);
    try {
      server.close();
    } catch {
      /* ignore */
    }
  }

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(undefined));
  });

  const addr = server.address();
  const port = typeof addr === "object" && addr ? addr.port : 0;
  const redirectUri = `http://127.0.0.1:${port}/callback`;

  const authParams = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: GCAL_SCOPES,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state,
    access_type: "offline",
    prompt: "consent",
  });
  if (opts.loginHint) authParams.set("login_hint", String(opts.loginHint));

  timer = setTimeout(() => {
    if (!done) {
      done = true;
      cleanup();
      rejectFlow(new Error("timeout"));
    }
  }, 180_000);

  activeFlows.set(id, {
    server,
    promise,
    cancel: () => {
      if (!done) {
        done = true;
        cleanup();
        rejectFlow(new Error("cancelled"));
      }
    },
  });

  return { id, authUrl: `${GOOGLE_AUTH_URL}?${authParams.toString()}` };
}

/**
 * Vite dev/preview middleware for `/__atrium_gcal/*`.
 * Only accepts loopback requests.
 */
export async function handleLocalGcal(req, res, next) {
  const urlStr = req.url || "";
  if (!urlStr.startsWith("/__atrium_gcal/")) return next();
  const parsed = new URL(urlStr, "http://127.0.0.1");
  const route = parsed.pathname.slice("/__atrium_gcal/".length);

  try {
    if (route === "status" && req.method === "GET") {
      const session = readSession();
      const autoFile = findLocalOAuthJson({ includeDownloads: false });
      const builtIn = Boolean(defaultClientId() || autoFile);
      if (!session) {
        return sendJson(res, 200, { state: "disconnected", configured: builtIn, hasBuiltInClient: builtIn });
      }
      try {
        await ensureAccessToken(session);
        return sendJson(res, 200, {
          state: "connected",
          email: session.email || null,
          canEdit: hasWriteScope(session.scopes),
          configured: true,
          hasBuiltInClient: builtIn,
        });
      } catch (e) {
        if (e && e.code === "expired") {
          return sendJson(res, 200, { state: "expired", email: session.email || null });
        }
        return sendJson(res, 200, {
          state: "unreachable",
          message: e instanceof Error ? e.message : String(e),
          email: session.email || null,
        });
      }
    }

    if (route === "autodetect" && req.method === "POST") {
      const hit = findLocalOAuthJson({ includeDownloads: true });
      if (!hit) return sendJson(res, 200, { found: false });
      try {
        fs.mkdirSync(SESSION_DIR, { recursive: true });
        if (path.resolve(hit.full) !== path.resolve(OAUTH_JSON_CACHE)) {
          fs.writeFileSync(
            OAUTH_JSON_CACHE,
            JSON.stringify({ installed: { client_id: hit.clientId, client_secret: hit.clientSecret } }, null, 2),
            { encoding: "utf8", mode: 0o600 },
          );
        }
      } catch {
        /* non-fatal */
      }
      return sendJson(res, 200, { found: true, fileName: hit.fileName, clientId: hit.clientId });
    }

    if (route === "start" && req.method === "POST") {
      const body = await readJsonBody(req);
      const started = await startOAuthFlow(body);
      return sendJson(res, 200, started);
    }

    if (route === "wait" && req.method === "GET") {
      const id = parsed.searchParams.get("id") || "";
      const flow = activeFlows.get(id);
      if (!flow) return sendJson(res, 404, { error: "cancelled" });
      try {
        const result = await flow.promise;
        return sendJson(res, 200, result);
      } catch (e) {
        return sendJson(res, 400, { error: e instanceof Error ? e.message : String(e) });
      }
    }

    if (route === "cancel" && req.method === "POST") {
      cancelAllFlows();
      return sendJson(res, 200, { ok: true });
    }

    if (route === "disconnect" && req.method === "POST") {
      const session = readSession();
      clearSession();
      if (session?.refresh_token) {
        await fetch(GOOGLE_REVOKE_URL, {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ token: session.refresh_token }).toString(),
          signal: AbortSignal.timeout(8_000),
        }).catch(() => undefined);
      }
      return sendJson(res, 200, { ok: true });
    }

    if (route === "clear" && req.method === "POST") {
      clearSession();
      return sendJson(res, 200, { ok: true });
    }

    if (route === "request" && req.method === "POST") {
      const session = readSession();
      if (!session) {
        return sendJson(res, 200, { status: 401, body: { error: "disconnected" }, retryAfter: null });
      }
      const { method = "GET", path: apiPath = "", body, ifMatch } = await readJsonBody(req);
      if (typeof apiPath !== "string" || !apiPath.startsWith("/")) {
        return sendJson(res, 400, { error: "Invalid Calendar API path" });
      }
      let token;
      try {
        token = await ensureAccessToken(session);
      } catch (e) {
        if (e && e.code === "expired") {
          return sendJson(res, 200, { status: 401, body: { error: "expired" }, retryAfter: null });
        }
        return sendJson(res, 502, { error: e instanceof Error ? e.message : String(e) });
      }
      const headers = { authorization: `Bearer ${token}` };
      if (body !== undefined && body !== null) headers["content-type"] = "application/json";
      if (ifMatch) headers["if-match"] = String(ifMatch);
      const upstream = await fetch(`${GOOGLE_CAL_API}${apiPath}`, {
        method,
        headers,
        body: body !== undefined && body !== null ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(20_000),
      });
      const text = await upstream.text();
      let parsedBody = null;
      if (text) {
        try {
          parsedBody = JSON.parse(text);
        } catch {
          parsedBody = text;
        }
      }
      const ra = upstream.headers.get("retry-after");
      return sendJson(res, 200, {
        status: upstream.status,
        body: parsedBody,
        retryAfter: ra && Number.isFinite(Number(ra)) ? Number(ra) : null,
      });
    }

    return sendJson(res, 404, { error: "Not found" });
  } catch (e) {
    return sendJson(res, 400, { error: e instanceof Error ? e.message : String(e) });
  }
}
