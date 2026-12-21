"use client";

import { useFloatsAllowed } from "@/lib/core/use-platform";
import { CalendarAccountsSheet } from "@/components/calendar/calendar-accounts-sheet";
import { importCalendarFile } from "@/lib/calendar/ics-import";
import { calendarsSummary } from "@/lib/calendar/calendars-summary";
import { icsSourcesWithLegacy, setNewEventsTo, syncNow, useCalAccounts } from "@/lib/calendar/accounts";
import { features } from "@/lib/core/features";
import { googleStatusRow } from "@/lib/calendar/google-status";
import { ClockOptionsCard, WidgetsOptionsCard } from "@/components/options/options-widgets";
import { OPTIONS_SECTION_EVENT, takeOptionsSection } from "@/lib/state/widget-menu";
import { APP_LABEL } from "@/lib/core/version";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ChevronDown, ChevronRight, ChevronUp, LocateFixed } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { AppearancePicker } from "@/components/shell/theme-toggle";
import { Button } from "@/components/ui/button";
import { ConfirmRow } from "@/components/ui/confirm-row";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { OptionsSwitchRow } from "@/components/ui/options-switch-row";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { useAtrium } from "@/lib/state/store";
import {
  getBackupDefaultDir,
  openBackupFolder,
  parseProfileBackup,
  pickBackupFolder,
  pickProfileBackupFile,
  restoreProfileBackup,
  saveProfileBackup,
  wipeAtriumStorage,
} from "@/lib/state/profile-desk";
import { closeAllNativeFloats } from "@/lib/desktop/native-float";
import { getWindowsStartup, setWindowsStartup, type StartupState } from "@/lib/desktop/startup";
import { flushStateFile } from "@/lib/state/state-file";
import { clearRefresh } from "@/lib/calendar/device-secret";
import { isTauri, onExternalAnchorClick } from "@/lib/core/http";
import { isMobileApp, nativeWindows } from "@/lib/core/platform";
import { isQuotaError, QUOTA_NOTE } from "@/lib/state/quota";
import { QUOTE_CCY, STOCK_TAPES, WIDGET_LABEL, type Profile, type WidgetKind } from "@/lib/core/types";
import { CCY_META, fmtTime } from "@/lib/core/format";
import { DASH_LABEL, dashVisible, normalizeDash, shiftDash, type DashCard } from "@/lib/state/dash";
import { widgetOpts } from "@/lib/state/widget-prefs";
import { useModHint } from "@/lib/core/keys";
import { mapsPin, hasWeatherPin } from "@/lib/weather/weather";
import { locateMe, locationBlockedCopy } from "@/lib/weather/locate";
import { PlaceField } from "@/components/weather/place-field";
import { DeskStorage } from "../finance/finance-options";
import { Chip, FIELD_SELECT } from "../ui/chip";
import { packIsOn, sortedFeedPacks } from "@/lib/feed/feeds";
import { DigestFields } from "../feed/feed-panels";
import { DESK_REGIONS, clockZones, normalizeMarkets, regionOf, toggleMarket } from "@/lib/core/region";
import { cn } from "@/lib/core/utils";

const OPTIONAL = [
  { id: "weather" as const, label: "Weather", blurb: "Forecast tab, Weather card, and city or ZIP pin." },
  { id: "clock" as const, label: "Clock", blurb: "World clocks tab, Clock card, and floating clock.", phone: "World clocks tab and Clock card." },
  { id: "notes" as const, label: "Sticky notes", blurb: "Board plus pin-to-desktop floating windows. Pencil for freehand.", phone: "Notes board. Pencil for freehand." },
  { id: "finance" as const, label: "Finance", blurb: "Watcher, tape, cash books, backup." },
  { id: "quotes" as const, label: "Quotes", blurb: "Daily lines from public feeds. Random shuffles the live set." },
  { id: "news" as const, label: "Feed", blurb: "Your interests, daily digest, summary, stories, and Topics." },
  { id: "system" as const, label: "System", blurb: "Live CPU, memory, disk, uptime, and battery monitor." },
];

const DESK: { kind: WidgetKind; need?: "finance" | "news" | "quotes" | "weather" | "clock" | "system" }[] = [
  { kind: "weather", need: "weather" },
  { kind: "calendar" },
  { kind: "clock", need: "clock" },
  { kind: "quote", need: "quotes" },
  { kind: "finance", need: "finance" },
  { kind: "news", need: "news" },
  { kind: "system", need: "system" },
];

type OptionsGroup = "all" | "general" | "workspace" | "features" | "data";
const OPT_GROUPS: { id: OptionsGroup; label: string }[] = [
  { id: "all", label: "All" },
  { id: "general", label: "General" },
  { id: "workspace", label: "Workspace" },
  { id: "features", label: "Features" },
  { id: "data", label: "Data" },
];
const JUMP: { id: string; label: string; group: Exclude<OptionsGroup, "all"> }[] = [
  { id: "opt-appearance", label: "Appearance", group: "general" },
  { id: "opt-profile", label: "Profile", group: "general" },
  { id: "opt-startup", label: "Startup", group: "general" },
  { id: "opt-dash", label: "Dashboard", group: "workspace" },
  { id: "opt-widgets", label: "Widgets", group: "workspace" },
  { id: "opt-desk", label: "Desk", group: "workspace" },
  { id: "opt-modules", label: "Modules", group: "workspace" },
  { id: "opt-calendar", label: "Calendar", group: "features" },
  { id: "opt-clock", label: "Clock", group: "features" },
  { id: "opt-clocks", label: "World clocks", group: "features" },
  { id: "opt-notes", label: "Notes", group: "features" },
  { id: "opt-markets", label: "Markets", group: "features" },
  { id: "opt-news", label: "Feed", group: "features" },
  { id: "opt-keys", label: "Shortcuts", group: "data" },
  { id: "opt-storage", label: "Storage", group: "data" },
  { id: "opt-data", label: "Data", group: "data" },
];


