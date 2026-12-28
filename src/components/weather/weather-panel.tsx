"use client";

import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Cloud,
  CloudDrizzle,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  CloudMoon,
  Droplets,
  Gauge,
  LocateFixed,
  Moon,
  Sun,
  Sunrise,
  Sunset,
  Wind,
} from "lucide-react";
import { toast } from "sonner";
import { PlaceField } from "@/components/weather/place-field";
import { Skeleton } from "@/components/ui/skeleton";
import { deskZone, manilaAt } from "@/lib/core/format";
import { locateMe, locationBlockedCopy } from "@/lib/weather/locate";
import { rainSoon } from "@/lib/weather/rain";
import { regionOf } from "@/lib/core/region";
import { writeLocal } from "@/lib/state/quota";
import { useAtrium } from "@/lib/state/store";
import {
  clearWeatherCache,
  fetchWeather,
  hasWeatherPin,
  wmo,
  aqiBand,
  solarDay,
  sunClock,
  uvBand,
  type WeatherPayload,
  type WmoKind,
} from "@/lib/weather/weather";
import { approxTzForLon, isValidWeatherData, nowInZone, sliceForecastHours } from "@/lib/weather/weather-meta";
import { cn } from "@/lib/core/utils";
import { widgetOpts } from "@/lib/state/widget-prefs";
import { onExternalAnchorClick } from "@/lib/core/http";
import { openInAtrium } from "@/lib/desktop/open-in-atrium";

const WMO_ICON: Record<WmoKind, typeof Sun> = {
  sun: Sun,
  partly: CloudSun,
  cloud: Cloud,
  fog: CloudFog,
  drizzle: CloudDrizzle,
  rain: CloudRain,
  snow: CloudSnow,
  storm: CloudLightning,
};

function skyIcon(kind: WmoKind, night = false): typeof Sun {
  if (night && kind === "sun") return Moon;
  if (night && kind === "partly") return CloudMoon;
  return WMO_ICON[kind];
}

/** Restrained Apple Weather / Mercury atmospheric sky icon & ambient wash palette. */
function skyIconClass(kind: WmoKind, accent = true, night = false): string {
  if (!accent) return "text-muted-foreground";
  if (night && (kind === "sun" || kind === "partly")) {
    return "text-indigo-500 dark:text-indigo-200";
  }
  switch (kind) {
    case "sun":
      return "text-amber-500 dark:text-amber-300";
    case "partly":
      return "text-amber-500/90 dark:text-amber-200";
    case "rain":
    case "drizzle":
      return "text-sky-500 dark:text-sky-300";
    case "storm":
      return "text-indigo-500 dark:text-indigo-300";
    case "snow":
      return "text-sky-400 dark:text-sky-200";
    default:
      return "text-slate-500 dark:text-slate-300";
  }
}

export function skyAmbientWash(kind: WmoKind, night = false): string {
  if (night && (kind === "sun" || kind === "partly")) {
    return "radial-gradient(ellipse 80% 65% at 88% -8%, rgb(129 140 248 / 0.13), transparent 68%)";
  }
  switch (kind) {
    case "sun":
      return "radial-gradient(ellipse 80% 65% at 88% -8%, rgb(251 191 36 / 0.14), transparent 68%)";
    case "partly":
      return "radial-gradient(ellipse 80% 65% at 88% -8%, rgb(251 191 36 / 0.10), rgb(148 163 184 / 0.05) 45%, transparent 72%)";
    case "rain":
    case "drizzle":
      return "radial-gradient(ellipse 80% 65% at 88% -8%, rgb(56 189 248 / 0.14), transparent 68%)";
    case "storm":
      return "radial-gradient(ellipse 80% 65% at 88% -8%, rgb(129 140 248 / 0.15), transparent 68%)";
    case "snow":
      return "radial-gradient(ellipse 80% 65% at 88% -8%, rgb(186 230 253 / 0.13), transparent 68%)";
    default:
      return "radial-gradient(ellipse 80% 65% at 88% -8%, rgb(148 163 184 / 0.11), transparent 68%)";
  }
}

/** Subtle atmospheric sky wash placed on the outer Weather card glass (never inside scroll container). */
export function WeatherCardWash() {
  const weather = useWeather();
  const profile = useAtrium((s) => s.profile);
  const accent = useAtrium((s) => s.dashPrefs.widgets.weather?.accentDots !== false);
  const code = weather.data?.current?.weather_code;
  if (!accent || code == null) return null;
  const sky = wmo(code);
  const weatherTz = weather.data?.timezone || (typeof profile.lon === "number" ? approxTzForLon(profile.lon) : deskZone().tz);
  const { hour } = nowInZone(weatherTz);
  const isNight = hour < 6 || hour >= 18;
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-500"
      style={{ background: skyAmbientWash(sky.kind, isNight) }}
    />
  );
}

