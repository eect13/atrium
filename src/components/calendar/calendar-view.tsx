"use client";

import { groupBy } from "@/lib/core/group-by";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { cn } from "@/lib/core/utils";
import { useShallow } from "zustand/react/shallow";
import { Button } from "@/components/ui/button";
import { ConfirmRow } from "@/components/ui/confirm-row";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { FIELD_SELECT } from "@/components/ui/chip";
import { EventCatManager } from "@/components/calendar/event-cat-manager";
import {
  addDays,
  deskZone,
  eventCoverDays,
  fmtDate,
  fmtWhen,
  fromManila,
  isoDate,
  isoMonth,
  isAllDayEvent,
  manilaAt,
  manilaParts,
  monthName,
  monthCells,
  sameDay,
  toManilaInput,
  fromZoneInput,
  resolveEventTz,
  WORLD_ZONES,
  uid,
  weekRangeLabel,
} from "@/lib/core/format";
import { EVENT_SWATCHES, mineCalId, visibleCalEvents } from "@/lib/calendar/google-cal";
import { downloadICS } from "@/lib/calendar/ics";
import { parseICSAsync } from "@/lib/calendar/parse-ics-async";
import { expandEvents } from "@/lib/calendar/repeat";
import { catFg, catsWithOrphans, eventCatLabel, eventCatTagStyle } from "@/lib/calendar/event-cats";
import { PAGE_SPAN_CAP, PHONE_SPAN_CAP, UNCAPPED_SPAN, layoutSpanRows, spanCellLabel, spanWhen } from "@/lib/calendar/span-layout";
import { CalendarToolbar } from "@/components/calendar/calendar-toolbar";
import { features } from "@/lib/core/features";
import { MonthGrid, SpanButton } from "@/components/calendar/month-grid";
import { DayAgenda } from "@/components/calendar/day-agenda";
import { CalendarAccountsSheet, SyncBanner } from "@/components/calendar/calendar-accounts-sheet";
import { DEFAULT_SERIES_SCOPE, planSeriesDelete, planSeriesSave, repeatPhrase, type SeriesPlan, type SeriesScope } from "@/lib/calendar/series-edit";
import { isNarrow } from "@/lib/desktop/desk";
import { EMPTY_DAY } from "@/lib/calendar/cal-view";
import { calendarColourOf } from "@/lib/calendar/source";
import { deleteBlock, GUEST_HELPER, ownerUnknown, guestsToTell, moveBlock, seriesGuestQuestion, tellGuestsQuestion } from "@/lib/calendar/move";
import { usableFocus } from "@/components/ui/focus-return";
import { addIcsSource, checkOwner, clearNotice, connectGoogle, defaultEventTarget, hiddenIcsSources, icsSourcesWithLegacy, isReadOnlyEvent, queueGoogleWrite, queueGoogleWrites, refreshStatus, resolveGoogleInstanceId, syncNow, useCalAccounts, writableGoogleCalendars } from "@/lib/calendar/accounts";
import { onExternalAnchorClick } from "@/lib/core/http";
import { fmtTime } from "@/lib/core/format";
import { catToken } from "@/lib/calendar/event-cats";
import { onQuickAdd, takeQuickAdd } from "@/lib/calendar/quick-add";
import { OPEN_CAL_ACCOUNTS_EVENT, takeOpenCalAccounts } from "@/lib/state/widget-menu";
import { useAtrium } from "@/lib/state/store";
import type { CalMode, CalendarEvent } from "@/lib/core/types";

function shiftCursor(cursor: Date, mode: CalMode, dir: -1 | 1) {
  const p = manilaParts(cursor);
  if (mode === "week") return addDays(cursor, dir * 7);
  if (mode === "day") return addDays(cursor, dir);
  return fromManila(p.year, p.month + dir, 1, 12);
}

function sourceLine(e: CalendarEvent) {
  if (e.source === "google") return "Google";
  if (e.source === "ics") return "Read-only";
  return "Atrium";
}

function importedToast(n: number) {
  toast(n ? `Imported ${n} event${n === 1 ? "" : "s"}` : "Already up to date");
}

function heading(cursor: Date, mode: CalMode) {
  if (mode === "week") return weekRangeLabel(cursor);
  if (mode === "day") return fmtDate(cursor.toISOString());
  return monthName(cursor);
}

function paintSpan(cursor: Date, mode: CalMode) {
  const p = manilaParts(cursor);
  if (mode === "day") {
    const from = manilaAt(isoDate(cursor), 0);
    return { from, to: addDays(from, 1) };
  }
  if (mode === "week") {
    const from = fromManila(p.year, p.month, p.day - p.weekdayIndex, 0);
    return { from, to: addDays(from, 7) };
  }
  const first = fromManila(p.year, p.month, 1, 0);
  const lead = manilaParts(first).weekdayIndex;
  const from = fromManila(p.year, p.month, 1 - lead, 0);
  return { from, to: addDays(from, 42) };
}

type RepeatChoice = "none" | "daily" | "weekly" | "monthly" | "yearly";

const FOCUS = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card";

