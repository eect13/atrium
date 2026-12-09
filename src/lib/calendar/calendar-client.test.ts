import assert from "node:assert/strict";
import { test } from "node:test";
import { CalendarApiError, GoogleSource } from "./google-source.ts";
import { maskIcsUrl } from "./ics-source.ts";
import { bannerFor } from "./sync.ts";
import { scrubCalendarAccounts } from "../state/profile-desk.ts";

test("Option A GoogleSource: sends direct Google Calendar v3 paths via native transport", async () => {
  const seen: { method: string; path: string; body?: unknown }[] = [];
  const src = new GoogleSource(async (method, path, body) => {
    seen.push({ method, path, body });
    return {
      status: 200,
      body: {
        items: [
          { id: "e1", etag: '"3"', summary: "A", start: { dateTime: "2026-10-13T01:00:00Z" }, end: { dateTime: "2026-10-13T02:00:00Z" } },
          { id: "gone", status: "cancelled" },
        ],
        nextSyncToken: "t2",
      },
    };
  });
  const r = await src.listEvents("c@x", { syncToken: "t1" });
  assert.equal(seen[0]!.method, "GET");
  assert.match(seen[0]!.path, /^\/calendars\/c%40x\/events\?.*syncToken=t1/);
  assert.equal(r.events[0]!.id, "g-c@x-e1");
  assert.equal(r.events[0]!.etag, '"3"');
  assert.deepEqual(r.deleted, ["g-c@x-gone"]);
  assert.equal(r.nextSyncToken, "t2");
});

test("GoogleSource: 401 disconnected and 410 resync are surfaced cleanly", async () => {
  const expired = new GoogleSource(async () => ({ status: 401, body: { error: "disconnected", message: "Google sign-in expired." } }));
  await assert.rejects(
    expired.listCalendars(),
    (e: unknown) => e instanceof CalendarApiError && e.status === 401 && e.code === "disconnected",
  );
  const gone = new GoogleSource(async () => ({ status: 410, body: { error: { message: "Sync token is no longer valid" } } }));
  const res = await gone.listEvents("c", { syncToken: "old" });
  assert.equal(res.resync, true);
});

test("bannerFor: a 401 disconnected while syncing shows the disconnected banner, not 'expired'", () => {
  assert.equal(bannerFor({ code: "disconnected", status: 401 }, true), "disconnected");
  assert.equal(bannerFor({ code: "expired", status: 401 }, true), "expired");
});

test("maskIcsUrl: Google secret address masked like Card 168; queries masked; junk fully masked", () => {
  const g = "https://calendar.google.com/calendar/ical/alex%40example.com/private-0123456789abcdef0123456789abcdef/basic.ics";
  assert.equal(maskIcsUrl(g), "calendar.google.com/calendar/ical/••••••••/basic.ics");
  assert.ok(!maskIcsUrl(g).includes("private") && !maskIcsUrl(g).includes("alex"));
  assert.equal(maskIcsUrl("webcal://p01-caldav.icloud.com/published/2/MTIzNDU2Nzg5MDEyMzQ1Njc4OTA"), "p01-caldav.icloud.com/published/••••••••");
  assert.equal(maskIcsUrl("https://example.com/cal.ics?token=abc123"), "example.com/cal.ics?••••••••");
  assert.equal(maskIcsUrl("not a url"), "••••••••");
});

test("profile backup never carries a secret iCal address, session, or OAuth client secret", () => {
  const raw = JSON.stringify({
    state: {
      session: "sid-1",
      googleClientSecret: "GOCSPX-secret-value",
      email: "a@x",
      icsSources: [{ id: "ics-1", kind: "ical", name: "calendar.google.com", url: "https://calendar.google.com/calendar/ical/x/private-y/basic.ics" }],
    },
    version: 3,
  });
  const out = scrubCalendarAccounts(raw);
  assert.ok(!out.includes("private-y") && !out.includes("sid-1") && !out.includes("GOCSPX-secret-value"));
  assert.match(out, /"name":"calendar.google.com"/);
  assert.equal(scrubCalendarAccounts("{bad"), "{}");
});

test("Option A device-secret exposes no way to read the refresh token back to JS", async () => {
  const mod = await import("./device-secret.ts");
  assert.deepEqual(Object.keys(mod).sort(), [
    "cancelNativeOAuth",
    "clearRefresh",
    "disconnectNativeGcal",
    "nativeGcalRequest",
    "nativeGcalStatus",
    "startNativeOAuth",
  ]);
});

test("parseGoogleOAuthJson extracts Desktop OAuth client_id + client_secret and rejects non-Google files", async () => {
  const { parseGoogleOAuthJson } = await import("./google-oauth-json.ts");
  const parsed = parseGoogleOAuthJson(
    JSON.stringify({
      installed: {
        client_id: "12345-abc.apps.googleusercontent.com",
        client_secret: "GOCSPX-demo",
      },
    }),
  );
  assert.deepEqual(parsed, {
    clientId: "12345-abc.apps.googleusercontent.com",
    clientSecret: "GOCSPX-demo",
  });
  assert.throws(() => parseGoogleOAuthJson("{bad"), /valid JSON/);
  assert.throws(() => parseGoogleOAuthJson(JSON.stringify({ installed: { client_id: "not-google" } })), /Client ID/);
});
