/**
 * GoogleSource: direct Google Calendar API v3 client routed through Rust (`cal_gcal_request`).
 * Tokens never enter the WebView. Accepts a pluggable `GcalTransport` for pure unit testing.
 */
import type { CalendarEvent } from "../core/types.ts";
import type { GCalEvent } from "./google-cal.ts";
import { nativeGcalRequest, type NativeGcalReply } from "./device-secret.ts";
import { fromGoogleList, toGoogleBody } from "./google-map.ts";
import {
  READ_WRITE,
  type AccessRole,
  type CalendarMeta,
  type CalendarSource,
  type EventWrite,
  type ListEventsQuery,
  type ListEventsResult,
} from "./source.ts";

export type ConnStatus =
  | { state: "unconfigured"; missing: string[] }
  | { state: "disconnected"; configured?: boolean; hasBuiltInClient?: boolean }
  | { state: "connected"; email: string | null; canEdit: boolean }
  | { state: "expired"; email: string | null }
  | { state: "unreachable"; message: string; email?: string | null };

export class CalendarApiError extends Error {
  readonly status: number;
  readonly code: string;
  constructor(status: number, code: string, message?: string) {
    super(message || code);
    this.status = status;
    this.code = code;
    this.name = "CalendarApiError";
  }
}

export type GcalTransport = (
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
  ifMatch?: string,
) => Promise<NativeGcalReply>;

function mapGoogleError(status: number, body: unknown): CalendarApiError {
  const errObj = (body as { error?: { message?: string; errors?: { reason?: string }[] } | string } | null)?.error;
  const codeStr = typeof errObj === "string" ? errObj : errObj?.errors?.[0]?.reason || "";
  const msg = typeof errObj === "object" && errObj?.message ? errObj.message : codeStr || `HTTP ${status}`;
  if (status === 401) return new CalendarApiError(401, codeStr === "disconnected" ? "disconnected" : "expired", msg);
  if (status === 404) return new CalendarApiError(404, "not_found", msg);
  if (status === 409 || status === 412) return new CalendarApiError(status, "conflict", msg);
  if (status === 410) return new CalendarApiError(410, "gone", msg);
  if (status === 403 && /insufficientPermissions|insufficient_scope/i.test(codeStr)) {
    return new CalendarApiError(403, "needs_edit", msg);
  }
  return new CalendarApiError(status, codeStr || `http_${status}`, msg);
}

const MAX_PAGES = 15;

export class GoogleSource implements CalendarSource {
  readonly kind = "google" as const;
  readonly capabilities = READ_WRITE;
  readonly id: string;
  private readonly send: GcalTransport;

  constructor(transport: GcalTransport = nativeGcalRequest, id = "google") {
    this.send = transport;
    this.id = id;
  }

  private async req<T>(
    method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
    path: string,
    body?: unknown,
    ifMatch?: string,
  ): Promise<T> {
    let r: NativeGcalReply;
    try {
      r = await this.send(method, path, body, ifMatch);
    } catch (e) {
      throw new CalendarApiError(0, "offline", e instanceof Error ? e.message : String(e));
    }
    if (r.status < 200 || r.status >= 300) throw mapGoogleError(r.status, r.body);
    return r.body as T;
  }

  async listCalendars(): Promise<CalendarMeta[]> {
    type CalList = {
      items?: {
        id?: string;
        summary?: string;
        summaryOverride?: string;
        primary?: boolean;
        accessRole?: AccessRole;
        backgroundColor?: string;
        deleted?: boolean;
      }[];
      nextPageToken?: string;
    };
    const out: CalendarMeta[] = [];
    let pageToken = "";
    for (let p = 0; p < 5; p++) {
      const qs = new URLSearchParams({ maxResults: "250" });
      if (pageToken) qs.set("pageToken", pageToken);
      const data = await this.req<CalList>("GET", `/users/me/calendarList?${qs}`);
      for (const c of data.items ?? []) {
        if (!c.id || c.deleted) continue;
        out.push({
          id: c.id,
          name: c.summaryOverride || c.summary || c.id,
          accessRole: c.accessRole ?? "reader",
          primary: Boolean(c.primary),
          googleColor: c.backgroundColor,
        });
      }
      if (!data.nextPageToken) break;
      pageToken = data.nextPageToken;
    }
    return out;
  }