export function CalendarView() {
  const { events, eventCats, addEvent, updateEvent, removeEvent, calMode, calCursor, setCalMode, setCalCursor, gcalCals, gcalOff } = useAtrium(
    useShallow((s) => ({
      events: s.events,
      eventCats: s.eventCats,
      addEvent: s.addEvent,
      updateEvent: s.updateEvent,
      removeEvent: s.removeEvent,
      calMode: s.calMode,
      calCursor: s.calCursor,
      setCalMode: s.setCalMode,
      setCalCursor: s.setCalCursor,
      gcalCals: s.gcalCals,
      gcalOff: s.gcalOff,
    })),
  );
  const { icsSources, canEdit, email, banner, pendingN, lastSync } = useCalAccounts(useShallow((s) => ({ icsSources: s.icsSources, canEdit: s.canEdit, email: s.email, banner: s.banner, pendingN: s.pending.length, lastSync: s.lastSync })));
  const listed = useMemo(() => {
    const hiddenIcs = hiddenIcsSources(icsSources);
    const colours = new Map<string, string>();
    for (const c of gcalCals) colours.set(c.id, catToken(calendarColourOf(c.id, c.colour)));
    for (const src of icsSources) if (src.colour) colours.set(src.id, catToken(src.colour));
    return visibleCalEvents(events, gcalOff, mineCalId(gcalCals))
      .filter((e) => !(e.source === "ics" && hiddenIcs.has(e.srcId ?? "")))
      .map((e) => {
        const c = e.color ? undefined : colours.get((e.source === "google" ? e.calId : e.srcId) ?? "");
        return c ? { ...e, color: c } : e;
      });
  }, [events, gcalOff, gcalCals, icsSources]);
  const [accountsOpen, setAccountsOpen] = useState(false);
  /** Card 235: "Add by address…" opens the Calendars sheet with the address field focused. */
  const [focusAddress, setFocusAddress] = useState(false);
  const emptyFile = useRef<HTMLInputElement | null>(null);
  /** Where a new event goes: "local" or a writable Google calendar id (Card 164 Q2: primary first). */
  const [target, setTarget] = useState("local");
  const [viewOnly, setViewOnly] = useState<string | null>(null);
  const writable = useMemo(() => writableGoogleCalendars(gcalCals, canEdit), [gcalCals, canEdit]);
  const [cursor, setCursor] = useState(() => {
    if (calCursor && !Number.isNaN(+new Date(calCursor))) return new Date(calCursor);
    return new Date();
  });
  const [mode, setMode] = useState<CalMode>(() =>
    calMode === "week" || calMode === "day" || calMode === "agenda" || calMode === "month" ? calMode : "month",
  );
  const [open, setOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Card 174 K2: "Delete and tell {n} guests?" for events you organize that have guests. */
  const [tellAsk, setTellAsk] = useState<null | { kind: "delete" } | { kind: "move"; payload: Partial<CalendarEvent> }>(null);
  const [removeId, setRemoveId] = useState<string | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [start, setStart] = useState(() => toManilaInput(manilaAt(isoDate(), 9)));
  const [end, setEnd] = useState(() => toManilaInput(manilaAt(isoDate(), 10)));
  const [cat, setCat] = useState("work");
  const [loc, setLoc] = useState("");
  const [allDay, setAllDay] = useState(false);
  const [eventTz, setEventTz] = useState("desk");
  const [repeat, setRepeat] = useState<RepeatChoice>("none");
  const [repeatEvery, setRepeatEvery] = useState("1");
  const [repeatUntil, setRepeatUntil] = useState("");
  const [repeatCount, setRepeatCount] = useState("");
  const [reminder, setReminder] = useState("");
  const [color, setColor] = useState("");
  const [guests, setGuests] = useState("");
  const [meet, setMeet] = useState("");
  const [occurDay, setOccurDay] = useState<string | null>(null);
  const [fromGoogle, setFromGoogle] = useState(false);
  const moveSrc = editId ? events.find((x) => x.id === editId) : undefined;
  const syncingNow = useCalAccounts((s) => s.syncing);
  /** Card 176: no Google delete until we know who'd be told. */
  const delBlock = moveSrc ? deleteBlock(moveSrc, lastSync) : null;
  /** Card 181: unknown organiser → ask Google for this one event when it opens; blocked until known. */
  const [ownerCheck, setOwnerCheck] = useState<"checking" | "failed" | null>(null);
  const unknownOwner = Boolean(open && moveSrc && ownerUnknown(moveSrc));
  /** Card 189 A1: describedby names the reason (+ the failure), never buttons or "Checking…" / "Syncing…". */
  const delFailed = Boolean(moveSrc && ownerUnknown(moveSrc) && ownerCheck === "failed");
  const delDescribedBy = delBlock ? (delFailed ? "ev-del-reason ev-del-fail" : "ev-del-reason") : undefined;
  /** Card 189 A3: always-mounted live region; filled one tick after open so it is announced once. */
  const [delLive, setDelLive] = useState("");
  const delLiveText = open && editId && delBlock ? `${delBlock}${delFailed ? " Couldn't reach Google." : ""}` : "";
  useEffect(() => {
    setDelLive("");
    if (!delLiveText) return;
    const t = window.setTimeout(() => setDelLive(delLiveText), 0);
    return () => window.clearTimeout(t);
  }, [delLiveText]);
  const runOwnerCheck = useCallback((id: string) => {
    setOwnerCheck("checking");
    void checkOwner(id).then((ok) => setOwnerCheck(ok ? null : "failed"));
  }, []);
  useEffect(() => {
    if (unknownOwner && editId) runOwnerCheck(editId);
    else setOwnerCheck(null);
  }, [unknownOwner, editId, runOwnerCheck]);
  /** Clicked occurrence of a repeating event (its own start), for Card 168 (a). */
  const [occurStart, setOccurStart] = useState<string | null>(null);
  /** Where the edited event lives now ("local" or a Google calendar id), for moves (d). */
  const [sourceCal, setSourceCal] = useState("local");
  /** Card 189 A2: the move reason when any target in the Calendar select is blocked. */
  const moveTargets = editId && moveSrc ? [...writable.map((c) => c.id), "local"].filter((id) => id !== sourceCal) : [];
  const calBlock = moveSrc ? (moveTargets.map((id) => moveBlock(moveSrc, id, writable.map((w) => w.id))).find(Boolean) ?? null) : null;
  const [seriesAsk, setSeriesAsk] = useState<{ kind: "save" | "delete"; payload?: Partial<CalendarEvent>; step?: "guests" } | null>(null);
  const [seriesScope, setSeriesScope] = useState<SeriesScope>(DEFAULT_SERIES_SCOPE);
  /** Card 168 (e): phone day tap opens this day's agenda sheet. */
  const [daySheet, setDaySheet] = useState<string | null>(null);
  /** FORM-WCAG #13 / O5: restore focus to the control that opened the dialog. */
  const returnFocus = useRef<HTMLElement | null>(null);
  /** Form 173 §2: fields as they were when the dialog opened; a change makes Esc/×/Cancel ask first. */
  const formNow = JSON.stringify([title, start, end, cat, loc, allDay, eventTz, repeat, repeatEvery, repeatUntil, repeatCount, reminder, color, target]);
  const formSnap = useRef<string | null>(null);
  const snapNext = useRef(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const discardBack = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (open && snapNext.current) {
      formSnap.current = formNow;
      snapNext.current = false;
    }
  }, [open, formNow]);
  function requestClose() {
    const dirty = !viewOnly && formSnap.current !== null && formSnap.current !== formNow;
    if (!dirty || askDiscard) {
      if (!dirty) setOpen(false);
      return;
    }
    discardBack.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setConfirmDelete(false);
    setTellAsk(null);
    setAskDiscard(true);
  }
  const shown = useMemo(() => {
    const span = paintSpan(cursor, mode);
    return expandEvents(listed, span.from, span.to);
  }, [listed, cursor, mode]);

  useEffect(() => {
    setCalMode(mode);
  }, [mode, setCalMode]);
  useEffect(() => {
    setCalCursor(isoDate(cursor));
  }, [cursor, setCalCursor]);
  const [catsOpen, setCatsOpen] = useState(false);
  const catOptions = useMemo(
    () => catsWithOrphans(eventCats, events.map((e) => e.cat).concat(cat)),
    [eventCats, events, cat],
  );
  const legendCats = useMemo(() => catsWithOrphans(eventCats, events.map((e) => e.cat)), [eventCats, events]);

  function showDay(date: string) {
    setCursor(manilaAt(date, 12));
    setMode("day");
  }

  /** Card 168 (e): a day tap never creates an event. Desktop → Day view; phone → day sheet. */
  function tapDay(date: string) {
    if (isNarrow()) setDaySheet(date);
    else showDay(date);
  }

  function openDay(date: string) {
    setDaySheet(null);
    setSeriesAsk(null);
    setOccurStart(null);
    setSourceCal("local");
    setConfirmDelete(false);
    setTellAsk(null);
    setEditId(null);
    setStart(toManilaInput(manilaAt(date, 9)));
    setEnd(toManilaInput(manilaAt(date, 10)));
    setTitle("");
    setLoc("");
    setCat(eventCats[0]?.id ?? "work");
    setAllDay(false);
    setEventTz("desk");
    setRepeat("none");
    setRepeatEvery("1");
    setRepeatUntil("");
    setRepeatCount("");
    setReminder("");
    setColor("");
    setGuests("");
    setMeet("");
    setOccurDay(null);
    setFromGoogle(false);
    setViewOnly(null);
    setTarget(defaultEventTarget(writable));
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    snapNext.current = true;
    setAskDiscard(false);
    setOpen(true);
  }

  function openEvent(ev: CalendarEvent) {
    const master = ev.seriesId ? (events.find((e) => e.id === ev.seriesId) ?? ev) : ev;
    setDaySheet(null);
    setSeriesAsk(null);
    setSeriesScope(DEFAULT_SERIES_SCOPE);
    setOccurStart(ev.seriesId ? ev.start : null);
    setSourceCal(master.source === "google" && master.calId ? master.calId : "local");
    setConfirmDelete(false);
    setTellAsk(null);
    setEditId(master.id);
    setTitle(master.title);
    setStart(toManilaInput(master.start));
    setEnd(toManilaInput(master.end));
    setCat(master.cat);
    setLoc(master.loc);
    setAllDay(Boolean(master.allDay) || isAllDayEvent(master));
    setEventTz("desk");
    setRepeat(master.repeat ?? "none");
    setRepeatEvery(String(master.repeatInterval ?? 1));
    setRepeatUntil(master.repeatUntil ? isoDate(new Date(master.repeatUntil)) : "");
    setRepeatCount(master.repeatCount ? String(master.repeatCount) : "");
    setReminder(master.reminder ? String(master.reminder) : "");
    setColor(master.color ?? "");
    setGuests(master.guests ?? "");
    setMeet(master.meet ?? "");
    setOccurDay(ev.seriesId ? isoDate(new Date(ev.start)) : null);
    setFromGoogle(master.source === "google");
    setTarget(master.source === "google" && master.calId ? master.calId : "local");
    setViewOnly(
      isReadOnlyEvent(master, gcalCals, canEdit)
        ? master.source === "ics"
          ? (icsSources.find((x) => x.id === master.srcId)?.name ?? "this calendar")
          : (gcalCals.find((c) => c.id === master.calId)?.label ?? "this calendar")
        : null,
    );
    returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    snapNext.current = true;
    setAskDiscard(false);
    setOpen(true);
  }

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    if (q.get("accounts") === "1") {
      // The Google popup lands here after sign-in: close it so the opener takes over (Google on only).
      if (features.googleCalendar && window.opener && window.name === "atrium-google") {
        window.close();
        return;
      }
      setAccountsOpen(true);
      q.delete("accounts");
      window.history.replaceState(null, "", `${window.location.pathname}${q.size ? `?${q}` : ""}`);
    }
    if (features.googleCalendar) {
      void refreshStatus().then((st) => {
        if (st.state === "connected") void syncNow();
      });
    }
    const takeAdd = () => {
      const at = takeQuickAdd();
      if (!at) return;
      openDay(isoDate(new Date(at)));
      setStart(toManilaInput(at));
      setEnd(toManilaInput(new Date(new Date(at).getTime() + 30 * 60_000)));
    };
    const takeAccounts = () => {
      if (!takeOpenCalAccounts()) return;
      setFocusAddress(false);
      setAccountsOpen(true);
    };
    takeAdd();
    takeAccounts();
    const offAdd = onQuickAdd(takeAdd);
    window.addEventListener(OPEN_CAL_ACCOUNTS_EVENT, takeAccounts);
    const onOnline = () => {
      if (features.googleCalendar) void syncNow();
    };
    window.addEventListener("online", onOnline);
    return () => {
      offAdd();
      window.removeEventListener(OPEN_CAL_ACCOUNTS_EVENT, takeAccounts);
      window.removeEventListener("online", onOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function importFile(f: File) {
    try {
      const n = addIcsSource({ kind: "ics", name: f.name, importedAt: new Date().toISOString(), shown: true }, await parseICSAsync(await f.text()));
      importedToast(n);
    } catch {
      toast("Could not read that calendar file");
    }
  }

  async function applyPlan(plan: SeriesPlan, notify: "all" | "none" = "none", master?: CalendarEvent, occStartIso?: string | null) {
    let googleOps = plan.google;
    if (master && occStartIso && googleOps.length === 1 && googleOps[0]!.event.instanceOf === master.remoteId && master.source === "google" && master.calId && master.remoteId) {
      const resolved = await resolveGoogleInstanceId(master.calId, master.remoteId, occStartIso);
      if (resolved) {
        googleOps = [{ ...googleOps[0]!, event: { ...googleOps[0]!.event, remoteId: resolved } }];
        if (plan.add) plan = { ...plan, add: { ...plan.add, remoteId: resolved } };
      }
    }
    if (plan.update) updateEvent(plan.update.id, plan.update.patch);
    if (plan.remove) removeEvent(plan.remove);
    if (plan.add) addEvent(plan.add);
    if (googleOps.length) void queueGoogleWrites(googleOps.map((g) => ({ ...g, notify })));
  }

  /**
   * Card 168 (d) + Card 174 K2: the Calendar select moves an event.
   * Atrium only → Google: created there. Google → Atrium only: a local copy is kept, then it is
   * removed from Google. Google A → Google B: events.move (same event; edits are saved first only
   * when fields actually changed and the event stays on A until Google confirms).
   */
  function moveEvent(prev: CalendarEvent, payload: Partial<CalendarEvent>, to: string, notify: "all" | "none" = "none") {
    if (prev.source === "google" && prev.calId && to !== "local") {
      const next: CalendarEvent = { ...prev, ...payload };
      const changed = (Object.keys(payload) as (keyof CalendarEvent)[]).some((k) => payload[k] !== prev[k]);
      if (changed) updateEvent(prev.id, payload);
      const writes: Parameters<typeof queueGoogleWrites>[0] = [];
      if (changed) writes.push({ kind: "update", event: next });
      writes.push({ kind: "move", event: next, moveTo: to, notify: "none" });
      void queueGoogleWrites(writes);
      return;
    }
    const base = { ...prev, ...payload, skip: prev.skip, remoteId: undefined, etag: undefined, seriesId: undefined, id: uid(), guestCount: undefined, organizerSelf: undefined, eventType: undefined, instanceOf: undefined };
    if (to === "local") {
      addEvent({ ...base, source: "local", calId: undefined });
      removeEvent(prev.id);
      if (prev.source === "google" && prev.calId) void queueGoogleWrites([{ kind: "delete", event: prev, notify }]);
      return;
    }
    const ev: CalendarEvent = { ...base, source: "google", calId: to };
    addEvent(ev);
    removeEvent(prev.id);
    void queueGoogleWrites([{ kind: "create", event: ev }]);
  }

  /** Remove locally, then from Google when the event lives there (Card 163 two-way). */
  function deleteEvent(id: string, notify: "all" | "none" = "none") {
    const ev = events.find((e) => e.id === id);
    removeEvent(id);
    if (ev?.source === "google" && !isReadOnlyEvent(ev, gcalCals, canEdit)) void queueGoogleWrites([{ kind: "delete", event: ev, notify }]);
  }

  const notice = useCalAccounts((s) => s.notice);
  useEffect(() => {
    if (!notice) return;
    toast(notice);
    clearNotice();
  }, [notice]);

  function skipDate(id: string, day: string, occStart?: string) {
    const master = events.find((x) => x.id === id);
    if (!master) return;
    if (master.source === "google" && master.remoteId && occStart) {
      void applyPlan(planSeriesDelete("this", master, occStart, day), "none", master, occStart);
      toast("Skipped this date");
      return;
    }
    const skip = [...new Set([...(master.skip ?? []), day])];
    updateEvent(id, { skip });
    toast("Skipped this date");
  }

  const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const grid = useMemo(() => monthCells(cursor), [cursor]);
  const outside = useMemo(() => new Set(grid.filter((c) => c.out).map((c) => isoDate(c.date))), [grid]);
  // One shared span layout (lib/span-layout) for Month rows and the Week strip; spans are one bar per week row.
  const [monthRows, phoneRows] = useMemo(() => {
    const keys = grid.map((c) => isoDate(c.date));
    const weeks = Array.from({ length: keys.length / 7 }, (_, w) => keys.slice(w * 7, w * 7 + 7));
    return [layoutSpanRows(shown, weeks, PAGE_SPAN_CAP), layoutSpanRows(shown, weeks, PHONE_SPAN_CAP)];
  }, [shown, grid]);
  const weekRow = useMemo(() => {
    const o = manilaParts(cursor);
    const keys = Array.from({ length: 7 }, (_, i) => isoDate(fromManila(o.year, o.month, o.day - o.weekdayIndex + i, 12)));
    return layoutSpanRows(shown, [keys], UNCAPPED_SPAN)[0]!;
  }, [shown, cursor]);

  const agendaMonth = isoMonth(cursor);
  const agenda = groupBy(
    shown
      .flatMap((e) =>
        eventCoverDays(e)
          .filter((day) => day.startsWith(agendaMonth))
          .map((day) => ({ day, e })),
      )
      .toSorted((a, b) => a.day.localeCompare(b.day) || a.e.start.localeCompare(b.e.start)),
    (row) => row.day,
  );
  const agendaDays = Object.entries(agenda).slice(0, 20);

  return (
    <div>
      <CalendarToolbar
        title={heading(cursor, mode)}
        mode={mode}
        onMode={setMode}
        onPrev={() => setCursor(shiftCursor(cursor, mode, -1))}
        onNext={() => setCursor(shiftCursor(cursor, mode, 1))}
        onToday={() => setCursor(new Date())}
        onImportFile={(f) => void importFile(f)}
        onExport={() => downloadICS(listed)}
        onAccounts={() => (setFocusAddress(false), setAccountsOpen(true))}
        onAddByAddress={() => (setFocusAddress(true), setAccountsOpen(true))}
        onNew={() => openDay(isoDate(cursor))}
      />

      {features.googleCalendar && email && (banner === "disconnected" || banner === "expired") ? (
        <SyncBanner kind={banner} at={lastSync ? fmtTime(lastSync) : "—"} pending={pendingN} onRetry={() => void syncNow()} onSignIn={() => void connectGoogle({ loginHint: email }).catch((e: unknown) => toast(e instanceof Error ? e.message : "Couldn't start Google sign-in"))} onAllow={() => setAccountsOpen(true)} />
      ) : null}

      {mode === "month" && (
        <MonthGrid cursor={cursor} rows={monthRows} phoneRows={phoneRows} outside={outside} cats={eventCats} onDay={tapDay} onShowDay={showDay} onEvent={openEvent} />
      )}

      {mode === "month" && (
        <div className="mt-4 flex flex-wrap items-center gap-2" aria-label="Categories">
          <p className="w-full text-xs uppercase tracking-widest text-muted-foreground">Categories</p>
          {legendCats.map((c) => (
            <span key={c.id} className="cat-tag cat-tag-lg" style={eventCatTagStyle(eventCats, c.id)}>
              <span>{eventCatLabel(eventCats, c.id)}</span>
            </span>
          ))}
          <Button type="button" variant="ghost" className="h-11" onClick={() => setCatsOpen(true)}>
            Manage
          </Button>
        </div>
      )}

      {mode === "day" && (
        <DayAgenda date={cursor} events={shown} cats={eventCats} onEvent={openEvent} onNew={() => openDay(isoDate(cursor))} />
      )}

      {mode === "week" && (
        <>
          {/* md+: one 7-column grid — day cards underneath, a span band under the day headers, timed rows below. */}
          <div
            role="group"
            aria-label={heading(cursor, mode)}
            className="hidden gap-x-2 md:grid md:grid-cols-7"
            style={{ gridTemplateRows: `44px${weekRow.lanes ? ` repeat(${weekRow.lanes}, 32px)` : ""} 1fr` }}
          >
            {weekRow.days.map((key, i) => {
              const date = manilaAt(key, 12);
              const isToday = sameDay(date, new Date());
              return (
                <div key={key} className="contents">
                  <div
                    aria-hidden="true"
                    style={{ gridColumn: i + 1, gridRow: "1 / -1" }}
                    className={`min-h-48 rounded-lg border bg-card ${isToday ? "border-foreground/55 ring-1 ring-foreground/25" : "border-border/55"}`}
                  />
                  <button
                    type="button"
                    style={{ gridColumn: i + 1, gridRow: 1 }}
                    className={`z-[1] min-h-11 rounded-lg px-3 text-left text-xs text-muted-foreground ${FOCUS}`}
                    aria-label={spanCellLabel(date, weekRow.cells[i]!.all)}
                    aria-current={isToday ? "date" : undefined}
                    onClick={() => showDay(key)}
                  >
                    {weekdays[i]} {manilaParts(date).day}
                  </button>
                  <div className="z-[1] flex min-w-0 flex-col px-3 pb-3" style={{ gridColumn: i + 1, gridRow: 2 + weekRow.lanes }}>
                    {weekRow.cells[i]!.singles.map((e) => (
                      <button
                        key={e.id}
                        type="button"
                        className={`mt-2 block min-h-8 w-full rounded-sm text-left text-sm ${FOCUS}`}
                        onClick={() => openEvent(e)}
                      >
                        <span className="tabular-nums text-muted-foreground">{fmtWhen(e)} </span>
                        {e.title}
                      </button>
                    ))}
                  </div>
                </div>
              );
            })}
            {weekRow.segs.map((s) => (
              <SpanButton key={s.e.id} seg={s} cats={eventCats} onOpen={openEvent} />
            ))}
          </div>
          {/* Phone: days stack in one column, so each day lists what covers it (spans read "day n of N"). */}
          <div className="grid grid-cols-1 gap-2 md:hidden">
            {weekRow.days.map((key, i) => {
              const date = manilaAt(key, 12);
              return (
                <div
                  key={key}
                  className={`rounded-lg border bg-card p-3 ${sameDay(date, new Date()) ? "border-foreground/55 ring-1 ring-foreground/25" : "border-border/55"}`}
                >
                  <button type="button" className={`min-h-11 w-full rounded-sm text-left text-xs text-muted-foreground ${FOCUS}`} onClick={() => tapDay(key)}>
                    {weekdays[i]} {manilaParts(date).day}
                  </button>
                  {weekRow.cells[i]!.all.map((e) => (
                    <button
                      key={e.id}
                      type="button"
                      className={`mt-2 block min-h-8 w-full rounded-sm text-left text-sm ${FOCUS}`}
                      onClick={() => openEvent(e)}
                    >
                      <span className="tabular-nums text-muted-foreground">{spanWhen(e, key)} </span>
                      {e.title}
                    </button>
                  ))}
                </div>
              );
            })}
          </div>
        </>
      )}

      {mode === "agenda" && (
        <div className="space-y-6">
          {agendaDays.length ? (
            agendaDays.map(([k, list]) => (
              <div key={k}>
                <h4 className="mb-2 text-xs uppercase tracking-[0.06em] text-muted-foreground">
                  {fmtDate(manilaAt(k, 12).toISOString())}
                </h4>
                {list!.map(({ e }) =>
                  removeId === `${k}-${e.id}` ? (
                  <ConfirmRow
                    key={`${k}-${e.id}`}
                    className="my-1"
                    subject={e.title}
                    verb="Remove"
                    detail="It leaves your calendar."
                    triggerId={`${k}-${e.id}`}
                    onCancel={() => setRemoveId(null)}
                    onConfirm={() => {
                      deleteEvent(e.id);
                      setRemoveId(null);
                      toast("Event removed");
                    }}
                  />
                  ) : (
                  <div key={`${k}-${e.id}`} className="flex items-center gap-3 border-b border-border py-2">
                    <button type="button" className="min-w-0 grow text-left" onClick={() => openEvent(e)} aria-label={`${e.title}, ${eventCatLabel(eventCats, e.cat)}`}>
                      <span className="cat-tag cat-tag-lg" style={eventCatTagStyle(eventCats, e.cat, e.color)} title={eventCatLabel(eventCats, e.cat)}>
                        <span>{e.title}</span>
                      </span>
                      <div className="mt-1 text-xs text-muted-foreground tabular-nums">
                        {spanWhen(e, k)}
                        {e.reminder ? ` · ${e.reminder}m before` : ""} · {eventCatLabel(eventCats, e.cat)} · {sourceLine(e)}
                      </div>
                    </button>
                    {isReadOnlyEvent(e, gcalCals, canEdit) ? null : <Button
                      variant="ghost"
                      size="sm"
                      className="h-11"
                      {...(e.seriesId ? {} : { "data-confirm-trigger": `${k}-${e.id}` })}
                      onClick={() => {
                        if (e.seriesId) {
                          const master = events.find((x) => x.id === e.seriesId);
                          if (master && (deleteBlock(master, lastSync) || guestsToTell(master) > 0)) {
                            openEvent(e);
                            return;
                          }
                          skipDate(e.seriesId, isoDate(new Date(e.start)), e.start);
                          return;
                        }
                        if (deleteBlock(e, lastSync) || guestsToTell(e) > 0) {
                          openEvent(e);
                          return;
                        }
                        setRemoveId(`${k}-${e.id}`);
                      }}
                    >
                      {e.seriesId ? "Skip" : "Remove"}
                    </Button>}
                  </div>
                  ),
                )}
              </div>
            ))
          ) : !features.googleCalendar && !listed.length && !icsSourcesWithLegacy(events, icsSources).length ? (
            // Card 235 (Form 234 §3): nothing at all yet → the primary path is importing a calendar.
            <div>
              <p className="text-sm text-muted-foreground">No events</p>
              <Button variant="outline" className="mt-2 h-11" onClick={() => emptyFile.current?.click()}>
                Import calendar…
              </Button>
              <input
                ref={emptyFile}
                type="file"
                accept=".ics,text/calendar"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void importFile(f);
                  e.target.value = "";
                }}
              />
            </div>
          ) : !features.googleCalendar ? (
            // Card 237 (Form 236 F1): calendars exist, nothing in range → just "No events".
            <p className="text-sm text-muted-foreground">No events</p>
          ) : (
            <p className="text-sm text-muted-foreground">
              No events yet. Use the command bar — “Lunch Friday 1pm” — or add one here.
            </p>
          )}
        </div>
      )}

      <Dialog open={open} onOpenChange={(o) => (o ? setOpen(true) : requestClose())}>
        <DialogContent
          onEscapeKeyDown={(e) => {
            // Card 176 (a): Esc steps back from the guest step, then cancels the scope step.
            if (!seriesAsk) return;
            e.preventDefault();
            setSeriesAsk(seriesAsk.step ? { ...seriesAsk, step: undefined } : null);
          }}
          onCloseAutoFocus={(e) => {
            const el = usableFocus(returnFocus.current);
            if (!el) return; // shared fallback in DialogContent (Form 173 §1)
            e.preventDefault();
            el.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>{viewOnly ? "Event" : editId ? "Edit event" : "New event"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            {viewOnly ? <p className="rounded-md bg-muted px-3 py-2 text-sm">View only. You can&apos;t edit events in {viewOnly}.</p> : null}
            <fieldset disabled={Boolean(viewOnly)} className="m-0 min-w-0 space-y-3 border-0 p-0">
            {!viewOnly && (writable.length || (editId && fromGoogle)) ? (
              <div className="space-y-1">
                <Label htmlFor="ev-cal">Calendar</Label>
                <select id="ev-cal" className={FIELD_SELECT} value={target} aria-describedby={[editId && target !== sourceCal ? "ev-cal-move" : "", calBlock ? "ev-cal-block" : ""].filter(Boolean).join(" ") || undefined} onChange={(e) => setTarget(e.target.value)}>
                  {editId && fromGoogle && !writable.some((c) => c.id === sourceCal) ? <option value={sourceCal}>{gcalCals.find((c) => c.id === sourceCal)?.label ?? "Google"}</option> : null}
                  {writable.map((c) => (
                    <option key={c.id} value={c.id} disabled={Boolean(editId && moveSrc && c.id !== sourceCal && moveBlock(moveSrc, c.id, writable.map((w) => w.id)))} aria-describedby={editId && moveSrc && c.id !== sourceCal && moveBlock(moveSrc, c.id, writable.map((w) => w.id)) ? "ev-cal-block" : undefined}>
                      {c.primary ? (email ?? c.label) : c.label} · Google
                    </option>
                  ))}
                  <option value="local" disabled={Boolean(editId && moveSrc && sourceCal !== "local" && moveBlock(moveSrc, "local", writable.map((w) => w.id)))} aria-describedby={editId && moveSrc && sourceCal !== "local" && moveBlock(moveSrc, "local", writable.map((w) => w.id)) ? "ev-cal-block" : undefined}>Atrium only</option>
                </select>
                {calBlock ? <p id="ev-cal-block" className="text-xs text-muted-foreground">{calBlock}</p> : null}
                {editId && target !== sourceCal ? (
                  <p id="ev-cal-move" className="text-xs text-muted-foreground">
                    {target === "local"
                      ? "Removes it from Google when you save; it stays in Atrium."
                      : sourceCal === "local"
                        ? "Moves from Atrium only to Google when you save. It will sync to your other devices."
                        : "Moves to the other Google calendar when you save. It will sync to your other devices."}
                  </p>
                ) : null}
              </div>
            ) : null}
            <div className="space-y-1">
              <Label htmlFor="ev-title">Title</Label>
              <Input id="ev-title" value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="flex min-h-11 items-center justify-between gap-3 rounded-md border border-border px-3">
              <Label htmlFor="ev-allday" className="text-sm">
                All day
              </Label>
              <Switch
                id="ev-allday"
                checked={allDay}
                onCheckedChange={(on) => {
                  const checked = on === true;
                  setAllDay(checked);
                  const d = (start || isoDate()).slice(0, 10);
                  if (checked) {
                    setStart(`${d}T00:00`);
                    setEnd(`${d}T23:59`);
                  } else {
                    setStart(`${d}T09:00`);
                    setEnd(`${d}T10:00`);
                  }
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="ev-tz">Time zone</Label>
              <select
                id="ev-tz"
                className={FIELD_SELECT}
                value={eventTz}
                onChange={(e) => setEventTz(e.target.value)}
              >
                {WORLD_ZONES.map((z) => (
                  <option key={z.id} value={z.id}>
                    {z.label}
                  </option>
                ))}
              </select>
            </div>
            {allDay ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="ev-date">Start date</Label>
                  <Input
                    id="ev-date"
                    type="date"
                    value={start.slice(0, 10)}
                    onChange={(e) => {
                      const d = e.target.value;
                      setStart(`${d}T00:00`);
                      if (end.slice(0, 10) < d) setEnd(`${d}T23:59`);
                    }}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ev-end-date">End date</Label>
                  <Input
                    id="ev-end-date"
                    type="date"
                    min={start.slice(0, 10)}
                    value={end.slice(0, 10)}
                    onChange={(e) => {
                      const d = e.target.value;
                      const startDay = start.slice(0, 10);
                      setEnd(`${d >= startDay ? d : startDay}T23:59`);
                    }}
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="ev-start">Start</Label>
                  <Input id="ev-start" type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="ev-end">End</Label>
                  <Input id="ev-end" type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} />
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ev-cat">Category</Label>
                <select
                  id="ev-cat"
                  className={FIELD_SELECT}
                  value={cat}
                  onChange={(e) => setCat(e.target.value)}
                >
                  {catOptions.map((c) => (
                    <option key={c.id} value={c.id}>
                      {eventCatLabel(eventCats, c.id)}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  className="inline-flex min-h-hit items-center text-xs text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                  onClick={() => setCatsOpen(true)}
                >
                  Manage categories
                </button>
              </div>
              <div className="space-y-1">
                <Label htmlFor="ev-loc">Location</Label>
                <Input id="ev-loc" value={loc} onChange={(e) => setLoc(e.target.value)} />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ev-repeat">Repeat</Label>
                <select
                  id="ev-repeat"
                  className={FIELD_SELECT}
                  value={repeat}
                  onChange={(e) => setRepeat(e.target.value as RepeatChoice)}
                >
                  <option value="none">Does not repeat</option>
                  <option value="daily">Daily</option>
                  <option value="weekly">Weekly</option>
                  <option value="monthly">Monthly</option>
                  <option value="yearly">Yearly</option>
                </select>
              </div>
              {repeat !== "none" ? (
                <div className="space-y-1">
                  <Label htmlFor="ev-every">Every</Label>
                  <Input
                    id="ev-every"
                    type="number"
                    min={1}
                    max={30}
                    value={repeatEvery}
                    onChange={(e) => setRepeatEvery(e.target.value)}
                  />
                </div>
              ) : (
                <div />
              )}
            </div>
            {repeat !== "none" ? (
              <>
                <p className="text-xs text-muted-foreground">Leave until and count empty to repeat forever. A birthday is yearly with neither set.</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <Label htmlFor="ev-until">Until</Label>
                    <Input id="ev-until" type="date" value={repeatUntil} onChange={(e) => setRepeatUntil(e.target.value)} />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="ev-count">Or count</Label>
                    <Input
                      id="ev-count"
                      type="number"
                      min={1}
                      max={500}
                      placeholder="Forever"
                      value={repeatCount}
                      onChange={(e) => setRepeatCount(e.target.value)}
                    />
                  </div>
                </div>
              </>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="ev-remind">Remind (minutes)</Label>
                <Input
                  id="ev-remind"
                  type="number"
                  min={0}
                  max={10080}
                  placeholder="None"
                  value={reminder}
                  onChange={(e) => setReminder(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label>Color</Label>
                <div className="flex min-h-11 flex-wrap items-center">
                  {EVENT_SWATCHES.map(({ hex: c, name }) => (
                    <button
                      key={c}
                      type="button"
                      aria-label={name}
                      aria-pressed={color === c}
                      className="inline-flex size-hit items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      onClick={() => setColor(color === c ? "" : c)}
                    >
                      <span
                        aria-hidden
                        className={cn(
                          "inline-flex size-6 items-center justify-center rounded-full",
                          color === c ? "border-2 border-foreground" : "border border-input",
                        )}
                        style={{ background: c }}
                      >
                        {color === c ? <Check className="size-3.5" style={{ color: catFg(c) }} /> : null}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
            </fieldset>
            {seriesAsk?.step === "guests" && moveSrc ? (
              <div role="group" aria-labelledby="series-guests-q" className="space-y-2 rounded-md border border-border p-3">
                <p id="series-guests-q" className="text-sm font-semibold">{seriesGuestQuestion(seriesScope, guestsToTell(moveSrc))}</p>
                <p className="text-xs text-muted-foreground">{GUEST_HELPER}</p>
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <Button variant="outline" onClick={() => setSeriesAsk({ ...seriesAsk, step: undefined })}>
                    Back
                  </Button>
                  {(["none", "all"] as const).map((n) => (
                    <Button
                      key={n}
                      variant={n === "all" ? "destructive" : "outline"}
                      autoFocus={n === "all"}
                      onClick={() => {
                        if (!occurStart || !occurDay) return setSeriesAsk(null);
                        void applyPlan(planSeriesDelete(seriesScope, moveSrc, occurStart, occurDay), n, moveSrc, occurStart);
                        toast("Event removed");
                        setSeriesAsk(null);
                        setOpen(false);
                      }}
                    >
                      {n === "all" ? "Send cancellation" : "Don't send"}
                    </Button>
                  ))}
                </div>
              </div>
            ) : seriesAsk ? (
              <div role="radiogroup" aria-labelledby="series-q" className="space-y-2 rounded-md border border-border p-3">
                <p id="series-q" className="text-sm font-semibold">{seriesAsk.kind === "delete" ? "Delete a repeating event" : "Change a repeating event"}</p>
                <p className="text-xs text-muted-foreground">“{title.trim() || "Event"}” {repeatPhrase({ repeat: repeat === "none" ? undefined : repeat, repeatInterval: Number(repeatEvery) || 1, start: events.find((x) => x.id === editId)?.start ?? new Date().toISOString() })}. Which events should {seriesAsk.kind === "delete" ? "go" : "change"}?</p>
                {(
                  [
                    ["this", "This event", `Only ${occurStart ? fmtDate(occurStart) : "this date"}.`],
                    ["following", "This and following", `${occurStart ? fmtDate(occurStart) : "This date"} and every repeat after it.`],
                    ["all", "All events", "Every repeat, past and future."],
                  ] as const
                ).map(([v, label, hint]) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={seriesScope === v}
                    onClick={() => setSeriesScope(v)}
                    className={cn("flex min-h-14 w-full flex-col items-start justify-center rounded-md px-3 text-left", FOCUS, seriesScope === v ? "ring-2 ring-foreground" : "ring-1 ring-[var(--color-input)]")}
                  >
                    <span className="text-sm font-medium">{label}</span>
                    <span className="text-xs text-muted-foreground">{hint}</span>
                  </button>
                ))}
                <div className="flex justify-end gap-2 pt-1">
                  <Button variant="outline" onClick={() => setSeriesAsk(null)}>
                    Cancel
                  </Button>
                  <Button
                    variant={seriesAsk.kind === "delete" ? "destructive" : "default"}
                    onClick={() => {
                      const master = events.find((x) => x.id === editId);
                      if (!master || !occurStart || !occurDay) return setSeriesAsk(null);
                      if (seriesAsk.kind === "delete" && guestsToTell(master) > 0) return setSeriesAsk({ ...seriesAsk, step: "guests" });
                      if (seriesAsk.kind === "delete") void applyPlan(planSeriesDelete(seriesScope, master, occurStart, occurDay), "none", master, occurStart);
                      else void applyPlan(planSeriesSave(seriesScope, master, seriesAsk.payload ?? {}, occurStart, occurDay, uid), "none", master, occurStart);
                      toast(seriesAsk.kind === "delete" ? "Event removed" : "Event updated");
                      setSeriesAsk(null);
                      setOpen(false);
                    }}
                  >
                    {seriesAsk.kind === "delete" ? (moveSrc && guestsToTell(moveSrc) > 0 ? "Next" : "Delete") : "Save changes"}
                  </Button>
                </div>
              </div>
            ) : null}
            {guests ? <p className="text-xs text-muted-foreground">Guests: {guests}</p> : null}
            {/^https?:\/\//i.test(meet) ? (
              <a href={meet} target="_blank" rel="noopener noreferrer" onClick={onExternalAnchorClick} className="text-sm underline">
                Meet
              </a>
            ) : null}
            {askDiscard ? (
              <ConfirmRow
                subject={editId ? "changes" : "this event"}
                verb="Discard"
                cancelLabel="Keep editing"
                onCancel={() => {
                  setAskDiscard(false);
                  const back = discardBack.current;
                  requestAnimationFrame(() => usableFocus(back)?.focus());
                }}
                onConfirm={() => {
                  setAskDiscard(false);
                  setOpen(false);
                }}
              />
            ) : editId && tellAsk && moveSrc ? (
              <div role="group" aria-labelledby="tell-guests-q" className="space-y-2 rounded-md border border-border p-3">
                <p id="tell-guests-q" className="text-sm font-medium">{tellGuestsQuestion(guestsToTell(moveSrc))}</p>
                <p className="text-xs text-muted-foreground">
                  {tellAsk.kind === "move" ? "Moving it to Atrium only removes it from Google and from your guests' calendars." : "It leaves your calendar and your guests' calendars."}
                </p>
                <div className="flex flex-wrap justify-end gap-2">
                  <Button variant="outline" autoFocus onClick={() => setTellAsk(null)}>
                    Cancel
                  </Button>
                  {(["none", "all"] as const).map((n) => (
                    <Button
                      key={n}
                      variant={n === "all" ? "destructive" : "outline"}
                      onClick={() => {
                        if (tellAsk.kind === "move") {
                          moveEvent(moveSrc, tellAsk.payload, "local", n);
                          toast("Moved to Atrium only");
                        } else {
                          deleteEvent(editId, n);
                          toast("Event removed");
                        }
                        setTellAsk(null);
                        setOpen(false);
                      }}
                    >
                      {n === "all" ? "Send cancellation" : "Don't send"}
                    </Button>
                  ))}
                </div>
              </div>
            ) : seriesAsk ? null : editId && confirmDelete ? (
              <ConfirmRow
                subject={title.trim() || "this event"}
                verb="Delete"
                detail="It leaves your calendar."
                triggerId="event-delete"
                onCancel={() => setConfirmDelete(false)}
                onConfirm={() => {
                  deleteEvent(editId);
                  setConfirmDelete(false);
                  setOpen(false);
                  toast("Event removed");
                }}
              />
            ) : (
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              <Button variant="outline" onClick={() => requestClose()}>
                {viewOnly ? "Close" : "Cancel"}
              </Button>
              {editId && !viewOnly ? (
                <Button variant="outline" data-confirm-trigger="event-delete" aria-disabled={delBlock ? true : undefined} aria-describedby={delDescribedBy} className={delBlock ? "opacity-50" : undefined} onClick={() => {
                  if (delBlock) return;
                  const cur = events.find((x) => x.id === editId);
                  if (occurStart && cur?.repeat) setSeriesAsk({ kind: "delete" });
                  else if (cur && guestsToTell(cur)) setTellAsk({ kind: "delete" });
                  else setConfirmDelete(true);
                }}>
                  Delete
                </Button>
              ) : null}
              {viewOnly ? null : <Button
                onClick={() => {
                  const tz = resolveEventTz(eventTz);
                  const startAt = fromZoneInput(start, tz);
                  let endAt = fromZoneInput(end, tz);
                  if (!startAt || !endAt) {
                    toast("Need a valid start and end");
                    return;
                  }
                  if (allDay) {
                    const startDay = start.slice(0, 10);
                    const endDay = end.slice(0, 10) >= startDay ? end.slice(0, 10) : startDay;
                    endAt = fromZoneInput(`${endDay}T23:59`, tz) ?? endAt;
                  } else if (endAt.getTime() <= startAt.getTime()) {
                    endAt = new Date(startAt.getTime() + 60 * 60 * 1000);
                  }
                  const freq = repeat === "none" ? undefined : repeat;
                  const every = freq ? Math.min(30, Math.max(1, Math.floor(Number(repeatEvery) || 1))) : undefined;
                  const rawCount = Math.floor(Number(repeatCount));
                  const count =
                    freq && repeatCount.trim() && Number.isFinite(rawCount) && rawCount > 0
                      ? Math.min(500, rawCount)
                      : undefined;
                  const untilIso =
                    freq && !count && /^\d{4}-\d{2}-\d{2}$/.test(repeatUntil)
                      ? fromManila(+repeatUntil.slice(0, 4), +repeatUntil.slice(5, 7), +repeatUntil.slice(8, 10), 23, 59).toISOString()
                      : undefined;
                  const minutes = Math.floor(Number(reminder));
                  const remind = reminder.trim() && Number.isFinite(minutes) && minutes > 0 ? Math.min(10080, minutes) : undefined;
                  const payload = {
                    title: title.trim() || "Event",
                    start: startAt.toISOString(),
                    end: endAt.toISOString(),
                    cat,
                    loc: loc.trim(),
                    allDay: allDay || undefined,
                    repeat: freq,
                    repeatInterval: every && every > 1 ? every : undefined,
                    repeatUntil: untilIso,
                    repeatCount: count,
                    reminder: remind,
                    color: color || undefined,
                  };
                  if (editId) {
                    const prev = events.find((x) => x.id === editId);
                    if (prev && target !== sourceCal) {
                      const block = moveBlock(prev, target, writable.map((w) => w.id));
                      if (block) {
                        toast(block);
                        return;
                      }
                      if (target === "local" && guestsToTell(prev)) {
                        setTellAsk({ kind: "move", payload });
                        return;
                      }
                      moveEvent(prev, payload, target);
                      toast(target === "local" ? "Moved to Atrium only" : "Moved to Google");
                      setOpen(false);
                      return;
                    }
                    if (prev?.repeat && occurStart && occurDay) {
                      setSeriesScope(DEFAULT_SERIES_SCOPE);
                      setSeriesAsk({ kind: "save", payload });
                      return;
                    }
                    updateEvent(editId, payload);
                    if (prev?.source === "google") void queueGoogleWrite("update", { ...prev, ...payload });
                    toast("Event updated");
                  } else if (target !== "local") {
                    const ev: CalendarEvent = { id: uid(), ...payload, source: "google", calId: target };
                    addEvent(ev);
                    void queueGoogleWrite("create", ev);
                    toast("Event saved");
                  } else {
                    addEvent({ id: uid(), ...payload, source: "local" });
                    toast("Event saved");
                  }
                  setOpen(false);
                }}
              >
                Save
              </Button>}
            {editId && !viewOnly && delBlock && !seriesAsk ? (
              <p id="ev-del-block" className="flex basis-full flex-wrap items-center justify-end gap-x-2 text-right text-xs text-muted-foreground">
                <span id="ev-del-reason">{delBlock}</span>
                {moveSrc && ownerUnknown(moveSrc) ? (
                  ownerCheck === "checking" ? (
                    <span>Checking…</span>
                  ) : (
                    <>
                      {ownerCheck === "failed" ? <span id="ev-del-fail">Couldn&apos;t reach Google.</span> : null}
                      <button type="button" className={cn("min-h-11 px-1 underline", FOCUS)} onClick={() => editId && runOwnerCheck(editId)}>
                        Check again
                      </button>
                    </>
                  )
                ) : syncingNow ? (
                  <span>Syncing…</span>
                ) : (
                  <button type="button" className={cn("min-h-11 px-1 underline", FOCUS)} onClick={() => void syncNow()}>
                    Sync now
                  </button>
                )}
              </p>
            ) : null}
            </div>
            )}
          </div>
          <p id="ev-del-live" className="sr-only" aria-live="polite" aria-atomic="true">
            {delLive}
          </p>
        </DialogContent>
      </Dialog>
      <Sheet open={Boolean(daySheet)} onOpenChange={(o) => !o && setDaySheet(null)}>
        <SheetContent side="bottom" className="max-h-[80dvh] overflow-y-auto" aria-describedby={undefined}>
          <div aria-hidden className="mx-auto mb-3 h-1 w-10 rounded-full bg-[var(--color-input)]" />
          <SheetTitle className="text-base font-semibold">{daySheet ? manilaAt(daySheet, 12).toLocaleDateString(deskZone().locale, { weekday: "short", day: "numeric", month: "short", timeZone: deskZone().tz }) : ""}</SheetTitle>
          {daySheet ? (
            (() => {
              const from = manilaAt(daySheet, 0);
              const list = expandEvents(listed, from, addDays(from, 1))
                .filter((e) => eventCoverDays(e).includes(daySheet))
                .toSorted((a, b) => a.start.localeCompare(b.start));
              return (
                <div className="mt-3">
                  {list.length ? (
                    <ul>
                      {list.map((e) => (
                        <li key={e.id}>
                          <button type="button" className={cn("flex min-h-[52px] w-full items-center gap-3 border-b border-border text-left", FOCUS)} onClick={() => openEvent(e)}>
                            <span className="w-14 shrink-0 text-xs tabular-nums text-muted-foreground">{spanWhen(e, daySheet)}</span>
                            <span className="cat-tag min-w-0 truncate" style={eventCatTagStyle(eventCats, e.cat, e.color)}>
                              <span>{e.title}</span>
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="py-3 text-sm text-muted-foreground">{EMPTY_DAY}</p>
                  )}
                  <Button className="mt-3 h-11 w-full" onClick={() => openDay(daySheet)}>
                    + Add event on {manilaAt(daySheet, 12).toLocaleDateString(deskZone().locale, { weekday: "short", day: "numeric", timeZone: deskZone().tz })}
                  </Button>
                </div>
              );
            })()
          ) : null}
        </SheetContent>
      </Sheet>
      <EventCatManager open={catsOpen} onOpenChange={setCatsOpen} />
      <CalendarAccountsSheet open={accountsOpen} onOpenChange={setAccountsOpen} focusAddress={focusAddress} />
    </div>
  );
}