/** Smooth Apple Weather / Mercury warm-to-cool thermal range bar. */
function TempRangeBar({
  lo,
  hi,
  minLo,
  maxHi,
  accent = true,
  height = "h-1.5",
}: {
  lo: number;
  hi: number;
  minLo: number;
  maxHi: number;
  accent?: boolean;
  height?: string;
}) {
  const span = Math.max(1, maxHi - minLo);
  const leftPct = Math.max(0, Math.min(92, ((lo - minLo) / span) * 100));
  const widthPct = Math.max(10, Math.min(100 - leftPct, ((hi - lo) / span) * 100));
  return (
    <div className={`relative ${height} flex-1 overflow-hidden rounded-full bg-foreground/[0.08]`} aria-hidden>
      <div
        className={accent ? "absolute inset-y-0 rounded-full" : "absolute inset-y-0 rounded-full bg-foreground/65"}
        style={{
          left: `${leftPct}%`,
          width: `${widthPct}%`,
          ...(accent
            ? {
                backgroundImage: "linear-gradient(90deg, #60a5fa 0%, #38bdf8 28%, #fbbf24 68%, #f97316 100%)",
                backgroundSize: `${Math.max(100, (100 / Math.max(10, widthPct)) * 100)}% 100%`,
                backgroundPosition: `${Math.min(100, Math.max(0, leftPct))}% 0%`,
              }
            : {}),
        }}
      />
    </div>
  );
}

const WEATHER_SNAP = "atrium.weather.snap.13";

function hourLabel(hour: number) {
  const ap = hour >= 12 ? "pm" : "am";
  return `${hour % 12 || 12}${ap}`;
}

export function convertTemp(c: number, unit: "c" | "f"): number {
  return Math.round(unit === "f" ? (c * 9) / 5 + 32 : c);
}

function readSnap<T>(key: string): T | undefined {
  if (typeof localStorage === "undefined") return undefined;
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
}

function writeSnap(key: string, value: unknown) {
  writeLocal(key, JSON.stringify(value));
}

function readMatchingSnap(lat: number, lon: number): WeatherPayload | undefined {
  const snap = readSnap<{ lat: number; lon: number; data: WeatherPayload }>(WEATHER_SNAP);
  if (!snap || !isValidWeatherData(snap.data)) return undefined;
  if (Math.abs(snap.lat - lat) > 0.05 || Math.abs(snap.lon - lon) > 0.05) return undefined;
  return snap.data;
}

export function useWeather() {
  const profile = useAtrium((s) => s.profile);
  const pinned = hasWeatherPin(profile);
  const lat = pinned ? Number(profile.lat) : Number.NaN;
  const lon = pinned ? Number(profile.lon) : Number.NaN;
  return useQuery({
    queryKey: ["weather", lat, lon, "auto"],
    queryFn: async () => {
      const data = await fetchWeather({ data: { lat, lon, tz: "auto" } });
      if (!isValidWeatherData(data)) {
        throw new Error("Weather unavailable");
      }
      writeSnap(WEATHER_SNAP, { lat, lon, data });
      return data;
    },
    staleTime: 30 * 60_000,
    gcTime: 60 * 60_000,
    retry: 1,
    initialData: () => (pinned ? readMatchingSnap(lat, lon) : undefined),
    initialDataUpdatedAt: 0,
    enabled: pinned,
  });
}

export function WeatherPin({ onPinned }: { onPinned?: () => void } = {}) {
  const profile = useAtrium((s) => s.profile);
  const setProfile = useAtrium((s) => s.setProfile);
  const [locating, setLocating] = useState(false);

  function applyPin(hit: { city: string; lat: number; lon: number }) {
    setProfile({ city: hit.city, lat: hit.lat, lon: hit.lon });
    toast(`Weather pin: ${hit.city}`);
    onPinned?.();
  }

  async function pinMyLocation() {
    setLocating(true);
    try {
      const found = await locateMe();
      if (!found) {
        toast(locationBlockedCopy());
        return;
      }
      const city = found.hit.city || profile.city;
      setProfile({ lat: found.hit.lat, lon: found.hit.lon, city });
      toast(
        city
          ? found.via === "gps"
            ? `Weather pin: ${city}`
            : `Weather pin: ${city} (network)`
          : "Weather pin updated",
      );
      onPinned?.();
    } finally {
      setLocating(false);
    }
  }

  return (
    <div className="space-y-2">
      <PlaceField
        country={profile.region}
        placeholder={regionOf(profile.region).cityHint}
        pinned={profile.city}
        onPick={applyPin}
        onClear={() => {
          setProfile({ city: "", lat: null, lon: null });
          toast("Weather pin cleared");
        }}
      />
      <button
        type="button"
        className="inline-flex min-h-11 items-center gap-2 text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline disabled:opacity-60"
        onClick={() => void pinMyLocation()}
        disabled={locating}
      >
        <LocateFixed className="size-4" />
        {locating ? "Locating…" : "Use my location"}
      </button>
    </div>
  );
}

