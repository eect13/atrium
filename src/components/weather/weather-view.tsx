"use client";

import { useState } from "react";
import { MapPin } from "lucide-react";
import { useShallow } from "zustand/react/shallow";
import { FloatBtn } from "@/components/floats/desk-chrome";
import { WeatherBoard, WeatherPin } from "@/components/weather/weather-panel";
import { useAtrium } from "@/lib/state/store";
import { widgetOpts } from "@/lib/state/widget-prefs";
import { regionOf } from "@/lib/core/region";
import { hasWeatherPin } from "@/lib/weather/weather";
import { cn } from "@/lib/core/utils";

export function WeatherView() {
  const { profile, unit, setWidgetOpt } = useAtrium(
    useShallow((s) => ({
      profile: s.profile,
      unit: widgetOpts(s.dashPrefs, "weather").tempUnit,
      setWidgetOpt: s.setWidgetOpt,
    })),
  );
  const pinned = hasWeatherPin(profile);
  const [editingPlace, setEditingPlace] = useState(false);
  const showPinPanel = !pinned || editingPlace;

  return (
    <div className="mx-auto max-w-4xl">
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="min-w-0">
          <h2 className="font-display text-2xl font-medium tracking-tight">Weather</h2>
          <p className="text-xs text-muted-foreground">
            {profile.city.trim() || regionOf(profile.region).name}
          </p>
        </div>
        <div className="grow" />
        <div
          role="group"
          aria-label="Temperature unit"
          className="inline-flex items-center rounded-full bg-muted/70 p-0.5 font-mono text-[11px]"
        >
          {(["c", "f"] as const).map((u) => (
            <button
              key={u}
              type="button"
              aria-pressed={unit === u}
              className={cn(
                "rounded-full px-2.5 py-1 uppercase transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                unit === u ? "bg-foreground font-medium text-background" : "text-muted-foreground hover:text-foreground",
              )}
              onClick={() => setWidgetOpt("weather", "tempUnit", u)}
            >
              °{u.toUpperCase()}
            </button>
          ))}
        </div>
        {pinned ? (
          <button
            type="button"
            aria-expanded={showPinPanel}
            className={cn(
              "inline-flex min-h-9 items-center gap-1.5 rounded-full px-3 font-mono text-[11px] uppercase tracking-[0.06em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              showPinPanel ? "bg-foreground text-background" : "bg-muted/70 text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
            onClick={() => setEditingPlace((v) => !v)}
          >
            <MapPin className="size-3.5" aria-hidden />
            {showPinPanel ? "Done" : "Location"}
          </button>
        ) : null}
        <FloatBtn kind="weather" />
      </div>

      {showPinPanel ? (
        <div className="widget-glass mb-5 max-w-lg rounded-2xl p-4">
          <WeatherPin onPinned={() => setEditingPlace(false)} />
          <p className="mt-2 text-xs text-muted-foreground">
            City or ZIP. 10001 is New York even on a Philippines desk.
          </p>
        </div>
      ) : null}

      <WeatherBoard />
    </div>
  );
}
