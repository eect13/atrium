/**
 * Parse a Google Cloud Console downloaded OAuth JSON file (`client_secret_*.json`).
 * Accepts standard `{ installed: { client_id, client_secret } }` (Desktop app) or flat JSON.
 */
export function parseGoogleOAuthJson(raw: string): { clientId: string; clientSecret: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("That file isn't valid JSON.");
  }
  if (!parsed || typeof parsed !== "object") {
    throw new Error("That file doesn't look like a Google OAuth client file.");
  }
  const obj = parsed as Record<string, unknown>;
  const root =
    (obj.installed && typeof obj.installed === "object" ? obj.installed : null) ??
    (obj.web && typeof obj.web === "object" ? obj.web : null) ??
    obj;
  const rec = root as Record<string, unknown>;
  const clientId = typeof rec.client_id === "string" ? rec.client_id.trim() : "";
  const clientSecret = typeof rec.client_secret === "string" ? rec.client_secret.trim() : "";
  if (!clientId || !/\.apps\.googleusercontent\.com$/i.test(clientId)) {
    throw new Error("No Google OAuth Client ID (*.apps.googleusercontent.com) found in that file.");
  }
  return { clientId, clientSecret };
}

export type AutoDetectOAuthResult = {
  found: boolean;
  fileName?: string;
  clientId?: string;
};

/**
 * Scan Atrium's folder, ~/.atrium/, and Downloads for a Google Cloud Desktop OAuth JSON
 * (`google-oauth.json` or `client_secret_*.json`) and import it securely into the local backend.
 */
export async function autoDetectGoogleOAuthJson(): Promise<AutoDetectOAuthResult> {
  const tauri = typeof window !== "undefined" && ("__TAURI_INTERNALS__" in window || "__TAURI__" in window);
  if (tauri) {
    const { invoke } = await import("@tauri-apps/api/core");
    return invoke<AutoDetectOAuthResult>("cal_oauth_autodetect");
  }
  if (
    typeof window !== "undefined" &&
    (window.location.protocol === "http:" || window.location.protocol === "https:") &&
    (window.location.hostname === "127.0.0.1" || window.location.hostname === "localhost")
  ) {
    const res = await fetch("/__atrium_gcal/autodetect", { method: "POST" });
    if (!res.ok) return { found: false };
    return (await res.json().catch(() => ({ found: false }))) as AutoDetectOAuthResult;
  }
  return { found: false };
}
