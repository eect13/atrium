"use client";

import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { useAtrium } from "@/lib/state/store";
import {
  cityFromTz,
  clockChangeLabel,
  clockGreeting,
  clockList,
  differentCivilDay,
  formatOffsetVsLocal,
  formatZoneDate,
  formatZoneTime,
  nextClockChange,
  zoneHMS,
} from "@/lib/clock/clock";
import { widgetLook, widgetOpts } from "@/lib/state/widget-prefs";
import { AnalogClock } from "@/components/clock/analog-clock";
import { cn } from "@/lib/core/utils";
import { openInAtrium } from "@/lib/desktop/open-in-atrium";
import { regionOf } from "@/lib/core/region";

const CLOCK_ROWS_MAX = 6;

export function ClockBody({ preview = false }: { preview?: boolean }) {
  const profile = useAtrium((s) => s.profile);
  const clockPrefs = useAtrium((s) => s.clockPrefs);
  const updateClock = useAtrium((s) => s.updateClock);
  const setWidgetOpt = useAtrium((s) => s.setWidgetOpt);
  const dashPrefs = useAtrium((s) => s.dashPrefs);
  const setView = useAtrium((s) => s.setView);
  const opts = widgetOpts(dashPrefs, "clock");
  const look = widgetLook(dashPrefs);
  const analog = look.clockStyle === "analog";
  const seconds = opts.seconds && !preview;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    let timeout: ReturnType<typeof setTimeout> | null = null;
    let interval: ReturnType<typeof setInterval> | null = null;
    const stop = () => {
      if (timeout !== null) {
        clearTimeout(timeout);
        timeout = null;
      }
      if (interval !== null) {
        clearInterval(interval);
        interval = null;
      }
    };
    const start = () => {
      stop();
      setNow(new Date());
      if (seconds) {
        interval = setInterval(() => setNow(new Date()), 1000);
        return;
      }
      // Align to the exact minute boundary so the clock flips at :00 in lockstep with DeskClock.
      const msToNextMin = 60_000 - (Date.now() % 60_000) + 25;
      timeout = setTimeout(() => {
        setNow(new Date());
        interval = setInterval(() => setNow(new Date()), 60_000);
      }, msToNextMin);
    };
    const onVis = () => {
      if (document.visibilityState === "hidden") stop();
      else start();
    };
    if (document.visibilityState !== "hidden") start();
    document.addEventListener("visibilitychange", onVis);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [seconds]);
  const primary = profile.tz?.trim() || regionOf(profile.region).tz;
  const zones = clockList(primary, clockPrefs);
  const hour24 = clockPrefs.hour24;
  const locale = profile.locale;
  const main = zones[0]!;
  const rest = zones.slice(1);
  const shown = rest.slice(0, CLOCK_ROWS_MAX);
  const hidden = rest.length - shown.length;
  const change = (z: string) => {
    if (!opts.changes) return null;
    const c = nextClockChange(z, now);
    return c ? clockChangeLabel(c, z, locale) : null;
  };
  const mainChange = change(main);
  const clockOnly = Boolean(opts.clockOnly);
  const hasWorldList = !clockOnly && shown.length > 0;
  const centerAll = clockOnly || opts.align === "center";
  const smartCenter = !clockOnly && opts.align === "auto";
  if (clockOnly) {
    return (
      <div className="@container flex h-full min-h-0 flex-col items-center justify-center text-center">
        <div className="flex max-h-full w-full min-h-0 -translate-y-1.5 items-center justify-center">
          {analog ? (
            <button
              type="button"
              data-no-drag
              title={seconds ? "Click to hide second hand" : "Click to show second hand"}
              aria-label={`${formatZoneTime(now, main, { hour24, seconds, locale })}. Click to toggle second hand`}
              className={cn(
                "flex aspect-square h-full w-auto items-center justify-center rounded-full transition-transform hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                look.compact ? "max-h-28 max-w-[116px] @[300px]:max-h-32" : "max-h-40 max-w-[168px] @[300px]:max-h-44",
              )}
              onClick={() => setWidgetOpt("clock", "seconds", !opts.seconds)}
            >
              <AnalogClock
                {...zoneHMS(now, main)}
                seconds={seconds}
                label={formatZoneTime(now, main, { hour24: true, locale })}
                className="size-full"
              />
            </button>
          ) : (
            <button
              type="button"
              data-no-drag
              title={`Click to switch to ${hour24 ? "12-hour" : "24-hour"} clock`}
              aria-label={`${formatZoneTime(now, main, { hour24, seconds, locale })}. Click to toggle 12 or 24 hour format`}
              className={cn(
                "max-w-full truncate rounded-md font-sans font-medium leading-none tabular-nums tracking-tight transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                seconds
                  ? look.compact
                    ? "text-[28px] @[220px]:text-[34px] @[320px]:text-[44px]"
                    : "text-[34px] @[220px]:text-[44px] @[320px]:text-[56px] @[420px]:text-[68px]"
                  : look.compact
                    ? "text-[34px] @[220px]:text-[44px] @[320px]:text-[56px]"
                    : "text-[44px] @[220px]:text-[60px] @[320px]:text-[72px] @[420px]:text-[84px]",
              )}
              onClick={() => updateClock((p) => ({ ...p, hour24: !p.hour24 }))}
            >
              {formatZoneTime(now, main, { hour24, seconds, locale })}
            </button>
          )}
        </div>
      </div>
    );
  }
  return (
    // Card 204 ladder (container width): S <220 compact · M 220–419 balanced (never clips) · L ≥420 adds cities.
    <div
      className={cn(
        "@container flex h-full min-h-0 flex-col",
        centerAll
          ? "items-center text-center"
          : smartCenter
            ? cn("items-center text-center", hasWorldList && "@[420px]:items-stretch @[420px]:justify-between @[420px]:text-left")
            : "justify-between",
      )}
    >
      <div
        className={cn(
          "flex flex-col",
          centerAll
            ? "my-auto -translate-y-1.5 items-center"
            : smartCenter
              ? cn("my-auto -translate-y-1.5 items-center", hasWorldList && "@[420px]:my-0 @[420px]:translate-y-0 @[420px]:items-start")
              : "items-start",
        )}
      >
        <div
          className={cn(
            "flex flex-col gap-1.5",
            centerAll ? "items-center" : smartCenter ? cn("items-center", hasWorldList && "@[420px]:items-start") : "items-start",
            analog && !centerAll && "items-center @[260px]:flex-row @[260px]:gap-3.5 @[260px]:text-left",
          )}
        >
          {analog ? (
            <button
              type="button"
              data-no-drag
              title={seconds ? "Click to hide second hand" : "Click to show second hand"}
              aria-label={`${formatZoneTime(now, main, { hour24, seconds, locale })}. Click to toggle second hand`}
              className="shrink-0 rounded-full transition-transform hover:scale-[1.02] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              onClick={() => setWidgetOpt("clock", "seconds", !opts.seconds)}
            >
              <AnalogClock
                {...zoneHMS(now, main)}
                seconds={seconds}
                label={formatZoneTime(now, main, { hour24: true, locale })}
                className={cn("size-20 shrink-0", look.compact ? "@[420px]:size-28" : "@[240px]:size-24 @[360px]:size-28")}
              />
            </button>
          ) : (
            <button
              type="button"
              data-no-drag
              title={`Click to switch to ${hour24 ? "12-hour" : "24-hour"} clock`}
              aria-label={`${formatZoneTime(now, main, { hour24, seconds, locale })}. Click to toggle 12 or 24 hour format`}
              className={cn(
                "max-w-full truncate rounded-md font-sans font-medium leading-none tabular-nums tracking-tight transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                seconds
                  ? look.compact
                    ? "text-[30px] @[360px]:text-[44px] @[420px]:text-[56px]"
                    : "text-[30px] @[220px]:text-[38px] @[320px]:text-[48px] @[420px]:text-[60px]"
                  : look.compact
                    ? "text-[38px] @[340px]:text-[54px] @[420px]:text-[76px]"
                    : "text-[38px] @[220px]:text-[52px] @[340px]:text-[64px] @[420px]:text-[76px]",
              )}
              onClick={() => updateClock((p) => ({ ...p, hour24: !p.hour24 }))}
            >
              {formatZoneTime(now, main, { hour24, seconds, locale })}
            </button>
          )}
          <div className={cn("min-w-0", analog && "flex flex-col items-center @[260px]:items-start")}>
            {!preview && profile.name.trim() ? (
              <p className="truncate text-[11px] leading-snug text-muted-foreground/75">
                {clockGreeting(now, main)}, {profile.name.trim()}
              </p>
            ) : null}
            <p className="min-w-0 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
              <span className="block truncate">{preview ? formatZoneDate(now, main, locale) : `${formatZoneDate(now, main, locale)} · ${cityFromTz(main)}`}</span>
            </p>
            {analog ? (
              <button
                type="button"
                data-no-drag
                title={`Click to switch to ${hour24 ? "12-hour" : "24-hour"} clock`}
                className="mt-0.5 block font-sans text-sm font-medium tabular-nums tracking-tight text-foreground hover:opacity-80"
                onClick={() => updateClock((p) => ({ ...p, hour24: !p.hour24 }))}
              >
                {formatZoneTime(now, main, { hour24, seconds, locale })}
              </button>
            ) : null}
          </div>
        </div>
        {mainChange ? (
          <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
            {mainChange}
          </p>
        ) : null}
      </div>
      {shown.length ? (
        <ul className={cn("hidden w-full divide-y divide-border/45 border-t border-border/45 text-left @[420px]:block", look.compact ? "mt-2" : "mt-3")} aria-label="World clocks">
          {shown.map((z) => {
            const ch = change(z);
            return (
              <li key={z} className={look.compact ? "py-1" : "py-2"}>
                <div className={cn("flex items-center justify-between gap-3", look.compact ? "min-h-7" : "min-h-9")}>
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium">{cityFromTz(z)}</span>
                    <span className="block font-mono text-[11px] tabular-nums text-muted-foreground">
                      {formatOffsetVsLocal(now, z, main)}
                      {differentCivilDay(now, z, main) ? ` · ${now.toLocaleDateString(locale || "en-GB", { timeZone: z, weekday: "short" })}` : ""}
                      {ch ? <span className="text-foreground"> · {ch}</span> : null}
                    </span>
                  </span>
                  <span className={cn("whitespace-nowrap font-sans font-medium tabular-nums tracking-tight", look.compact ? "text-[16px]" : "text-[20px]")}>{formatZoneTime(now, z, { hour24, locale })}</span>
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {opts.helper ? (
        <button
          type="button"
          className="mt-1 inline-flex min-h-11 items-center gap-1.5 rounded-sm px-1 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-card"
          onClick={() => {
            void openInAtrium("clock", setView);
          }}
        >
          {!rest.length ? "Add cities in Clock tab" : hidden > 0 ? `+${hidden} more in Clock tab` : "Edit in Clock tab"}
          <ArrowUpRight className="size-3.5" aria-hidden />
        </button>
      ) : hidden > 0 ? (
        <p className="mt-1 text-xs text-muted-foreground">+{hidden} more</p>
      ) : null}
    </div>
  );
}