/** Options › Calendar with Google Calendar off (Card 235): Calendars + Import calendar rows only. */
function CalendarsOptionsCard() {
  const [open, setOpen] = useState(false);
  const file = useRef<HTMLInputElement | null>(null);
  const events = useAtrium((s) => s.events);
  const icsSources = useCalAccounts((s) => s.icsSources);
  const sources = icsSourcesWithLegacy(events, icsSources);
  const none = !sources.length;
  const pick = () => file.current?.click();
  return (
    <Card id="opt-calendar" className="scroll-mt-4">
      <CardHeader>
        <CardTitle data-focus-home="" tabIndex={-1}>Calendar</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <input
          ref={file}
          type="file"
          accept=".ics,text/calendar"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void importCalendarFile(f);
            e.target.value = "";
          }}
        />
        <div className="flex min-h-11 items-center justify-between gap-4">
          <span className="min-w-0">
            <span className="block text-sm font-medium">Calendars</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">{calendarsSummary(sources, fmtTime)}</span>
          </span>
          {none ? (
            <Button className="h-11" onClick={pick}>
              Import calendar…
            </Button>
          ) : (
            <Button variant="outline" className="h-11" onClick={() => setOpen(true)}>
              Manage
            </Button>
          )}
        </div>
        {none ? null : (
          <div className="flex min-h-11 items-center justify-between gap-4">
            <span className="min-w-0">
              <span className="block text-sm font-medium">Import calendar</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">.ics file</span>
            </span>
            <Button variant="outline" className="h-11" onClick={pick}>
              Import calendar…
            </Button>
          </div>
        )}
        <CalendarAccountsSheet open={open} onOpenChange={setOpen} />
      </CardContent>
    </Card>
  );
}

/** Options › Calendar › Calendar accounts (Card 164): opens the same sheet as the Calendar toolbar. */
function CalendarOptionsCard() {
  if (!features.googleCalendar) return <CalendarsOptionsCard />;
  return <GoogleCalendarOptionsCard />;
}

function GoogleCalendarOptionsCard() {
  const [open, setOpen] = useState(false);
  const newEventsTo = useCalAccounts((s) => s.newEventsTo);
  const email = useCalAccounts((s) => s.email);
  const canEdit = useCalAccounts((s) => s.canEdit);
  const banner = useCalAccounts((s) => s.banner);
  const lastSync = useCalAccounts((s) => s.lastSync);
  const syncing = useCalAccounts((s) => s.syncing);
  const g = googleStatusRow({ email, canEdit, banner, lastSync }, fmtTime);
  return (
    <Card id="opt-calendar" className="scroll-mt-4">
      <CardHeader>
        <CardTitle data-focus-home="" tabIndex={-1}>Calendar</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2" role="group" aria-label="Google status">
          <span className="flex min-w-0 items-start gap-2">
            <span aria-hidden className={cn("mt-1.5 size-2 shrink-0 rounded-full", g.tone === "ok" ? "bg-foreground" : g.tone === "bad" ? "bg-destructive" : "bg-muted-foreground")} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-medium">{g.title}</span>
              <span className="mt-0.5 block text-xs text-muted-foreground">{g.sub}</span>
            </span>
          </span>
          <span className="flex gap-2">
            {email && g.tone !== "bad" ? (
              <Button variant="outline" className="h-11" disabled={syncing} onClick={() => void syncNow()}>
                {syncing ? "Syncing…" : "Sync now"}
              </Button>
            ) : null}
            <Button variant="outline" className="h-11" onClick={() => setOpen(true)}>
              Manage
            </Button>
          </span>
        </div>
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <span className="min-w-0">
            <label htmlFor="opt-new-events" className="block text-sm font-medium">New events go to</label>
            <span className="mt-0.5 block text-xs text-muted-foreground">You can change it for each event.{newEventsTo === "google" && !(email && canEdit) ? " Until Google is connected, they stay in Atrium only." : ""}</span>
          </span>
          <select id="opt-new-events" className={cn(FIELD_SELECT, "sm:w-64")} value={newEventsTo} onChange={(e) => setNewEventsTo(e.target.value === "local" ? "local" : "google")}>
            <option value="google">{email ? `${email} · Google` : "Google main calendar"}</option>
            <option value="local">Atrium only</option>
          </select>
        </div>
        <div className="flex min-h-11 items-center justify-between gap-4">
          <span className="min-w-0">
            <span className="block text-sm font-medium">Calendar accounts</span>
            <span className="mt-0.5 block text-xs text-muted-foreground">Google, secret iCal addresses and imported ICS files.</span>
          </span>
          <Button variant="outline" className="h-11" onClick={() => setOpen(true)}>
            Open
          </Button>
        </div>
        <CalendarAccountsSheet open={open} onOpenChange={setOpen} />
      </CardContent>
    </Card>
  );
}

function WorldClocksCard() {
  const setView = useAtrium((s) => s.setView);
  const modules = useAtrium((s) => s.modules);
  const toggleModule = useAtrium((s) => s.toggleModule);
  return (
    <Card id="opt-clocks" className="scroll-mt-4">
      <CardHeader>
        <CardTitle>World clocks</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">Zones are managed on the Clock tab.</p>
        <button
          type="button"
          className="flex min-h-[52px] w-full items-center justify-between gap-3 rounded-xl border border-border bg-background px-3 py-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          aria-label="Manage in Clock tab"
          onClick={() => {
            if (modules.clock === false) toggleModule("clock");
            setView("clock");
          }}
        >
          <span className="min-w-0">
            <p className="text-sm font-medium">Manage in Clock tab</p>
            <p className="mt-0.5 text-xs text-muted-foreground">Add, remove, reorder cities · 12/24h</p>
          </span>
          <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </CardContent>
    </Card>
  );
}