  async listEvents(calendarId: string, q: ListEventsQuery): Promise<ListEventsResult> {
    type EvList = {
      items?: GCalEvent[];
      nextPageToken?: string;
      nextSyncToken?: string;
    };
    const all: GCalEvent[] = [];
    let pageToken = "";
    let nextSyncToken: string | undefined;
    let truncated = false;

    for (let page = 0; page < MAX_PAGES; page++) {
      const qs = new URLSearchParams({ maxResults: "250", showDeleted: "true" });
      if (q.syncToken) {
        qs.set("syncToken", q.syncToken);
      } else {
        if (q.timeMin) qs.set("timeMin", q.timeMin);
        if (q.timeMax) qs.set("timeMax", q.timeMax);
      }
      if (pageToken) qs.set("pageToken", pageToken);

      try {
        const data = await this.req<EvList>(
          "GET",
          `/calendars/${encodeURIComponent(calendarId)}/events?${qs}`,
        );
        if (data.items?.length) all.push(...data.items);
        if (data.nextSyncToken) nextSyncToken = data.nextSyncToken;
        if (!data.nextPageToken) {
          pageToken = "";
          break;
        }
        pageToken = data.nextPageToken;
        if (page === MAX_PAGES - 1) truncated = true;
      } catch (e) {
        if (e instanceof CalendarApiError && e.status === 410) {
          return { events: [], deleted: [], resync: true };
        }
        throw e;
      }
    }

    return {
      ...fromGoogleList(all, calendarId),
      ...(nextSyncToken && !truncated ? { nextSyncToken } : {}),
      ...(truncated ? { truncated: true } : {}),
    };
  }

  async createEvent(calendarId: string, ev: EventWrite): Promise<CalendarEvent> {
    const item = await this.req<GCalEvent>(
      "POST",
      `/calendars/${encodeURIComponent(calendarId)}/events`,
      toGoogleBody(ev),
    );
    const mapped = fromGoogleList([item], calendarId).events[0];
    if (!mapped) throw new CalendarApiError(502, "bad_event");
    return mapped;
  }

  async updateEvent(
    calendarId: string,
    remoteId: string,
    ev: EventWrite,
    notify: "all" | "none" = "none",
  ): Promise<CalendarEvent> {
    const qs = new URLSearchParams({ sendUpdates: notify });
    const item = await this.req<GCalEvent>(
      "PATCH",
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(remoteId)}?${qs}`,
      toGoogleBody(ev),
      ev.etag,
    );
    const mapped = fromGoogleList([item], calendarId).events[0];
    if (!mapped) throw new CalendarApiError(502, "bad_event");
    return mapped;
  }

  async deleteEvent(
    calendarId: string,
    remoteId: string,
    etag?: string,
    notify: "all" | "none" = "none",
  ): Promise<void> {
    const qs = new URLSearchParams({ sendUpdates: notify });
    await this.req<unknown>(
      "DELETE",
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(remoteId)}?${qs}`,
      undefined,
      etag,
    );
  }

  async getEvent(calendarId: string, remoteId: string): Promise<CalendarEvent> {
    const item = await this.req<GCalEvent>(
      "GET",
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(remoteId)}`,
    );
    const mapped = fromGoogleList([item], calendarId).events[0];
    if (!mapped) throw new CalendarApiError(502, "bad_event");
    return mapped;
  }

  async moveEvent(
    calendarId: string,
    remoteId: string,
    to: string,
    notify: "all" | "none" = "none",
  ): Promise<CalendarEvent> {
    const qs = new URLSearchParams({ destination: to, sendUpdates: notify });
    const item = await this.req<GCalEvent>(
      "POST",
      `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(remoteId)}/move?${qs}`,
    );
    const mapped = fromGoogleList([item], to).events[0];
    if (!mapped) throw new CalendarApiError(502, "bad_event");
    return mapped;
  }

  /** Look up the real Google instance id for a recurring occurrence around `occStart`. */
  async findInstanceId(calendarId: string, masterRemoteId: string, occStart: string): Promise<string | null> {
    const t = Date.parse(occStart);
    if (!Number.isFinite(t)) return null;
    const qs = new URLSearchParams({
      timeMin: new Date(t - 12 * 3_600_000).toISOString(),
      timeMax: new Date(t + 12 * 3_600_000).toISOString(),
      maxResults: "10",
    });
    try {
      const data = await this.req<{ items?: GCalEvent[] }>(
        "GET",
        `/calendars/${encodeURIComponent(calendarId)}/events/${encodeURIComponent(masterRemoteId)}/instances?${qs}`,
      );
      const hit = (data.items ?? []).find((it) => {
        const s = it.originalStartTime?.dateTime || it.originalStartTime?.date || it.start?.dateTime || it.start?.date;
        if (!s) return false;
        return Math.abs(Date.parse(s) - t) < 12 * 3_600_000;
      });
      return hit?.id ?? null;
    } catch {
      return null;
    }
  }
}
