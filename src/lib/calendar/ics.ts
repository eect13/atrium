import type { CalendarEvent } from "../core/types.ts";
import { exclusiveAllDayEnd, fromManila, inclusiveAllDayEnd, isAllDayEvent, manilaAt, manilaParts, uid, ymdStamp } from "../core/format.ts";
import { parseRrule, rruleOf } from "./repeat.ts";

function icsEscape(s: string) {
  return String(s || "")
    .replaceAll("\\", "\\\\")
    .replaceAll("\n", "\\n")
    .replaceAll(",", "\\,")
    .replaceAll(";", "\\;");
}

function icsUnescape(s: string) {
  return s.replace(/\\([;,nN\\])/g, (_, ch: string) =>
    ch === "n" || ch === "N" ? "\n" : ch,
  );
}

function toICSDate(iso: string) {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}T${p(d.getUTCHours())}${p(d.getUTCMinutes())}00Z`;
}

function toICSDay(iso: string) {
  const p = manilaParts(new Date(iso));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}${pad(p.month)}${pad(p.day)}`;
}

export function eventsToICS(events: CalendarEvent[]) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Atrium//EN",
    "CALSCALE:GREGORIAN",
  ];
  for (const ev of events) {
    const uidLine = ev.id.includes("@") ? ev.id : `${ev.id}@atrium.local`;
    lines.push("BEGIN:VEVENT");
    lines.push("UID:" + uidLine);
    lines.push("DTSTAMP:" + toICSDate(new Date().toISOString()));
    if (isAllDayEvent(ev)) {
      lines.push("DTSTART;VALUE=DATE:" + toICSDay(ev.start));
      lines.push("DTEND;VALUE=DATE:" + exclusiveAllDayEnd(ev).replaceAll("-", ""));
    } else {
      lines.push("DTSTART:" + toICSDate(ev.start));
      lines.push("DTEND:" + toICSDate(ev.end));
    }
    lines.push("SUMMARY:" + icsEscape(ev.title));
    if (ev.loc) lines.push("LOCATION:" + icsEscape(ev.loc));
    if (ev.cat) lines.push("CATEGORIES:" + icsEscape(ev.cat));
    const rule = rruleOf(ev);
    if (rule) lines.push(rule);
    if (ev.skip?.length) {
      const dates = ev.skip
        .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
        .map((d) => d.replaceAll("-", ""));
      if (dates.length) lines.push("EXDATE;VALUE=DATE:" + dates.join(","));
    }
    lines.push("END:VEVENT");
  }
  lines.push("END:VCALENDAR");
  return lines.join("\r\n");
}

function compactStamp(s: string) {
  return s.replace(/[^0-9T]/g, "");
}

/** Common Exchange/Windows TZID names mapped to IANA identifiers. */
const WINDOWS_TZ_MAP: Record<string, string> = {
  "pacific standard time": "America/Los_Angeles",
  "mountain standard time": "America/Denver",
  "central standard time": "America/Chicago",
  "eastern standard time": "America/New_York",
  "gmt standard time": "Europe/London",
  "utc": "UTC",
  "w. europe standard time": "Europe/Berlin",
  "central europe standard time": "Europe/Budapest",
  "romance standard time": "Europe/Paris",
  "singapore standard time": "Asia/Singapore",
  "china standard time": "Asia/Shanghai",
  "taipei standard time": "Asia/Taipei",
  "tokyo standard time": "Asia/Tokyo",
  "korea standard time": "Asia/Seoul",
  "india standard time": "Asia/Kolkata",
  "se asia standard time": "Asia/Bangkok",
  "aus eastern standard time": "Australia/Sydney",
  "new zealand standard time": "Pacific/Auckland",
  "arabian standard time": "Asia/Dubai",
};

function resolveIanaTz(raw: string): string {
  const clean = raw.trim().replace(/^"|"$/g, "");
  if (!clean) return "";
  const mapped = WINDOWS_TZ_MAP[clean.toLowerCase()];
  return mapped || clean;
}

function zoneOk(tz: string) {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz }).format(0);
    return true;
  } catch {
    return false;
  }
}

/** Wall clock in an IANA zone → UTC. Unknown zones return null. */
function wallInZone(y: number, mo: number, d: number, h: number, mi: number, tz: string) {
  const resolved = resolveIanaTz(tz);
  if (!zoneOk(resolved)) return null;
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone: resolved,
    hourCycle: "h23",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
  const parts = (ms: number) => {
    const map: Record<string, string> = {};
    for (const p of fmt.formatToParts(new Date(ms))) {
      if (p.type !== "literal") map[p.type] = p.value;
    }
    return Date.UTC(+map.year!, +map.month! - 1, +map.day!, +map.hour!, +map.minute!);
  };
  let ms = Date.UTC(y, mo - 1, d, h, mi);
  for (let i = 0; i < 3; i++) ms += Date.UTC(y, mo - 1, d, h, mi) - parts(ms);
  return new Date(ms).toISOString();
}

function parseDurationMs(raw: string): number {
  const m = /^([+-])?P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(raw.trim());
  if (!m) return 0;
  const sign = m[1] === "-" ? -1 : 1;
  const weeks = Number(m[2] || 0);
  const days = Number(m[3] || 0);
  const hours = Number(m[4] || 0);
  const mins = Number(m[5] || 0);
  const secs = Number(m[6] || 0);
  return sign * ((((weeks * 7 + days) * 24 + hours) * 60 + mins) * 60 + secs) * 1000;
}

