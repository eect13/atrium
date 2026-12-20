/**
 * Native Google Calendar bridge to Rust (`src-tauri/src/gcal.rs`) AND local 127.0.0.1 preview server.
 * Refresh tokens and access tokens never enter the WebView: Rust / local 127.0.0.1 runs loopback OAuth PKCE,
 * seals the refresh token with DPAPI (Windows) / AndroidKeyStore (Android) / local 0600 file, refreshes access
 * tokens directly with Google, and proxies Google Calendar v3 requests.
 */
import { isTauri } from "../core/http.ts";
import type { ConnStatus } from "./google-source.ts";

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke: inv } = await import("@tauri-apps/api/core");
  return inv<T>(cmd, args);
}

function hasLocalGcalBridge(): boolean {
  if (typeof window === "undefined") return false;
  const { protocol, hostname } = window.location;
  return (protocol === "http:" || protocol === "https:") && (hostname === "127.0.0.1" || hostname === "localhost");
}

async function localGcalFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/__atrium_gcal/${path}`, {
    ...init,
    headers: { "content-type": "application/json", ...(init?.headers ?? {}) },
  });
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

export type NativeGcalReply = {
  status: number;
  body: unknown;
  retryAfter?: number | null;
};

export type NativeOAuthStatus = ConnStatus & {
  configured?: boolean;
  hasBuiltInClient?: boolean;
};

export async function startNativeOAuth(opts: {
  clientId?: string;
  clientSecret?: string;
  loginHint?: string;
}): Promise<{ state: "connected"; email: string; canEdit: boolean }> {
  if (isTauri()) {
    return invoke("cal_oauth_start", {
      clientId: opts.clientId || null,
      clientSecret: opts.clientSecret || null,
      loginHint: opts.loginHint || null,
    });
  }
  if (!hasLocalGcalBridge()) {
    throw new Error("Google Calendar sign-in requires the desktop/Android app or local preview (preview-web.bat).");
  }
  const started = await localGcalFetch<{ id: string; authUrl: string }>("start", {
    method: "POST",
    body: JSON.stringify({
      clientId: opts.clientId || null,
      clientSecret: opts.clientSecret || null,
      loginHint: opts.loginHint || null,
    }),
  });
  window.open(started.authUrl, "_blank", "noopener,noreferrer");
  return localGcalFetch<{ state: "connected"; email: string; canEdit: boolean }>(
    `wait?id=${encodeURIComponent(started.id)}`,
    { method: "GET" },
  );
}

export async function cancelNativeOAuth(): Promise<void> {
  if (isTauri()) {
    await invoke("cal_oauth_cancel").catch(() => undefined);
    return;
  }
  if (hasLocalGcalBridge()) {
    await localGcalFetch("cancel", { method: "POST" }).catch(() => undefined);
  }
}

export async function nativeGcalStatus(): Promise<NativeOAuthStatus> {
  if (isTauri()) return invoke<NativeOAuthStatus>("cal_gcal_status");
  if (!hasLocalGcalBridge()) return { state: "disconnected", configured: false, hasBuiltInClient: false };
  try {
    return await localGcalFetch<NativeOAuthStatus>("status", { method: "GET" });
  } catch {
    return { state: "disconnected", configured: false, hasBuiltInClient: false };
  }
}

export async function nativeGcalRequest(
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
  ifMatch?: string,
): Promise<NativeGcalReply> {
  if (isTauri()) {
    return invoke<NativeGcalReply>("cal_gcal_request", {
      method,
      path,
      body: body ?? null,
      ifMatch: ifMatch ?? null,
    });
  }
  if (!hasLocalGcalBridge()) throw new Error("offline");
  return localGcalFetch<NativeGcalReply>("request", {
    method: "POST",
    body: JSON.stringify({
      method,
      path,
      body: body ?? null,
      ifMatch: ifMatch ?? null,
    }),
  });
}

export async function disconnectNativeGcal(): Promise<void> {
  if (isTauri()) {
    await invoke("cal_gcal_disconnect").catch(() => undefined);
    return;
  }
  if (hasLocalGcalBridge()) {
    await localGcalFetch("disconnect", { method: "POST" }).catch(() => undefined);
  }
}

export async function clearRefresh(): Promise<void> {
  if (isTauri()) {
    await invoke("cal_session_clear").catch(() => undefined);
    return;
  }
  if (hasLocalGcalBridge()) {
    await localGcalFetch("clear", { method: "POST" }).catch(() => undefined);
  }
}
