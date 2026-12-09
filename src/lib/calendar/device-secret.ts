/**
 * Native Google Calendar bridge to Rust (`src-tauri/src/gcal.rs`).
 * Refresh tokens and access tokens never enter the WebView: Rust runs loopback OAuth PKCE,
 * seals the refresh token with DPAPI (Windows) / AndroidKeyStore (Android), refreshes access
 * tokens directly with Google, and proxies Google Calendar v3 requests.
 */
import { isTauri } from "../core/http.ts";
import type { ConnStatus } from "./google-source.ts";

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke: inv } = await import("@tauri-apps/api/core");
  return inv<T>(cmd, args);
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
  if (!isTauri()) throw new Error("Google Calendar sign-in requires the desktop or Android app.");
  return invoke("cal_oauth_start", {
    clientId: opts.clientId || null,
    clientSecret: opts.clientSecret || null,
    loginHint: opts.loginHint || null,
  });
}

export async function cancelNativeOAuth(): Promise<void> {
  if (!isTauri()) return;
  await invoke("cal_oauth_cancel").catch(() => undefined);
}

export async function nativeGcalStatus(): Promise<NativeOAuthStatus> {
  if (!isTauri()) return { state: "disconnected", configured: false, hasBuiltInClient: false };
  return invoke<NativeOAuthStatus>("cal_gcal_status");
}

export async function nativeGcalRequest(
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
  ifMatch?: string,
): Promise<NativeGcalReply> {
  if (!isTauri()) throw new Error("offline");
  return invoke<NativeGcalReply>("cal_gcal_request", {
    method,
    path,
    body: body ?? null,
    ifMatch: ifMatch ?? null,
  });
}

export async function disconnectNativeGcal(): Promise<void> {
  if (!isTauri()) return;
  await invoke("cal_gcal_disconnect").catch(() => undefined);
}

export async function clearRefresh(): Promise<void> {
  if (!isTauri()) return;
  await invoke("cal_session_clear").catch(() => undefined);
}
