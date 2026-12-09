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
