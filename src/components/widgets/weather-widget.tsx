"use client";

import { useEffect, useState } from "react";
import { deskZone } from "@/lib/core/format";
import { useAtrium } from "@/lib/state/store";
import { widgetLook, widgetOpts } from "@/lib/state/widget-prefs";
import { cn } from "@/lib/core/utils";
import { WeatherGlance, useWeather } from "@/components/weather/weather-panel";
import { hasWeatherPin } from "@/lib/weather/weather";
import { openInAtrium } from "@/lib/desktop/open-in-atrium";

export function WeatherBody() {
  const profile = useAtrium((s) => s.profile);
  const dashPrefs = useAtrium((s) => s.dashPrefs);
  const dashRow = useAtrium((s) => s.dashRow);
  const setView = useAtrium((s) => s.setView);
  const setWidgetOpt = useAtrium((s) => s.setWidgetOpt);
  const opts = widgetOpts(dashPrefs, "weather");
  const compact = widgetLook(dashPrefs).compact;
  const tallCard = (dashRow.weather ?? (compact ? 1 : 2)) === 2;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const dayOf = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
    let t: ReturnType<typeof setInterval> | null = null;
    const sync = () => {
      const next = new Date();
      setNow((prev) => (dayOf(prev) === dayOf(next) ? prev : next));
    };
    const stop = () => {
      if (t !== null) {
        clearInterval(t);
        t = null;
      }
    };
    const start = () => {
      stop();
      sync();
      t = setInterval(sync, 5 * 60_000);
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
  }, []);
  const z = deskZone();
  const weather = useWeather();
  const pinned = hasWeatherPin(profile);
  const centered = opts.align === "center";
  const autoCenter = opts.align === "auto";
  const headerTz = weather.data?.timezone || profile.tz?.trim() || z.tz;
  const cityLabel = profile.city.trim() || headerTz.split("/").pop()?.replace(/_/g, " ") || "";
  const shortCity = cityLabel.split(",")[0]?.trim() || cityLabel;
  let dateLabel: string;
  try {
    dateLabel = now.toLocaleDateString(z.locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: headerTz,
    });
  } catch {
    dateLabel = now.toLocaleDateString(z.locale, {
      weekday: "short",
      month: "short",
      day: "numeric",
      timeZone: z.tz,
    });
  }
  return (
    <div className="@container flex h-full min-h-0 flex-col">
      <div className={cn("flex min-h-0 flex-col", pinned ? "my-auto @[220px]:my-0" : "flex-1")}>
        {pinned ? (
          <div
            className={cn(
              "flex shrink-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground",
              compact ? "mb-1.5" : "mb-2.5",
              centered && "justify-center text-center",
              autoCenter && "justify-center text-center @[220px]:justify-start @[220px]:text-left",
              !centered && !autoCenter && "justify-start",
            )}
          >
            {profile.city.trim() ? (
              <button
                type="button"
                data-no-drag
                title={cityLabel}
                className="truncate font-medium uppercase text-foreground/90 transition-colors hover:text-foreground hover:underline"
                onClick={() => void openInAtrium("weather", setView)}
              >
                {shortCity}
              </button>
            ) : (
              <span title={cityLabel} className="truncate font-medium uppercase text-foreground/90">{shortCity}</span>
            )}
            <span aria-hidden className="opacity-45">·</span>
            <span className="shrink-0">{dateLabel}</span>
          </div>
        ) : null}
        <WeatherGlance
          hours={compact ? 4 : 6}
          days={compact ? 4 : 7}
          showDetails={opts.details}
          showHourly={opts.hourly && (!compact || tallCard)}
          showDays={opts.forecast && (!compact || tallCard)}
          unit={opts.tempUnit}
          accent={opts.accentDots !== false}
          onToggleUnit={() => setWidgetOpt("weather", "tempUnit", opts.tempUnit === "f" ? "c" : "f")}
          align={opts.align}
          compact={compact}
        />
      </div>
    </div>
  );
}