function ProfileFields({ profile, setProfile }: { profile: Profile; setProfile: (p: Partial<Profile>) => void }) {
  const setView = useAtrium((s) => s.setView);
  const quoteCcy = useAtrium((s) => s.quoteCcy);
  const setQuoteCcy = useAtrium((s) => s.setQuoteCcy);
  const [name, setName] = useState(profile.name);
  const [lat, setLat] = useState(profile.lat == null ? "" : String(profile.lat));
  const [lon, setLon] = useState(profile.lon == null ? "" : String(profile.lon));
  const [locating, setLocating] = useState(false);

  useEffect(() => {
    setName(profile.name);
    setLat(profile.lat == null ? "" : String(profile.lat));
    setLon(profile.lon == null ? "" : String(profile.lon));
  }, [profile.name, profile.lat, profile.lon]);

  async function pinMyLocation() {
    setLocating(true);
    try {
      const found = await locateMe();
      if (!found) {
        toast(locationBlockedCopy());
        return;
      }
      const cityName = found.hit.city || profile.city;
      setLat(String(found.hit.lat));
      setLon(String(found.hit.lon));
      setProfile({ lat: found.hit.lat, lon: found.hit.lon, city: cityName });
      toast(
        cityName
          ? found.via === "gps"
            ? `Weather pin: ${cityName}`
            : `Weather pin: ${cityName} (network)`
          : "Weather pin updated",
      );
    } finally {
      setLocating(false);
    }
  }

  const pinned = hasWeatherPin(profile);
  const pin = pinned ? mapsPin(profile.lat!, profile.lon!) : null;
  const ns = (profile.lat ?? 0) >= 0 ? "N" : "S";
  const ew = (profile.lon ?? 0) >= 0 ? "E" : "W";
  const coord = pinned
    ? `${Math.abs(profile.lat!).toFixed(4)}° ${ns}  ${Math.abs(profile.lon!).toFixed(4)}° ${ew}`
    : "No pin yet";

  return (
    <CardContent className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1">
        <Label htmlFor="opt-name">Name</Label>
        <Input
          id="opt-name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={(e) => setProfile({ name: e.target.value.trim() })}
          placeholder="Your name"
        />
      </div>
      <div className="space-y-1 sm:col-span-2">
        <p className="text-xs uppercase tracking-[0.06em] text-muted-foreground">Clock</p>
        <select
          aria-label="Clock timezone"
          className={cn(FIELD_SELECT, "mt-2")}
          value={profile.tz || regionOf(profile.region).tz}
          onChange={(e) => {
            const tz = e.target.value;
            const hit = DESK_REGIONS.find((r) => r.tz === tz);
            setProfile({ tz, locale: hit?.locale || profile.locale });
            toast(`Clock: ${clockZones().find((z) => z.id === tz)?.label ?? tz}`);
          }}
        >
          {clockZones().map((z) => (
            <option key={z.id} value={z.id}>
              {z.label}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">Calendar and weather hours follow this clock. Changing it does not hide any market.</p>
      </div>
      <div className="space-y-1">
        <p className="text-xs uppercase tracking-[0.06em] text-muted-foreground">Tape currency</p>
        <select
          aria-label="Tape currency"
          className={cn(FIELD_SELECT, "mt-2")}
          value={quoteCcy}
          onChange={(e) => {
            const ccy = e.target.value as (typeof QUOTE_CCY)[number];
            setQuoteCcy(ccy);
            toast(`Tape currency: ${ccy}`);
          }}
        >
          {QUOTE_CCY.map((c) => (
            <option key={c} value={c}>
              {c} · {CCY_META[c].name}
            </option>
          ))}
        </select>
        <p className="text-xs text-muted-foreground">Last prices on Markets. Cash books keep the currency you set on each account.</p>
      </div>
      <div className="space-y-1 sm:col-span-2">
        <p className="text-xs uppercase tracking-[0.06em] text-muted-foreground">Markets on All</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {DESK_REGIONS.map((r) => {
            const on = normalizeMarkets(profile.markets, profile.region).includes(r.id);
            return (
              <Chip
                key={r.id}
                active={on}
                onClick={() => {
                  const markets = toggleMarket(profile.markets ?? [profile.region], r.id);
                  setProfile({ markets });
                  toast(on && markets.length === 1 ? "Keep at least one market" : on ? `Hidden ${r.name}` : `Showing ${r.name}`);
                }}
              >
                {r.name}
              </Chip>
            );
          })}
        </div>
        <p className="text-xs text-muted-foreground">
          Turn on Vietnam, the US, or any book together. The watcher can also hold a name from a market that is off — search Add and pin it.
        </p>
      </div>
      <div className="space-y-1">
        <Label htmlFor="opt-city">City or ZIP</Label>
        <PlaceField
          id="opt-city"
          country={profile.region}
          placeholder={regionOf(profile.region).cityHint}
          pinned={profile.city}
          onPick={(hit) => {
            setLat(String(hit.lat));
            setLon(String(hit.lon));
            setProfile({ city: hit.city, lat: hit.lat, lon: hit.lon });
            toast(`Weather pin: ${hit.city}`);
          }}
          onClear={() => {
            setLat("");
            setLon("");
            setProfile({ city: "", lat: null, lon: null });
            toast("Weather pin cleared");
          }}
        />
        <p className="text-xs text-muted-foreground">
          Type a city or ZIP — suggestions appear as you type. The Weather tab is the main place for this pin.
        </p>
      </div>
      <div className="sm:col-span-2 rounded-xl bg-muted p-5">
        <p className="text-xs uppercase tracking-[0.08em] text-muted-foreground">Weather pin</p>
        <p className="mt-1 font-display text-2xl tracking-tight">{profile.city.trim() || "No place pinned"}</p>
        <Tooltip>
          <TooltipTrigger asChild>
            <p className="mt-1 font-mono text-xs tabular-nums text-muted-foreground">{coord}</p>
          </TooltipTrigger>
          <TooltipContent>Used for local weather — not shared</TooltipContent>
        </Tooltip>
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button type="button" variant="outline" onClick={() => void pinMyLocation()} disabled={locating}>
                <LocateFixed className="size-4" />
                {locating ? "Locating…" : "Use my location"}
              </Button>
            </TooltipTrigger>
            <TooltipContent>GPS first, then network if the browser blocks it</TooltipContent>
          </Tooltip>
          {pin ? (
            <a
              href={pin.href}
              target="_blank"
              rel="noopener noreferrer"
              onClick={onExternalAnchorClick}
              className="inline-flex min-h-11 items-center text-xs text-muted-foreground hover:text-foreground"
            >
              Open pin in Maps
            </a>
          ) : null}
          <Button type="button" variant="outline" onClick={() => setView("weather")}>
            Open Weather
          </Button>
        </div>
        <p className="mt-3 text-xs text-muted-foreground">
          Same pin as the Weather tab. Lat / lon stay on this device.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <Label htmlFor="opt-lat">Latitude</Label>
            <Input
              id="opt-lat"
              value={lat}
              onChange={(e) => setLat(e.target.value)}
              onBlur={(e) => {
                const raw = e.target.value.trim();
                if (!raw) {
                  setProfile({ lat: null });
                  setLat("");
                  return;
                }
                const n = Number(raw);
                if (Number.isFinite(n) && n >= -90 && n <= 90) setProfile({ lat: n });
                else {
                  if (Number.isFinite(n)) toast("Latitude must be between -90 and 90");
                  setLat(profile.lat == null ? "" : String(profile.lat));
                }
              }}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="opt-lon">Longitude</Label>
            <Input
              id="opt-lon"
              value={lon}
              onChange={(e) => setLon(e.target.value)}
              onBlur={(e) => {
                const raw = e.target.value.trim();
                if (!raw) {
                  setProfile({ lon: null });
                  setLon("");
                  return;
                }
                const n = Number(raw);
                if (Number.isFinite(n) && n >= -180 && n <= 180) setProfile({ lon: n });
                else {
                  if (Number.isFinite(n)) toast("Longitude must be between -180 and 180");
                  setLon(profile.lon == null ? "" : String(profile.lon));
                }
              }}
            />
          </div>
        </div>
      </div>
    </CardContent>
  );
}

export function OptionsView() {
  const floats = useFloatsAllowed();
  const {
    modules,
    toggleModule,
    profile,
    setProfile,
    reset,
    wipeProfile,
    setView,
    windows,
    openWindow,
    closeWindow,
    closeAllWindows,
    notes,
    notesLayout,
    setNotesLayout,
    dashPrefs,
    setWidgetOpt,
    feeds,
    setFeedPack,
    feedPrefs,
    updateFeed,
    dashOrder,
    dashHidden,
    toggleDashCard,
    setDashOrder,
    resetDash,
    marketPrefs,
    setMarketPrefs,
  } = useAtrium(
    useShallow((s) => ({
      modules: s.modules,
      toggleModule: s.toggleModule,
      profile: s.profile,
      setProfile: s.setProfile,
      reset: s.reset,
      wipeProfile: s.wipeProfile,
      setView: s.setView,
      windows: s.windows,
      openWindow: s.openWindow,
      closeWindow: s.closeWindow,
      closeAllWindows: s.closeAllWindows,
      notes: s.notes,
      notesLayout: s.notesLayout,
      setNotesLayout: s.setNotesLayout,
      dashPrefs: s.dashPrefs,
      setWidgetOpt: s.setWidgetOpt,
      feeds: s.feeds,
      setFeedPack: s.setFeedPack,
      feedPrefs: s.feedPrefs,
      updateFeed: s.updateFeed,
      dashOrder: s.dashOrder,
      dashHidden: s.dashHidden,
      toggleDashCard: s.toggleDashCard,
      setDashOrder: s.setDashOrder,
      resetDash: s.resetDash,
      marketPrefs: s.marketPrefs,
      setMarketPrefs: s.setMarketPrefs,
    })),
  );
  const pinned = notes.filter((n) => n.pinned).length;
  const modHint = useModHint();
  const profileFile = useRef<HTMLInputElement>(null);
  const [wipeOpen, setWipeOpen] = useState(false);
  const [confirmSample, setConfirmSample] = useState(false);
  const [defaultBackupDir, setDefaultBackupDir] = useState<string | null>(null);
  const [startup, setStartup] = useState<StartupState>({ supported: false, enabled: false, minimized: false });
  const [group, setGroup] = useState<OptionsGroup>("all");
  const canNativeBackup = nativeWindows();
  const canWebPicker =
    !isTauri() &&
    !isMobileApp() &&
    typeof window !== "undefined" &&
    typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === "function";

  useEffect(() => {
    if (!canNativeBackup) return;
    void getBackupDefaultDir().then(setDefaultBackupDir);
    void getWindowsStartup().then(setStartup);
  }, [canNativeBackup]);

  async function updateStartup(enabled: boolean, minimized: boolean) {
    try {
      const next = await setWindowsStartup(enabled, minimized);
      setStartup(next);
      toast(
        next.enabled
          ? next.minimized
            ? "Starts with Windows (minimized to tray)"
            : "Starts with Windows"
          : "Removed from Windows startup",
      );
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not update Windows startup.");
    }
  }

  useEffect(() => {
    const jump = (id: string | null) => {
      if (!id) return;
      setGroup("all");
      requestAnimationFrame(() => {
        document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    };
    jump(takeOptionsSection());
    const onJump = (e: Event) => {
      const id = (e as CustomEvent<string>).detail || takeOptionsSection();
      jump(id);
    };
    window.addEventListener(OPTIONS_SECTION_EVENT, onJump);
    return () => window.removeEventListener(OPTIONS_SECTION_EVENT, onJump);
  }, []);

  async function backupProfile() {
    try {
      const res = await saveProfileBackup({ dir: profile.backupDir, prompt: profile.backupPrompt });
      if (!res.saved) return;
      toast(res.path ? `Saved to ${res.path}` : "Profile file downloaded");
    } catch (err) {
      toast(err instanceof Error ? err.message : "Could not save backup file.");
    }
  }

  async function restoreProfileRaw(raw: string) {
    try {
      const backup = parseProfileBackup(raw);
      await closeAllNativeFloats();
      restoreProfileBackup(backup);
      await flushStateFile();
      toast("Profile restored — reloading");
      window.setTimeout(() => window.location.reload(), 200);
    } catch (err) {
      toast(isQuotaError(err) ? QUOTA_NOTE : err instanceof Error ? err.message : "Could not open that file.");
    }
  }

  async function openProfileFile(file: File) {
    await restoreProfileRaw(await file.text());
  }

  async function onRestoreClick() {
    if (canNativeBackup) {
      const raw = await pickProfileBackupFile(profile.backupDir || defaultBackupDir || undefined);
      if (raw !== null) await restoreProfileRaw(raw);
      return;
    }
    profileFile.current?.click();
  }

  async function confirmWipe() {
    await closeAllNativeFloats();
    await clearRefresh();
    wipeAtriumStorage();
    wipeProfile();
    await flushStateFile();
    setWipeOpen(false);
    toast("Desk wiped — start fresh");
    window.setTimeout(() => window.location.reload(), 200);
  }

  function jump(id: string) {
    const existing = document.getElementById(id);
    if (existing) {
      existing.scrollIntoView({ behavior: "smooth", block: "start" });
      return;
    }
    setGroup("all");
    requestAnimationFrame(() => {
      document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  }
  const notesOpts = widgetOpts(dashPrefs, "notes");
  const showGroup = (g: Exclude<OptionsGroup, "all">) => group === "all" || group === g;

  return (
    <div className="max-w-2xl space-y-4">
      <div>
        <h2 className="font-display text-2xl font-medium tracking-tight">Options</h2>
        <p className="text-xs text-muted-foreground">{APP_LABEL}</p>
      </div>
      <div className="sticky top-0 z-10 -mx-1 space-y-2 border-b border-border/60 bg-background/95 px-1 pb-2.5 pt-1 backdrop-blur">
        <div role="tablist" aria-label="Options categories" className="inline-flex flex-wrap gap-1 rounded-full bg-muted p-0.5">
          {OPT_GROUPS.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={group === g.id}
              onClick={() => setGroup(g.id)}
              className={
                group === g.id
                  ? "min-h-8 rounded-full bg-background px-3 text-xs font-medium text-foreground shadow-xs"
                  : "min-h-8 rounded-full px-3 text-xs text-muted-foreground hover:text-foreground"
              }
            >
              {g.label}
            </button>
          ))}
        </div>
        <nav className="flex flex-wrap gap-1.5" aria-label="Jump to section">
          {JUMP.filter(
            (s) =>
              (group === "all" || s.group === group) &&
              (s.id !== "opt-news" || modules.news) &&
              (s.id !== "opt-markets" || modules.finance) &&
              (s.id !== "opt-notes" || modules.notes !== false) &&
              (s.id !== "opt-desk" || floats) &&
              (s.id !== "opt-startup" || startup.supported),
          ).map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => jump(s.id)}
              className="min-h-8 rounded-full border border-border/80 bg-card px-2.5 text-[11px] text-muted-foreground hover:text-foreground"
            >
              {s.label}
            </button>
          ))}
        </nav>
      </div>

      {showGroup("general") ? (
        <section className="space-y-4" aria-label="General options">
          <h3 className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">General</h3>
      <Card id="opt-appearance" className="scroll-mt-4">
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
        </CardHeader>
        <CardContent>
          <AppearancePicker />
          <p className="mt-3 text-xs text-muted-foreground">
            Surfaces stay solid — no glass. The sun and moon in the header swap with the theme.
          </p>
        </CardContent>
      </Card>
      <Card id="opt-profile" className="scroll-mt-4">
        <CardHeader>
          <CardTitle>Profile</CardTitle>
        </CardHeader>
        <ProfileFields profile={profile} setProfile={setProfile} />
        <CardContent className="space-y-3 border-t border-border pt-4">
          <p className="text-sm text-muted-foreground">
            Backup is the whole desk — profile, notes, calendar, books, and feeds. Delete wipes this
            device so you can start with a blank desk and add everything yourself.
          </p>
          {canNativeBackup ? (
            <div className="space-y-3 rounded-xl bg-muted/60 p-4">
              <div className="space-y-1">
                <p className="text-xs uppercase tracking-[0.06em] text-muted-foreground">Backup destination</p>
                <p className="break-all font-mono text-xs text-foreground">
                  {profile.backupDir || defaultBackupDir || "Downloads"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="outline"
                  onClick={async () => {
                    const picked = await pickBackupFolder(profile.backupDir || defaultBackupDir || undefined);
                    if (!picked) return;
                    setProfile({ backupDir: picked });
                    toast("Backup folder updated");
                  }}
                >
                  Choose folder…
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!(profile.backupDir || defaultBackupDir)}
                  onClick={async () => {
                    const dir = profile.backupDir || defaultBackupDir || "";
                    const ok = await openBackupFolder(dir);
                    if (!ok) toast("Could not open backup folder");
                  }}
                >
                  Open folder
                </Button>
                {profile.backupDir ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                      setProfile({ backupDir: "" });
                      toast("Using default backup folder");
                    }}
                  >
                    Use default
                  </Button>
                ) : null}
              </div>
              <OptionsSwitchRow
                title="Ask where to save each time"
                hint="Off saves directly into the folder above in one click. On opens Save As."
              >
                <Switch
                  checked={profile.backupPrompt === true}
                  onCheckedChange={(v) => setProfile({ backupPrompt: v })}
                  aria-label="Ask where to save each time"
                />
              </OptionsSwitchRow>
            </div>
          ) : canWebPicker ? (
            <div className="rounded-xl bg-muted/60 p-4">
              <OptionsSwitchRow
                title="Ask where to save each time"
                hint="On opens your browser's folder picker. Off downloads straight to Downloads."
              >
                <Switch
                  checked={profile.backupPrompt === true}
                  onCheckedChange={(v) => setProfile({ backupPrompt: v })}
                  aria-label="Ask where to save each time"
                />
              </OptionsSwitchRow>
            </div>
          ) : (
            <p className="text-xs text-muted-foreground">
              {isMobileApp()
                ? "Profile backups download to your device's Downloads folder."
                : "Profile backups download to your browser's Downloads folder."}
            </p>
          )}
          <input
            ref={profileFile}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void openProfileFile(file);
            }}
          />
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => void backupProfile()}>
              Backup profile
            </Button>
            <Button variant="outline" onClick={() => void onRestoreClick()}>
              Restore profile
            </Button>
            <Button variant="outline" className="text-destructive hover:text-destructive" onClick={() => setWipeOpen(true)}>
              Delete profile
            </Button>
          </div>
        </CardContent>
      </Card>
      {startup.supported ? (
        <Card id="opt-startup" className="scroll-mt-4">
          <CardHeader>
            <CardTitle>Startup</CardTitle>
          </CardHeader>
          <CardContent className="space-y-1">
            <OptionsSwitchRow
              title="Start with Windows"
              hint="Launch Atrium automatically when you sign in to Windows."
            >
              <Switch
                checked={startup.enabled}
                onCheckedChange={(v) => void updateStartup(v, v ? startup.minimized : false)}
                aria-label="Start with Windows"
              />
            </OptionsSwitchRow>
            {startup.enabled ? (
              <OptionsSwitchRow
                title="Start minimized to tray"
                hint="Keep the main window hidden in the system tray at login while desktop widgets stay active."
              >
                <Switch
                  checked={startup.minimized}
                  onCheckedChange={(v) => void updateStartup(true, v)}
                  aria-label="Start minimized to tray"
                />
              </OptionsSwitchRow>
            ) : null}
          </CardContent>
        </Card>
      ) : null}
        </section>
      ) : null}

      {showGroup("workspace") ? (
        <section className="space-y-4 border-t border-border/50 pt-5" aria-label="Workspace options">
          <h3 className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Workspace</h3>
      <Card id="opt-dash" className="scroll-mt-4">
        <CardHeader>
          <CardTitle>Dashboard</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Unlock the dashboard lock to drag cards, or step them here. Reset restores the factory order and widths.
          </p>
          {normalizeDash(dashOrder).map((id, i, list) => {
            const shown = dashVisible(list, modules, dashHidden).includes(id);
            return (
              <div key={id} className="flex items-center justify-between gap-2 border-b border-border py-1 last:border-0">
                <p id={`opt-dash-${id}`} className="text-sm">{DASH_LABEL[id]}</p>
                <div className="flex items-center gap-1">
                  <Switch
                    checked={shown}
                    onCheckedChange={() => toggleDashCard(id)}
                    aria-labelledby={`opt-dash-${id}`}
                  />
                  <button
                    type="button"
                    className="inline-flex size-11 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground disabled:opacity-30"
                    aria-label={`Move ${DASH_LABEL[id]} up`}
                    disabled={i === 0}
                    onClick={() => setDashOrder(shiftDash(list, id as DashCard, -1))}
                  >
                    <ChevronUp className="size-4" />
                  </button>
                  <button
                    type="button"
                    className="inline-flex size-11 items-center justify-center rounded-sm text-muted-foreground hover:text-foreground disabled:opacity-30"
                    aria-label={`Move ${DASH_LABEL[id]} down`}
                    disabled={i === list.length - 1}
                    onClick={() => setDashOrder(shiftDash(list, id as DashCard, 1))}
                  >
                    <ChevronDown className="size-4" />
                  </button>
                </div>
              </div>
            );
          })}
          <Button variant="outline" onClick={() => resetDash()}>
            Reset dashboard
          </Button>
        </CardContent>
      </Card>
      <WidgetsOptionsCard />
      {floats ? (
      <Card id="opt-desk" className="scroll-mt-4">
        <CardHeader>
          <CardTitle>Floating desk</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-sm text-muted-foreground">
            Pop widgets out like sticky notes — calendar, weather, markets, feed. Nothing floats until you pin a note or open one from this list or the desk menu. Drag the bar at the top, resize any corner, Esc to dock.
          </p>
          {DESK.filter((d) => {
            if (!d.need) return true;
            if (d.need === "weather" || d.need === "clock" || d.need === "quotes" || d.need === "system") return modules[d.need] !== false;
            return Boolean(modules[d.need]);
          }).map((d) => {
            const win = windows.find((w) => w.kind === d.kind);
            return (
              <div key={d.kind} className="flex items-center justify-between border-b border-border py-3 last:border-0">
                <p className="text-sm">{WIDGET_LABEL[d.kind]}</p>
                <Button
                  variant={win ? "secondary" : "outline"}
                  size="sm"
                  onClick={() => (win ? closeWindow(win.id) : openWindow(d.kind))}
                >
                  {win ? "Close" : "Float"}
                </Button>
              </div>
            );
          })}
          <p className="text-xs text-muted-foreground">
            {pinned} pinned {pinned === 1 ? "note" : "notes"} on the desk.
          </p>
          {windows.length > 0 ? (
            <Button variant="outline" onClick={() => closeAllWindows()}>
              Close all widget windows
            </Button>
          ) : null}
        </CardContent>
      </Card>
      ) : null}
      <Card id="opt-modules" className="scroll-mt-4">
        <CardHeader>
          <CardTitle>Modules</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between border-b border-border py-3">
            <div>
              <p id="opt-module-calendar" className="text-sm">
                Calendar
              </p>
              <p className="text-xs text-muted-foreground">Core — always on</p>
            </div>
            <Switch checked disabled aria-labelledby="opt-module-calendar" />
          </div>
          {OPTIONAL.map((m) => (
            <div key={m.id} className="flex items-center justify-between border-b border-border py-3 last:border-0">
              <div>
                <p id={`opt-module-${m.id}`} className="text-sm">
                  {m.label}
                </p>
                <p className="text-xs text-muted-foreground">{!floats && "phone" in m ? m.phone : m.blurb}</p>
              </div>
              <Switch
                checked={modules[m.id]}
                onCheckedChange={() => toggleModule(m.id)}
                aria-labelledby={`opt-module-${m.id}`}
              />
            </div>
          ))}
        </CardContent>
      </Card>
        </section>
      ) : null}

      {showGroup("features") ? (
        <section className="space-y-4 border-t border-border/50 pt-5" aria-label="Feature options">
          <h3 className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Features</h3>
      <CalendarOptionsCard />
      <ClockOptionsCard />
      <WorldClocksCard />
          {modules.notes !== false ? (
            <Card id="opt-notes" className="scroll-mt-4">
              <CardHeader>
                <CardTitle>Notes</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-sm font-medium">Default view</p>
                    <p className="text-xs text-muted-foreground">Choose how the Notes tab opens.</p>
                  </div>
                  <div className="flex gap-1.5">
                    <Chip active={notesLayout !== "list"} onClick={() => setNotesLayout("board")}>Board</Chip>
                    <Chip active={notesLayout === "list"} onClick={() => setNotesLayout("list")}>List</Chip>
                  </div>
                </div>
                <OptionsSwitchRow
                  title="Dashboard snippets"
                  hint="Show body preview text inside Dashboard sticky note cards."
                >
                  <Switch
                    aria-label="Notes widget: Dashboard snippets"
                    checked={notesOpts.snippets}
                    onCheckedChange={(v) => setWidgetOpt("notes", "snippets", v)}
                  />
                </OptionsSwitchRow>
              </CardContent>
            </Card>
          ) : null}
      {modules.finance ? (
        <Card id="opt-markets" className="scroll-mt-4">
          <CardHeader>
            <CardTitle>Stock tape</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <p className="text-sm text-muted-foreground">
              Auto keeps PSE last on this desk. Yahoo still feeds the PSEi index, global last, sparks, and PE. Yahoo dropped .PS names, so both tapes keep Philippine last here.
            </p>
            <div className="flex flex-wrap gap-2">
              {STOCK_TAPES.map((t) => (
                <Chip
                  key={t.id}
                  active={(marketPrefs.stockTape ?? "auto") === t.id}
                  onClick={() => setMarketPrefs({ stockTape: t.id })}
                >
                  {t.label}
                </Chip>
              ))}
            </div>
            <ul className="space-y-1 text-xs text-muted-foreground">
              {STOCK_TAPES.map((t) => (
                <li key={t.id}>
                  {t.label} — {t.blurb}
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      ) : null}
      {modules.news ? (
        <Card id="opt-news" className="scroll-mt-4">
          <CardHeader>
            <CardTitle>Feed</CardTitle>
            <p className="text-sm text-muted-foreground">
              Layout and digest behaviour for the Feed page. Context-neutral — no fixed topics or tickers.
            </p>
          </CardHeader>
          <CardContent className="space-y-5">
            <div className="space-y-3">
              <p className="text-xs uppercase tracking-[0.08em] text-muted-foreground">Sources</p>
              <p className="text-sm text-muted-foreground">
                Sources stay off until you pick them. A pack turns a slice on — not the whole catalog.
              </p>
              <div className="flex flex-wrap gap-2">
                {sortedFeedPacks().map((p) => {
                  const on = packIsOn(feeds, p.id);
                  return (
                    <Chip key={p.id} active={on} onClick={() => setFeedPack(p.id, !on)}>
                      {p.label}
                    </Chip>
                  );
                })}
              </div>
              <p className="text-xs text-muted-foreground">
                {sortedFeedPacks().map((p) => `${p.label}: ${p.hint}`).join(" · ")}
              </p>
            </div>
            <div className="space-y-1 border-t border-border pt-4">
              <p className="mb-2 text-xs uppercase tracking-[0.08em] text-muted-foreground">Layout</p>
              <OptionsSwitchRow
                title="Sources strip"
                hint="Show the Sources · N control and pack chips on Feed. Off hides the strip; saved sources stay."
              >
                <Switch
                  checked={feedPrefs.showSourcesStrip}
                  onCheckedChange={(v) => updateFeed((p) => ({ ...p, showSourcesStrip: v }))}
                  aria-label="Sources strip"
                />
              </OptionsSwitchRow>
              <OptionsSwitchRow
                title="Summary block"
                hint="Show the counted Summary under the digest hero. Off keeps digest and stories only."
              >
                <Switch
                  checked={feedPrefs.showSummary}
                  onCheckedChange={(v) => updateFeed((p) => ({ ...p, showSummary: v }))}
                  aria-label="Summary block"
                />
              </OptionsSwitchRow>
              <OptionsSwitchRow
                title="Comfortable story density"
                hint="On = roomy story rows. Off = compact list for denser scanning."
              >
                <Switch
                  checked={feedPrefs.comfortableDensity}
                  onCheckedChange={(v) => updateFeed((p) => ({ ...p, comfortableDensity: v }))}
                  aria-label="Comfortable story density"
                />
              </OptionsSwitchRow>
            </div>
            <div className="space-y-1 border-t border-border pt-4">
              <p className="mb-2 text-xs uppercase tracking-[0.08em] text-muted-foreground">Digest</p>
              <DigestFields prefs={feedPrefs} update={updateFeed} />
            </div>
            <div className="space-y-3 border-t border-border pt-4">
              <p className="text-xs uppercase tracking-[0.08em] text-muted-foreground">Curate</p>
              <p className="text-sm text-muted-foreground">
                {feedPrefs.interests.length} interests · {feedPrefs.hub.length} in hub · {feedPrefs.pinned.length} pinned ·{" "}
                {feedPrefs.hidden.length} hidden · {feedPrefs.muted.length} muted
              </p>
              {feedPrefs.hidden.length || feedPrefs.pinned.length || feedPrefs.muted.length ? (
                <Button
                  variant="outline"
                  className="min-h-11"
                  onClick={() => {
                    updateFeed((p) => ({ ...p, hidden: [], pinned: [], muted: [] }));
                    toast("Curate reset");
                  }}
                >
                  Reset pins, hidden, and muted
                </Button>
              ) : null}
            </div>
            <Button variant="outline" className="min-h-11" onClick={() => setView("news")}>
              Open Feed
            </Button>
          </CardContent>
        </Card>
      ) : null}
        </section>
      ) : null}

      {showGroup("data") ? (
        <section className="space-y-4 border-t border-border/50 pt-5" aria-label="Data and system options">
          <h3 className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-muted-foreground">Data &amp; System</h3>
      <Card id="opt-keys" className="scroll-mt-4">
        <CardHeader>
          <CardTitle>Shortcuts</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <div className="flex justify-between gap-4 border-b border-border py-2">
            <span className="text-muted-foreground">Command bar</span>
            <kbd className="rounded-sm bg-muted px-2 py-0.5 font-mono text-xs">{modHint}</kbd>
          </div>
          <div className="flex justify-between gap-4 border-b border-border py-2">
            <span className="text-muted-foreground">Add a sticky</span>
            <span className="font-mono text-xs">note: call the bank</span>
          </div>
          <div className="flex justify-between gap-4 border-b border-border py-2">
            <span className="text-muted-foreground">Log an expense</span>
            <span className="font-mono text-xs">spend 500 Grab</span>
          </div>
          {floats ? (
            <div className="flex justify-between gap-4 border-b border-border py-2">
              <span className="text-muted-foreground">Dock top window</span>
              <kbd className="rounded-sm bg-muted px-2 py-0.5 font-mono text-xs">Esc</kbd>
            </div>
          ) : null}
          <div className="flex justify-between gap-4 py-2">
            <span className="text-muted-foreground">New event</span>
            <span className="font-mono text-xs">Lunch Friday 1pm</span>
          </div>
        </CardContent>
      </Card>
      <DeskStorage />
      <Card id="opt-data" className="scroll-mt-4">
        <CardHeader>
          <CardTitle>Calendar & data</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm text-muted-foreground">
          {features.googleCalendar ? (
            <p>
              Atrium stays on this device. Add calendars by importing an .ics file or pasting a private secret
              address (.ics) under Calendar › Accounts. Works with Fantastical, Outlook, Apple, and other apps that speak iCal.
              Connected calendar accounts can also sync when signed in on this session.
            </p>
          ) : (
            <p>Atrium stays on this device. Add calendars by importing an .ics file or pasting a private secret address under Calendar › Calendars.</p>
          )}
          <p>
            Cash books keep their own JSON on the Cash tab. Profile backup above saves the whole desk.
          </p>
          {confirmSample ? (
            <ConfirmRow
              subject="your desk"
              verb="Replace"
              detail="Replaces current events, notes, and books with sample items."
              triggerId="load-sample-desk"
              onCancel={() => setConfirmSample(false)}
              onConfirm={() => {
                reset();
                setConfirmSample(false);
                toast("Sample desk loaded");
              }}
            />
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => setView("finance")}>
                Cash books backup
              </Button>
              <Button variant="outline" data-confirm-trigger="load-sample-desk" onClick={() => setConfirmSample(true)}>
                Load sample desk
              </Button>
            </div>
          )}
        </CardContent>
      </Card>
        </section>
      ) : null}

      <Dialog open={wipeOpen} onOpenChange={setWipeOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete this profile?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Clears name, notes, calendar, books, watchlist, and feeds on this device. Backup first if
            you want it back. This cannot be undone.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => void confirmWipe()}>
              Wipe and start fresh
            </Button>
            <Button variant="outline" onClick={() => setWipeOpen(false)}>
              Cancel
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}