function parseDt(s: string, allDayHour = 9, tz = "") {
  const compact = compactStamp(s);
  if (/^\d{8}$/.test(compact)) {
    return fromManila(
      +compact.slice(0, 4),
      +compact.slice(4, 6),
      +compact.slice(6, 8),
      allDayHour,
    ).toISOString();
  }
  const y = +compact.slice(0, 4);
  const mo = +compact.slice(4, 6);
  const d = +compact.slice(6, 8);
  const h = +compact.slice(9, 11) || 0;
  const mi = +compact.slice(11, 13) || 0;
  if (s.endsWith("Z") || /Z$/i.test(s.trim())) return new Date(Date.UTC(y, mo - 1, d, h, mi)).toISOString();
  const zoned = tz ? wallInZone(y, mo, d, h, mi, tz) : null;
  if (zoned) return zoned;
  return fromManila(y, mo, d, h, mi).toISOString();
}

function parseExdates(body: string): string[] {
  const out = new Set<string>();
  const re = /^EXDATE(?:;[^:\r\n]*)?:(.*)$/gim;
  let m: RegExpExecArray | null;
  while ((m = re.exec(body)) !== null) {
    const val = (m[1] || "").trim();
    for (const part of val.split(",")) {
      const compact = compactStamp(part);
      if (compact.length >= 8) {
        out.add(`${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`);
      }
    }
  }
  return [...out];
}

export function parseICS(text: string): CalendarEvent[] {
  const events: CalendarEvent[] = [];
  const unfolded = text.replace(/\r?\n[ \t]/g, "");
  const blocks = unfolded.split(/BEGIN:VEVENT/i).slice(1);
  for (const b of blocks) {
    // Strip nested VALARM blocks so alarm SUMMARY/DESCRIPTION never collide with VEVENT fields.
    const rawBody = b.split(/END:VEVENT/i)[0] ?? "";
    const body = rawBody.replace(/BEGIN:VALARM[\s\S]*?END:VALARM/gi, "");
    const line = (k: string) => {
      const re = new RegExp("^" + k + "(?:;[^:\\r\\n]*)?:(.*)$", "im");
      const m = body.match(re);
      return m ? m[0] : "";
    };
    const get = (k: string) => {
      const raw = line(k);
      const i = raw.indexOf(":");
      return i < 0 ? "" : icsUnescape(raw.slice(i + 1).trim());
    };
    if (get("STATUS").toUpperCase() === "CANCELLED") continue;
    const tzOf = (k: string) => {
      const m = line(k).match(/TZID=([^;:]+)/i);
      return m ? m[1]!.replace(/^"|"$/g, "") : "";
    };
    const rawS = get("DTSTART");
    if (!rawS) continue;
    const allDay = /^\d{8}$/.test(compactStamp(rawS));
    const rawE = get("DTEND");
    const rawDur = get("DURATION");
    let start: string;
    let end: string;
    if (allDay) {
      const startYmd = ymdStamp(rawS);
      start = manilaAt(startYmd, 0).toISOString();
      if (rawE) {
        end = inclusiveAllDayEnd(startYmd, ymdStamp(rawE)).toISOString();
      } else if (rawDur) {
        const durDays = Math.max(1, Math.round(parseDurationMs(rawDur) / 86_400_000));
        const p = manilaParts(new Date(start));
        end = fromManila(p.year, p.month, p.day + durDays - 1, 23, 59).toISOString();
      } else {
        end = inclusiveAllDayEnd(startYmd, null).toISOString();
      }
    } else {
      start = parseDt(rawS, 9, tzOf("DTSTART"));
      if (rawE) {
        end = parseDt(rawE, 9, tzOf("DTEND") || tzOf("DTSTART"));
      } else if (rawDur) {
        const durMs = parseDurationMs(rawDur);
        end = new Date(Date.parse(start) + Math.max(0, durMs)).toISOString();
      } else {
        end = start;
      }
    }
    const catRaw = ((get("CATEGORIES") || "other").toLowerCase().split(",")[0] ?? "other").trim();
    const cat =
      catRaw
        .replace(/[^a-z0-9-]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 32) || "other";
    const rawUid = get("UID").trim();
    const rule = parseRrule(get("RRULE"));
    const skip = parseExdates(body);
    events.push({
      id: rawUid || uid(),
      title: get("SUMMARY") || "Imported event",
      start,
      end,
      cat,
      loc: get("LOCATION") || "",
      source: "ics",
      allDay: allDay || undefined,
      repeat: rule?.freq,
      repeatInterval: rule && rule.interval > 1 ? rule.interval : undefined,
      repeatUntil: rule?.until,
      repeatCount: rule?.count,
      ...(rule?.extra ? { repeatExtra: rule.extra } : {}),
      ...(skip.length ? { skip } : {}),
    });
  }
  return events;
}

export function downloadICS(events: CalendarEvent[]) {
  const blob = new Blob([eventsToICS(events)], { type: "text/calendar" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "atrium.ics";
  a.rel = "noopener";
  a.hidden = true;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
