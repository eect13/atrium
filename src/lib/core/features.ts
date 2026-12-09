/**
 * Build-time feature flags read through `import.meta.env` (or `process.env` in Node tests).
 *
 * `googleCalendar`: Pure native local-only Google Calendar OAuth PKCE + direct Calendar v3 sync.
 * Enabled by default in Atrium 1.3+ (set `VITE_GOOGLE_CALENDAR=false` to build ICS-only).
 */
const env: Record<string, string | undefined> =
  (import.meta as { env?: Record<string, string | undefined> }).env ??
  (typeof process !== "undefined" ? process.env : {});

export const features = {
  googleCalendar: env.VITE_GOOGLE_CALENDAR !== "false",
} as const;
