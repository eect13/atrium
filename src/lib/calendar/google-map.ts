/** Desk event ↔ Google event body (client-safe; the mapping from Google reuses google-cal.ts). */
import { deskZone, exclusiveAllDayEnd, isoDate } from "../core/format.ts";
import { googleId, mapGoogleEventsWithSkips, type GCalEvent } from "./google-cal.ts";
import { rruleOf } from "./repeat.ts";
import type { ListEventsResult, EventWrite } from "./source.ts";

/** PATCH/POST body. Only fields Atrium edits; guests, Meet links, colours stay as Google has them. */
export function toGoogleBody(ev: EventWrite): Record<string, unknown> {
  const body: Record<string, unknown> = { summary: ev.title.trim() || "Untitled", location: ev.loc ?? "" };
  const rule = ev.isInstance ? "" : rruleOf(ev);
  if (ev.allDay) {
    body.start = { date: isoDate(new Date(ev.start)), dateTime: null };
    body.end = { date: exclusiveAllDayEnd(ev), dateTime: null };
  } else {
    const tz = rule ? { timeZone: deskZone().tz } : {};
    body.start = { dateTime: new Date(ev.start).toISOString(), date: null, ...tz };
    body.end = { dateTime: new Date(ev.end).toISOString(), date: null, ...tz };
  }
  if (!ev.isInstance) {
    body.recurrence = rule ? [rule] : [];
  }
  body.reminders =
    ev.reminder && ev.reminder > 0
      ? { useDefault: false, overrides: [{ method: "popup", minutes: ev.reminder }] }
      : { useDefault: true };
  return body;
}

/** One list response → desk events, removed desk ids, and master skip dates from incremental instance changes. */
export function fromGoogleList(
  items: GCalEvent[],
  calendarId: string,
): Pick<ListEventsResult, "events" | "deleted" | "skips"> {
  // Include cancelled standalone events AND cancelled previously-modified exception instances.
  const deleted = items
    .filter((g) => g.status === "cancelled" && g.id)
    .map((g) => googleId(calendarId, g.id!));
  const { events, skips } = mapGoogleEventsWithSkips(items, calendarId);
  return { events, deleted, ...(Object.keys(skips).length ? { skips } : {}) };
}