function HoursStrip({
  hours,
  unit = "c",
  accent = true,
}: {
  hours: { t: string; temp: number; rain?: number; mm?: number }[];
  unit?: "c" | "f";
  accent?: boolean;
}) {
  if (!hours.length) return null;
  return (
    <div className="grid grid-flow-col auto-cols-fr gap-1 overflow-x-auto border-y border-border/45 py-2">
      {hours.map((h, idx) => (
        <div
          key={h.t}
          className={cn(
            "min-w-10 rounded-lg px-1 py-1.5 text-center transition-colors",
            idx === 0 ? "bg-foreground/[0.06]" : "hover:bg-foreground/[0.03]",
          )}
        >
          <span
            className={cn(
              "block font-mono text-[10px] uppercase tracking-[0.06em]",
              idx === 0 ? "font-medium text-foreground/90" : "text-muted-foreground",
            )}
          >
            {idx === 0 ? "Now" : hourLabel(Number(h.t.slice(11, 13)))}
          </span>
          <strong className="mt-1 block font-mono text-xs font-medium text-foreground tabular-nums">
            {convertTemp(h.temp, unit)}°
          </strong>
          {h.rain != null && h.rain > 0 ? (
            <span
              className={cn(
                "mt-0.5 block font-mono text-[10px] tabular-nums",
                accent ? "text-sky-500 dark:text-sky-300" : "text-muted-foreground",
              )}
            >
              {h.rain}%
            </span>
          ) : h.mm != null && h.mm > 0 ? (
            <span
              className={cn(
                "mt-0.5 block font-mono text-[10px] tabular-nums",
                accent ? "text-sky-500 dark:text-sky-300" : "text-muted-foreground",
              )}
            >
              {h.mm.toFixed(1)}mm
            </span>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function DaysStrip({
  daily,
  fallback,
  count,
  unit = "c",
  accent = true,
  compact = false,
}: {
  daily: NonNullable<WeatherPayload["daily"]>;
  fallback: number;
  count: number;
  unit?: "c" | "f";
  accent?: boolean;
  compact?: boolean;
}) {
  const days = daily.time
    .slice(0, count)
    .map((t, i) => {
      const rawHi = daily.temperature_2m_max[i];
      if (typeof rawHi !== "number" || !Number.isFinite(rawHi)) return null;
      const rawLo = daily.temperature_2m_min?.[i];
      const hi = convertTemp(rawHi, unit);
      const lo = convertTemp(typeof rawLo === "number" && Number.isFinite(rawLo) ? rawLo : rawHi, unit);
      return { t, i, hi, lo };
    })
    .filter((d): d is { t: string; i: number; hi: number; lo: number } => d !== null);
  if (!days.length) return null;
  const minLo = Math.min(...days.map((d) => d.lo));
  const maxHi = Math.max(...days.map((d) => d.hi));

  return (
    <div className="divide-y divide-border/45">
      {days.map(({ t, i, hi, lo }) => {
        const daySky = wmo(daily.weather_code?.[i] ?? fallback);
        const DayIcon = WMO_ICON[daySky.kind];
        return (
          <div key={t} className={cn("flex items-center gap-2.5 text-xs", compact ? "py-1" : "py-1.5")}>
            <span className={cn("w-11 shrink-0 font-mono text-[11px] uppercase", i === 0 ? "font-medium text-foreground" : "text-muted-foreground")}>
              {i === 0
                ? "Today"
                : manilaAt(t, 12).toLocaleDateString(deskZone().locale, {
                    weekday: "short",
                    timeZone: deskZone().tz,
                  })}
            </span>
            <DayIcon className={cn("size-3.5 shrink-0", skyIconClass(daySky.kind, accent))} aria-hidden />
            <span className="w-7 shrink-0 text-right font-mono text-[11px] tabular-nums text-muted-foreground">{lo}°</span>
            <TempRangeBar lo={lo} hi={hi} minLo={minLo} maxHi={maxHi} accent={accent} height="h-1" />
            <strong className="w-7 shrink-0 text-right font-mono text-[11px] font-medium tabular-nums text-foreground">{hi}°</strong>
          </div>
        );
      })}
    </div>
  );
}

/** Glanceable forecast — no ZIP / locate. Those live on the Weather tab. */
export function WeatherGlance({
  hours: hourCount = 6,
  days = 5,
  prompt = true,
  showDetails = true,
  showHourly = true,
  showDays = true,
  unit = "c",
  accent = true,
  onToggleUnit,
  align = "auto",
  compact = false,
}: {
  hours?: number;
  days?: number;
  prompt?: boolean;
  showDetails?: boolean;
  showHourly?: boolean;
  showDays?: boolean;
  unit?: "c" | "f";
  accent?: boolean;
  onToggleUnit?: () => void;
  align?: "auto" | "left" | "center";
  compact?: boolean;
}) {
  const profile = useAtrium((s) => s.profile);
  const setProfile = useAtrium((s) => s.setProfile);
  const setView = useAtrium((s) => s.setView);
  const [locating, setLocating] = useState(false);
  const weather = useWeather();
  const hasPin = hasWeatherPin(profile);

  async function pinMyLocation() {
    setLocating(true);
    try {
      const found = await locateMe();
      if (!found) {
        toast(locationBlockedCopy());
        return;
      }
      const city = found.hit.city || profile.city;
      setProfile({ lat: found.hit.lat, lon: found.hit.lon, city });
      toast(
        city
          ? found.via === "gps"
            ? `Weather pin: ${city}`
            : `Weather pin: ${city} (network)`
          : "Weather pin updated",
      );
    } finally {
      setLocating(false);
    }
  }

  if (!hasPin) {
    if (!prompt) return null;
    return (
      <div
        className={cn(
          "flex h-full min-h-24 flex-col justify-center gap-2",
          align === "left" ? "items-start text-left" : "items-center text-center",
        )}
      >
        <p className="text-sm text-muted-foreground">No place pinned yet.</p>
        <div
          className={cn(
            "flex flex-wrap items-center gap-x-4 gap-y-1",
            align === "left" ? "justify-start" : "justify-center",
          )}
        >
          <button
            type="button"
            data-no-drag
            className="inline-flex min-h-11 items-center gap-1.5 text-sm text-foreground underline-offset-2 hover:underline disabled:opacity-60"
            onClick={() => void pinMyLocation()}
            disabled={locating}
          >
            <LocateFixed className="size-3.5" aria-hidden />
            {locating ? "Locating…" : "Use my location"}
          </button>
          <button
            type="button"
            data-no-drag
            className="min-h-11 text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            onClick={() => void openInAtrium("weather", setView)}
          >
            Pin a city or ZIP
          </button>
        </div>
      </div>
    );
  }

  if (weather.isPending && !weather.data) {
    return (
      <div aria-busy aria-live="polite">
        <div className="flex items-center gap-3">
          <Skeleton className="size-10 rounded-md" />
          <div className="min-w-0 flex-1">
            <Skeleton className="h-9 w-16" />
            <Skeleton className="mt-2 h-3 w-40" />
          </div>
        </div>
        <div className="mt-4 flex gap-1">
          {Array.from({ length: Math.min(hourCount, 6) }, (_, i) => (
            <Skeleton key={i} className="h-16 flex-1 rounded-md" />
          ))}
        </div>
      </div>
    );
  }

  const payload = weather.data;
  const hasCachedData = isValidWeatherData(payload);
  if (!hasCachedData || !payload?.current || !payload.daily) {
    return (
      <div
        className={cn(
          "flex h-full min-h-24 flex-col justify-center gap-2",
          align === "left" ? "items-start text-left" : "items-center text-center",
        )}
      >
        <p className="text-sm text-muted-foreground">Weather unavailable.</p>
        <div
          className={cn(
            "flex flex-wrap items-center gap-3",
            align === "left" ? "justify-start" : "justify-center",
          )}
        >
          <button
            type="button"
            className="min-h-11 text-sm underline"
            onClick={() => {
              clearWeatherCache();
              void weather.refetch();
            }}
          >
            Retry
          </button>
          <button
            type="button"
            className="min-h-11 text-sm text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
            onClick={() => void openInAtrium("weather", setView)}
          >
            Change pin
          </button>
        </div>
      </div>
    );
  }

  const daily = payload.daily;
  const current = payload.current;
  const sky = wmo(current.weather_code);
  const weatherTz = payload.timezone || (typeof profile.lon === "number" ? approxTzForLon(profile.lon) : deskZone().tz);
  const { dateKey: nowKey, hour: nowHour } = nowInZone(weatherTz);
  const isNight = nowHour < 6 || nowHour >= 18;
  const Icon = skyIcon(sky.kind, isNight);
  const hours = sliceForecastHours(payload.hourly, hourCount, nowKey, nowHour);
  const rainLine = rainSoon(hours);
  const todayHi = daily.temperature_2m_max?.[0] != null ? convertTemp(daily.temperature_2m_max[0], unit) : null;
  const todayLo = daily.temperature_2m_min?.[0] != null ? convertTemp(daily.temperature_2m_min[0], unit) : null;
  const todayRain = daily.precipitation_probability_max?.[0];

  const centered = align === "center";
  const autoCenter = align === "auto";
  const cachedOffline = weather.isError && hasCachedData;

  return (
    <div className={cn("@container flex flex-col", compact ? "gap-2" : "gap-3.5")}>
      <div
        className={
          centered
            ? "flex flex-col items-center gap-2 text-center"
            : autoCenter
              ? "flex flex-col items-center gap-2 text-center @[220px]:flex-row @[220px]:items-center @[220px]:justify-between @[220px]:gap-3 @[220px]:text-left"
              : "flex items-center justify-between gap-3"
        }
      >
        <div
          className={
            centered
              ? "flex flex-col items-center gap-1"
              : autoCenter
                ? "flex flex-col items-center gap-1 @[220px]:flex-row @[220px]:items-center @[220px]:gap-3"
                : "flex items-center gap-3"
          }
        >
          <button
            type="button"
            data-no-drag
            title={`Click to switch to °${unit === "c" ? "F" : "C"}`}
            aria-label={`${convertTemp(current.temperature_2m, unit)} degrees ${unit === "c" ? "Celsius" : "Fahrenheit"}. Click to toggle unit`}
            className={cn(
              "inline-flex items-baseline gap-0.5 rounded-md pr-1 font-medium leading-none tracking-tighter tabular-nums transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
              compact ? "text-[34px] @[240px]:text-[40px]" : "text-[44px] @[240px]:text-[52px]",
            )}
            onClick={onToggleUnit}
          >
            <span>{convertTemp(current.temperature_2m, unit)}°</span>
            <span className="font-mono text-xs font-normal uppercase leading-none text-muted-foreground">{unit.toUpperCase()}</span>
          </button>
          <div className="min-w-0">
            <p
              className={cn(
                "flex items-center gap-1.5 truncate text-[13px] font-medium leading-tight text-foreground",
                centered && "justify-center",
                autoCenter && "justify-center @[220px]:justify-start",
              )}
            >
              <span className="truncate">{sky.label}</span>
              {cachedOffline ? (
                <span
                  title="Offline — showing cached forecast"
                  aria-label="Showing cached forecast"
                  className="size-1.5 shrink-0 rounded-full bg-amber-400"
                />
              ) : null}
            </p>
            {todayHi != null && todayLo != null ? (
              <p className="mt-0.5 font-mono text-[11px] tabular-nums text-muted-foreground">
                H:{todayHi}° · L:{todayLo}°
              </p>
            ) : null}
            {rainLine ? (
              <p className={cn("mt-0.5 truncate text-xs", accent ? "text-sky-500 dark:text-sky-300" : "text-muted-foreground")}>
                {rainLine}
              </p>
            ) : null}
          </div>
        </div>
        <Icon className={cn("size-9 shrink-0 @[240px]:size-10", skyIconClass(sky.kind, accent, isNight))} strokeWidth={1.6} aria-hidden />
      </div>
      {showDetails ? (
        <div className="hidden grid-cols-2 gap-1.5 text-center text-xs @[220px]:grid @[260px]:grid-cols-4">
          <div className={cn("rounded-xl bg-foreground/[0.04]", compact ? "px-1.5 py-1" : "px-2 py-2")}>
            <span className="block font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">Feels</span>
            <span className="mt-0.5 block font-mono text-xs font-medium tabular-nums text-foreground">
              {convertTemp(current.apparent_temperature ?? current.temperature_2m, unit)}°
            </span>
          </div>
          <div className={cn("rounded-xl bg-foreground/[0.04]", compact ? "px-1.5 py-1" : "px-2 py-2")}>
            <span className="block font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">Wind</span>
            <span className="mt-0.5 block font-mono text-xs font-medium tabular-nums text-foreground">
              {Math.round(current.wind_speed_10m)}
              <span className="text-[10px] text-muted-foreground"> km/h</span>
            </span>
          </div>
          <div className={cn("rounded-xl bg-foreground/[0.04]", compact ? "px-1.5 py-1" : "px-2 py-2")}>
            <span className="block font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">Hum</span>
            <span className="mt-0.5 block font-mono text-xs font-medium tabular-nums text-foreground">
              {current.relative_humidity_2m != null ? `${Math.round(current.relative_humidity_2m)}%` : "—"}
            </span>
          </div>
          <div className={cn("rounded-xl bg-foreground/[0.04]", compact ? "px-1.5 py-1" : "px-2 py-2")}>
            <span className="block font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">Rain</span>
            <span
              className={cn(
                "mt-0.5 block font-mono text-xs font-medium tabular-nums",
                todayRain != null && todayRain > 0 && accent ? "text-sky-500 dark:text-sky-300" : "text-foreground",
              )}
            >
              {todayRain != null ? `${Math.round(todayRain)}%` : "—"}
            </span>
          </div>
        </div>
      ) : null}
      {showHourly ? (
        <div className="hidden @[220px]:block">
          <HoursStrip hours={hours} unit={unit} accent={accent} />
        </div>
      ) : null}
      {showDays ? (
        <div className="hidden @[240px]:block">
          <DaysStrip daily={daily} fallback={current.weather_code} count={days} unit={unit} accent={accent} compact={compact} />
        </div>
      ) : null}
    </div>
  );
}

function Stat({
  label,
  value,
  hint,
  icon: Icon,
  barPct,
  barClass,
}: {
  label: string;
  value: string;
  hint?: string;
  icon: typeof Sun;
  barPct?: number;
  barClass?: string;
}) {
  return (
    <div className="widget-glass flex flex-col justify-between rounded-2xl px-4 py-3.5">
      <p className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
        <Icon className="size-3.5 shrink-0" aria-hidden />
        {label}
      </p>
      <p className="mt-2 font-display text-2xl font-medium tabular-nums leading-tight text-foreground">{value}</p>
      {barPct != null ? (
        <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-foreground/[0.08]" aria-hidden>
          <div className={cn("h-full rounded-full", barClass ?? "bg-foreground/60")} style={{ width: `${Math.max(6, Math.min(100, barPct))}%` }} />
        </div>
      ) : null}
      {hint ? <p className="mt-1 text-xs text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** Atmospheric Minimalist Weather Board (Apple Weather / Mercury inspired) — Hero first, hourly rail, 7-day range bars & glass Bento stats. */
export function WeatherBoard() {
  const profile = useAtrium((s) => s.profile);
  const dashPrefs = useAtrium((s) => s.dashPrefs);
  const setWidgetOpt = useAtrium((s) => s.setWidgetOpt);
  const opts = widgetOpts(dashPrefs, "weather");
  const unit = opts.tempUnit;
  const accent = opts.accentDots !== false;
  const weather = useWeather();
  const hasPin = hasWeatherPin(profile);

  if (!hasPin) return null;

  if (weather.isPending && !weather.data) {
    return (
      <div aria-busy aria-live="polite" className="space-y-4">
        <Skeleton className="h-40 w-full rounded-2xl" />
        <Skeleton className="h-24 w-full rounded-2xl" />
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {Array.from({ length: 8 }, (_, i) => (
            <Skeleton key={i} className="h-24 rounded-2xl" />
          ))}
        </div>
      </div>
    );
  }

  const payload = weather.data;
  const hasCachedData = isValidWeatherData(payload);
  if (!hasCachedData || !payload?.current || !payload.daily) {
    return (
      <div className="widget-glass space-y-2 rounded-2xl p-5">
        <p className="text-sm text-muted-foreground">Weather unavailable.</p>
        <button
          type="button"
          className="min-h-11 text-sm underline"
          onClick={() => {
            clearWeatherCache();
            void weather.refetch();
          }}
        >
          Retry
        </button>
      </div>
    );
  }

  const daily = payload.daily;
  const current = payload.current;
  const sky = wmo(current.weather_code);
  const z = deskZone();
  const weatherTz = payload.timezone || (typeof profile.lon === "number" ? approxTzForLon(profile.lon) : z.tz);
  const { dateKey: nowKey, hour: nowHour } = nowInZone(weatherTz);
  const isNight = nowHour < 6 || nowHour >= 18;
  const Icon = skyIcon(sky.kind, isNight);
  const hours = sliceForecastHours(payload.hourly, 12, nowKey, nowHour);
  const rainLine = rainSoon(hours);
  const uvNow = hours[0]?.uv ?? current.uv_index ?? daily.uv_index_max?.[0];
  const uv = uvNow != null ? uvBand(uvNow) : null;
  const aqi = current.us_aqi != null ? aqiBand(current.us_aqi) : null;
  const todayRain = daily.precipitation_probability_max?.[0];
  const todayHi = convertTemp(daily.temperature_2m_max[0] ?? current.temperature_2m, unit);
  const todayLo = convertTemp(daily.temperature_2m_min[0] ?? current.temperature_2m, unit);
  const sun =
    daily.sunrise?.[0] && daily.sunset?.[0]
      ? { sunrise: daily.sunrise[0], sunset: daily.sunset[0] }
      : typeof profile.lat === "number" && typeof profile.lon === "number"
        ? solarDay(profile.lat, profile.lon, new Date(), weatherTz)
        : { sunrise: daily.sunrise?.[0], sunset: daily.sunset?.[0] };

  const days7 = daily.time
    .slice(0, 7)
    .map((t, i) => {
      const rawHi = daily.temperature_2m_max[i];
      if (typeof rawHi !== "number" || !Number.isFinite(rawHi)) return null;
      const rawLo = daily.temperature_2m_min?.[i];
      const hi = convertTemp(rawHi, unit);
      const lo = convertTemp(typeof rawLo === "number" && Number.isFinite(rawLo) ? rawLo : rawHi, unit);
      return { t, i, hi, lo };
    })
    .filter((d): d is { t: string; i: number; hi: number; lo: number } => d !== null);
  const weekMin = days7.length ? Math.min(...days7.map((d) => d.lo)) : todayLo;
  const weekMax = days7.length ? Math.max(...days7.map((d) => d.hi)) : todayHi;
  const cachedOffline = weather.isError && hasCachedData;
  let todayLabel: string;
  try {
    todayLabel = new Date().toLocaleDateString(z.locale, {
      weekday: "long",
      month: "short",
      day: "numeric",
      timeZone: weatherTz,
    });
  } catch {
    todayLabel = new Date().toLocaleDateString(z.locale, {
      weekday: "long",
      month: "short",
      day: "numeric",
      timeZone: z.tz,
    });
  }

  const uvBarClass = !accent
    ? "bg-foreground/60"
    : uv && uv.n >= 8
      ? "bg-rose-400"
      : uv && uv.n >= 6
        ? "bg-amber-400"
        : uv && uv.n >= 3
          ? "bg-yellow-400"
          : "bg-emerald-400";

  const aqiBarClass = !accent
    ? "bg-foreground/60"
    : aqi && aqi.n > 150
      ? "bg-rose-400"
      : aqi && aqi.n > 100
        ? "bg-amber-400"
        : aqi && aqi.n > 50
          ? "bg-yellow-400"
          : "bg-emerald-400";

  return (
    <div className="space-y-4">
      {cachedOffline ? (
        <div className="flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-foreground">
          <span className="flex items-center gap-2">
            <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-amber-400" />
            Offline — showing cached forecast
          </span>
          <button
            type="button"
            className="font-medium underline underline-offset-2 hover:opacity-80"
            onClick={() => {
              clearWeatherCache();
              void weather.refetch();
            }}
          >
            Retry
          </button>
        </div>
      ) : null}
      {/* Priority 1: Atmospheric Hero Glass Card */}
      <section className="widget-glass relative overflow-hidden rounded-2xl p-6">
        {accent ? (
          <div aria-hidden className="pointer-events-none absolute inset-0" style={{ background: skyAmbientWash(sky.kind, isNight) }} />
        ) : null}
        <div className="relative flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-[11px] uppercase tracking-[0.12em] text-muted-foreground">
              {profile.city.trim() || z.tz.split("/").pop()?.replace(/_/g, " ")} · {todayLabel}
            </p>
            <div className="mt-2 flex flex-wrap items-baseline gap-3">
              <button
                type="button"
                title={`Click to switch to °${unit === "c" ? "F" : "C"}`}
                aria-label={`${convertTemp(current.temperature_2m, unit)} degrees ${unit === "c" ? "Celsius" : "Fahrenheit"}. Click to toggle unit`}
                className="inline-flex items-baseline gap-1 rounded-lg font-display text-6xl font-medium leading-none tracking-tighter tabular-nums transition-opacity hover:opacity-80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-7xl"
                onClick={() => setWidgetOpt("weather", "tempUnit", unit === "f" ? "c" : "f")}
              >
                <span>{convertTemp(current.temperature_2m, unit)}°</span>
                <span className="font-mono text-base font-normal uppercase text-muted-foreground">{unit.toUpperCase()}</span>
              </button>
              <div className="min-w-0">
                <p className="text-base font-medium text-foreground">{sky.label}</p>
                <p className="mt-0.5 font-mono text-xs tabular-nums text-muted-foreground">
                  Feels {convertTemp(current.apparent_temperature ?? current.temperature_2m, unit)}° · H:{todayHi}° · L:{todayLo}°
                </p>
              </div>
            </div>
            {rainLine ? (
              <p
                className={cn(
                  "mt-3 inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium",
                  accent ? "bg-sky-500/12 text-sky-600 dark:text-sky-300" : "bg-foreground/[0.06] text-muted-foreground",
                )}
              >
                <CloudRain className="size-3.5 shrink-0" aria-hidden />
                {rainLine}
              </p>
            ) : null}
          </div>
          <Icon className={cn("size-16 shrink-0 sm:size-20", skyIconClass(sky.kind, accent, isNight))} strokeWidth={1.4} aria-hidden />
        </div>
      </section>

      {/* Priority 2: Hourly Forecast Rail */}
      {hours.length ? (
        <section className="widget-glass rounded-2xl p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">Hourly forecast</p>
          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {hours.map((h, i) => (
              <div
                key={h.t}
                className={cn(
                  "min-w-[54px] flex-1 rounded-xl px-2 py-2.5 text-center text-xs transition-colors",
                  i === 0 ? "bg-foreground/[0.08] text-foreground" : "bg-foreground/[0.03] text-muted-foreground hover:bg-foreground/[0.06]",
                )}
              >
                <span className={cn("block font-mono text-[10px] uppercase tracking-[0.06em]", i === 0 && "font-medium text-foreground")}>
                  {i === 0 ? "Now" : hourLabel(Number(h.t.slice(11, 13)))}
                </span>
                <strong className="mt-1.5 block font-mono text-sm font-medium text-foreground tabular-nums">
                  {convertTemp(h.temp, unit)}°
                </strong>
                {h.rain != null && h.rain > 0 ? (
                  <span className={cn("mt-1 block font-mono text-[10px] tabular-nums", accent ? "text-sky-500 dark:text-sky-300" : "text-muted-foreground")}>
                    {Math.round(h.rain)}%
                  </span>
                ) : h.mm != null && h.mm > 0 ? (
                  <span className={cn("mt-1 block font-mono text-[10px] tabular-nums", accent ? "text-sky-500 dark:text-sky-300" : "text-muted-foreground")}>
                    {h.mm.toFixed(1)}mm
                  </span>
                ) : (
                  <span className="mt-1 block font-mono text-[10px] text-muted-foreground">—</span>
                )}
                {h.uv != null ? <span className="mt-0.5 block font-mono text-[10px] tabular-nums text-muted-foreground">UV {Math.round(h.uv)}</span> : null}
              </div>
            ))}
          </div>
        </section>
      ) : null}

      {/* Priority 3: 7-Day Forecast with Thermal Range Bars + Glass Bento Metrics */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]">
        <section className="widget-glass rounded-2xl p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">7-day forecast</p>
          <div className="mt-2 divide-y divide-border/45">
            {days7.map(({ t, i, hi, lo }) => {
              const daySky = wmo(daily.weather_code?.[i] ?? current.weather_code);
              const DayIcon = WMO_ICON[daySky.kind];
              const rain = daily.precipitation_probability_max?.[i];
              return (
                <div key={t} className="flex min-h-11 items-center gap-3 py-2">
                  <span className={cn("w-12 shrink-0 font-mono text-xs uppercase", i === 0 ? "font-semibold text-foreground" : "text-muted-foreground")}>
                    {i === 0
                      ? "Today"
                      : manilaAt(t, 12).toLocaleDateString(z.locale, {
                          weekday: "short",
                          timeZone: z.tz,
                        })}
                  </span>
                  <DayIcon className={cn("size-4 shrink-0", skyIconClass(daySky.kind, accent))} aria-hidden />
                  <span className={cn("w-9 shrink-0 text-right font-mono text-[11px] tabular-nums", rain != null && rain > 0 && accent ? "text-sky-500 dark:text-sky-300" : "text-muted-foreground")}>
                    {rain != null && rain > 0 ? `${Math.round(rain)}%` : ""}
                  </span>
                  <span className="w-8 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">{lo}°</span>
                  <TempRangeBar lo={lo} hi={hi} minLo={weekMin} maxHi={weekMax} accent={accent} height="h-1.5" />
                  <strong className="w-8 shrink-0 text-right font-mono text-xs font-semibold tabular-nums text-foreground">{hi}°</strong>
                </div>
              );
            })}
          </div>
        </section>

        <section className="grid grid-cols-2 gap-3 content-start">
          <Stat
            label="UV Index"
            value={uv ? String(Math.round(uv.n)) : "—"}
            hint={uv?.label}
            icon={Sun}
            barPct={uv ? (uv.n / 11) * 100 : undefined}
            barClass={uvBarClass}
          />
          <Stat
            label="Air Quality"
            value={aqi ? String(Math.round(aqi.n)) : "—"}
            hint={aqi ? `US AQI · ${aqi.label}` : "US AQI"}
            icon={Gauge}
            barPct={aqi ? (aqi.n / 200) * 100 : undefined}
            barClass={aqiBarClass}
          />
          <Stat label="Sunrise" value={sunClock(sun.sunrise ?? daily.sunrise?.[0])} icon={Sunrise} />
          <Stat label="Sunset" value={sunClock(sun.sunset ?? daily.sunset?.[0])} icon={Sunset} />
          <Stat label="Wind" value={`${Math.round(current.wind_speed_10m)} km/h`} icon={Wind} />
          <Stat
            label="Humidity"
            value={current.relative_humidity_2m != null ? `${Math.round(current.relative_humidity_2m)}%` : "—"}
            icon={Droplets}
          />
          <Stat
            label="Rain"
            value={todayRain != null ? `${Math.round(todayRain)}%` : "—"}
            hint="Chance today"
            icon={CloudRain}
          />
          <Stat label="High / Low" value={`${todayHi}° / ${todayLo}°`} icon={CloudSun} />
        </section>
      </div>
      <WeatherCredits source={payload?.source} />
    </div>
  );
}

const CREDIT_LINK = "underline underline-offset-2 hover:text-foreground";
/** Card 228 (Scout 226 1b) / Card 230 (Form 229 N3): credit only the source that served; OSM (ODbL) for place names. */
export function WeatherCredits({ source }: { source?: WeatherPayload["source"] }) {
  const cc = (
    <a className={CREDIT_LINK} href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer" onClick={onExternalAnchorClick}>
      CC BY 4.0
    </a>
  );
  return (
    <p className="mt-4 text-xs text-muted-foreground" data-weather-credits="">
      {source === "met" ? (
        <>
          Forecast:{" "}
          <a className={CREDIT_LINK} href="https://api.met.no/" target="_blank" rel="noopener noreferrer" onClick={onExternalAnchorClick}>
            MET Norway
          </a>{" "}
          ({cc})
        </>
      ) : (
        <>
          <a className={CREDIT_LINK} href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer" onClick={onExternalAnchorClick}>
            Weather data by Open-Meteo.com
          </a>{" "}
          ({cc})
        </>
      )}
      {" · Places "}
      <a className={CREDIT_LINK} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer" onClick={onExternalAnchorClick}>
        © OpenStreetMap contributors
      </a>
      {" (ODbL) · Stays on this device"}
    </p>
  );
}
