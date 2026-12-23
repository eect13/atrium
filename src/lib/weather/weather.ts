import { groupBy } from "../core/group-by";
import { partsInTz } from "../core/format";
import { httpJson, isTauri, retryAfterSeconds } from "../core/http";
import { parsePostal, postalCountries, type PostalHint } from "./postal";
import { APP_VERSION } from "../core/version";
import { approxTzForLon, aqiBand, samePlace, solarDay, sunClock, uvBand } from "./weather-meta";

export { parsePostal };
export { aqiBand, samePlace, solarDay, sunClock, uvBand };

export type WmoKind = "sun" | "partly" | "cloud" | "fog" | "drizzle" | "rain" | "snow" | "storm";

/** Open-Meteo WMO weather-code bands. Lookup with `wmo()`. */
export const WMO_BANDS = [
  { max: 0, label: "Clear", kind: "sun", wmo: 0 },
  { max: 1, label: "Mostly clear", kind: "sun", wmo: 1 },
  { max: 2, label: "Partly cloudy", kind: "partly", wmo: 2 },
  { max: 3, label: "Overcast", kind: "cloud", wmo: 3 },
  { max: 48, label: "Fog", kind: "fog", wmo: 45 },
  { max: 57, label: "Drizzle", kind: "drizzle", wmo: 51 },
  { max: 67, label: "Rain", kind: "rain", wmo: 63 },
  { max: 77, label: "Snow", kind: "snow", wmo: 73 },
  { max: 82, label: "Showers", kind: "rain", wmo: 80 },
  { max: 86, label: "Snow showers", kind: "snow", wmo: 85 },
  { max: Number.POSITIVE_INFINITY, label: "Thunderstorm", kind: "storm", wmo: 95 },
] as const satisfies readonly { max: number; label: string; kind: WmoKind; wmo: number }[];

export function wmo(code: number) {
  return WMO_BANDS.find((band) => code <= band.max) ?? WMO_BANDS.at(-1)!;
}

/** yr.no / MET Norway `symbol_code` → same bands as `wmo()`. */
export function metSymbol(code: string) {
  const s = code.replace(/_(day|night|polartwilight)$/, "");
  if (s.includes("thunder")) return wmo(95);
  if (s.includes("snow") || s.includes("sleet")) return wmo(73);
  if (s.includes("shower")) return wmo(80);
  if (s === "lightrain" || s.includes("drizzle")) return wmo(51);
  if (s.includes("rain")) return wmo(63);
  if (s.includes("fog") || s.includes("mist")) return wmo(45);
  if (s === "cloudy") return wmo(3);
  if (s.includes("partlycloudy")) return wmo(2);
  if (s === "fair") return wmo(1);
  if (s.includes("clearsky")) return wmo(0);
  return wmo(3);
}

export type WeatherPayload = {
  error?: boolean;
  /** Card 228: which forecast served this (credits line). Missing on older cached payloads = Open-Meteo. */
  source?: "open-meteo" | "met";
  /** IANA timezone (or Etc/GMT fallback) matching the returned hourly/daily wall-clock stamps. */
  timezone?: string;
  current?: {
    temperature_2m: number;
    weather_code: number;
    wind_speed_10m: number;
    relative_humidity_2m?: number;
    apparent_temperature?: number;
    uv_index?: number;
    us_aqi?: number;
  };
  hourly?: {
    time: string[];
    temperature_2m: number[];
    precipitation_probability?: number[];
    precipitation?: number[];
    uv_index?: number[];
  };
  daily?: {
    time: string[];
    temperature_2m_max: number[];
    temperature_2m_min: number[];
    weather_code?: number[];
    sunrise?: string[];
    sunset?: string[];
    uv_index_max?: number[];
    precipitation_probability_max?: number[];
  };
};

/** Card 228 (Scout 226 1b): MET Norway and Nominatim require an identifying UA with a contact.
 * The contact is the public repo, never a personal address. */
export const WEATHER_CONTACT = "https://github.com/eect13/atrium";
export const UA = `Atrium/${APP_VERSION} (+${WEATHER_CONTACT})`;

/**
 * Card 228: Nominatim policy — user-triggered only, at most 1 request/s, cached, no autocomplete.
 * Every Nominatim call goes through here.
 */
const NOMINATIM_GAP_MS = 1_100;
const NOMINATIM_TTL_MS = 24 * 60 * 60_000;
let nominatimNext = 0;
const nominatimCache = new Map<string, { exp: number; json: unknown }>();
export async function nominatimGet(url: URL, now = () => Date.now()): Promise<unknown | null> {
  const key = url.toString();
  const hit = nominatimCache.get(key);
  if (hit && hit.exp > now()) return hit.json;
  const wait = nominatimNext - now();
  nominatimNext = Math.max(now(), nominatimNext) + NOMINATIM_GAP_MS;
  if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  let json: unknown;
  try {
    json = await httpJson<unknown>(key, { "User-Agent": UA, Accept: "application/json" });
  } catch {
    return null;
  }
  if (nominatimCache.size >= 120) {
    const oldest = nominatimCache.keys().next().value;
    if (oldest) nominatimCache.delete(oldest);
  }
  nominatimCache.set(key, { exp: now() + NOMINATIM_TTL_MS, json });
  return json;
}
const CACHE_MS = 15 * 60_000;
const STALE_MS = 6 * 60 * 60_000;
const FETCH_MS = 9_000;
const cache = new Map<string, { exp: number; staleExp: number; data: WeatherPayload }>();

export function clearWeatherCache() {
  cache.clear();
}

function cacheKey(lat: number, lon: number, tz: string) {
  return `v14:${lat.toFixed(3)},${lon.toFixed(3)},${tz}`;
}

function zoneName(tz?: string) {
  if (!tz || tz === "auto") return "auto";
  if (tz === "UTC" || tz === "GMT") return tz;
  if (/^[A-Za-z0-9_+-]+(?:\/[A-Za-z0-9_+-]+)+$/.test(tz)) return tz;
  return "auto";
}

function tzDay(d: Date, tz: string) {
  const p = partsInTz(d, tz);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

function stamp(d: Date, tz: string) {
  const p = partsInTz(d, tz);
  return `${tzDay(d, tz)}T${String(p.hour).padStart(2, "0")}:00`;
}

function apparentTemp(t: number, rh: number, windMs: number) {
  const e = (rh / 100) * 6.105 * Math.exp((17.27 * t) / (237.7 + t));
  return t + 0.33 * e - 0.7 * windMs - 4;
}

type MetRow = {
  time: string;
  data: {
    instant: {
      details: {
        air_temperature: number;
        relative_humidity?: number;
        wind_speed?: number;
      };
    };
    next_1_hours?: {
      summary?: { symbol_code?: string };
      details?: { precipitation_amount?: number };
    };
    next_6_hours?: {
      summary?: { symbol_code?: string };
      details?: { precipitation_amount?: number };
    };
    next_12_hours?: { summary?: { symbol_code?: string } };
  };
};

async function getWeatherJson<T>(url: URL, ms: number, tries = 3): Promise<T | null> {
  const href = url.toString();
  for (let i = 0; i < tries; i += 1) {
    try {
      if (isTauri()) {
        return await httpJson<T>(href, { Accept: "application/json" });
      }
      const res = await fetch(url, { signal: AbortSignal.timeout(ms) });
      if (res.status === 429 && i + 1 < tries) {
        const ra = retryAfterSeconds(res.headers.get("retry-after"));
        const delayMs = ra != null ? Math.min(ra * 1000, 10_000) : 800 * (i + 1);
        await new Promise((r) => setTimeout(r, delayMs));
        continue;
      }
      if (res.status === 400 || res.status === 404) return null;
      if (!res.ok) return null;
      return (await res.json()) as T;
    } catch {
      try {
        return await httpJson<T>(href, { Accept: "application/json" });
      } catch (fallbackErr) {
        if (fallbackErr instanceof Error && (fallbackErr.message.startsWith("HTTP 400") || fallbackErr.message.startsWith("HTTP 404"))) {
          return null;
        }
        if (i + 1 < tries) {
          await new Promise((r) => setTimeout(r, 400 * (i + 1)));
          continue;
        }
        return null;
      }
    }
  }
  return null;
}

const weatherInflight = new Map<string, Promise<WeatherPayload>>();

async function fromAirQuality(lat: number, lon: number, tz: string): Promise<number | undefined> {
  const url = new URL("https://air-quality-api.open-meteo.com/v1/air-quality");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lon));
  url.searchParams.set("current", "us_aqi");
  url.searchParams.set("timezone", tz);
  try {
    const json = await getWeatherJson<{ current?: { us_aqi?: number } }>(url, FETCH_MS);
    const n = json?.current?.us_aqi;
    return typeof n === "number" && Number.isFinite(n) ? n : undefined;
  } catch {
    return undefined;
  }
}

async function fromOpenMeteo(lat: number, lon: number, tz: string): Promise<WeatherPayload | null> {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.searchParams.set("latitude", String(lat));
  url.searchParams.set("longitude", String(lon));
  url.searchParams.set(
    "current",
    "temperature_2m,weather_code,wind_speed_10m,relative_humidity_2m,apparent_temperature",
  );
  url.searchParams.set("hourly", "temperature_2m,precipitation_probability,uv_index");
  url.searchParams.set(
    "daily",
    "weather_code,temperature_2m_max,temperature_2m_min,sunrise,sunset,uv_index_max,precipitation_probability_max",
  );
  url.searchParams.set("timezone", tz);
  url.searchParams.set("forecast_days", "7");
  url.searchParams.set("forecast_hours", "24");
  url.searchParams.set("cell_selection", "nearest");
  try {
    const json = await getWeatherJson<WeatherPayload & { error?: boolean }>(url, FETCH_MS);
    if (!json || json.error || !json.current || !json.daily) return null;
    return json;
  } catch {
    return null;
  }
}

function fromMetSeries(series: MetRow[], tz: string): WeatherPayload | null {
  const now = series[0];
  if (!now) return null;
  const det = now.data.instant.details;
  const symbol =
    now.data.next_1_hours?.summary?.symbol_code ??
    now.data.next_6_hours?.summary?.symbol_code ??
    "cloudy";
  const sky = metSymbol(symbol);
  const rh = det.relative_humidity ?? 70;
  const windMs = det.wind_speed ?? 0;

  const hourlySlice = series.slice(0, 24);
  const hourly = {
    time: hourlySlice.map((row) => stamp(new Date(row.time), tz)),
    temperature_2m: hourlySlice.map((row) => row.data.instant.details.air_temperature),
    precipitation: hourlySlice.map(
      (row) => row.data.next_1_hours?.details?.precipitation_amount ?? 0,
    ),
  };

  const byDay = groupBy(series, (row) => tzDay(new Date(row.time), tz));
  const days = Object.keys(byDay).toSorted().slice(0, 7);
  const daily = {
    time: days,
    temperature_2m_max: days.map((d) =>
      Math.max(...(byDay[d] ?? []).map((row) => row.data.instant.details.air_temperature)),
    ),
    temperature_2m_min: days.map((d) =>
      Math.min(...(byDay[d] ?? []).map((row) => row.data.instant.details.air_temperature)),
    ),
    weather_code: days.map((d) => {
      const rows = byDay[d] ?? [];
      const noon =
        rows.find((row) => partsInTz(new Date(row.time), tz).hour >= 12) ??
        rows.at(Math.floor(rows.length / 2)) ??
        rows[0];
      const code =
        noon?.data.next_6_hours?.summary?.symbol_code ??
        noon?.data.next_1_hours?.summary?.symbol_code ??
        symbol;
      return metSymbol(code).wmo;
    }),
  };

  return {
    current: {
      temperature_2m: det.air_temperature,
      weather_code: sky.wmo,
      wind_speed_10m: windMs * 3.6,
      relative_humidity_2m: rh,
      apparent_temperature: apparentTemp(det.air_temperature, rh, windMs),
    },
    hourly,
    daily,
  };
}

async function fromMetNo(lat: number, lon: number, tz: string): Promise<WeatherPayload | null> {
  const url = new URL("https://api.met.no/weatherapi/locationforecast/2.0/compact");
  url.searchParams.set("lat", String(lat));
  url.searchParams.set("lon", String(lon));
  try {
    const json = await httpJson<{ properties?: { timeseries?: MetRow[] } }>(url.toString(), {
      Accept: "application/json",
      "User-Agent": UA,
    });
    if (!json) return null;
    const metTz = tz === "auto" ? approxTzForLon(lon) : tz;
    const out = fromMetSeries(json.properties?.timeseries ?? [], metTz);
    return out ? { ...out, source: "met", timezone: metTz } : out;
  } catch {
    return null;
  }
}

/** Open-Meteo (ECMWF blend) first — Met.no is Nordic-centric and used to win a race. */
async function firstWeather(lat: number, lon: number, tz: string): Promise<WeatherPayload | null> {
  const [forecast, aqi] = await Promise.all([
    (async () => (await fromOpenMeteo(lat, lon, tz)) ?? (await fromMetNo(lat, lon, tz)))(),
    fromAirQuality(lat, lon, tz),
  ]);
  if (!forecast?.current || !forecast.daily) return forecast;
  if (aqi != null) forecast.current.us_aqi = aqi;
  if (!forecast.daily.sunrise?.[0]) {
    const sunTz = forecast.timezone || (tz === "auto" ? approxTzForLon(lon) : tz);
    forecast.daily.sunrise = forecast.daily.time.map((t) => solarDay(lat, lon, new Date(`${t}T12:00:00Z`), sunTz).sunrise ?? "");
    forecast.daily.sunset = forecast.daily.time.map((t) => solarDay(lat, lon, new Date(`${t}T12:00:00Z`), sunTz).sunset ?? "");
  }
  return forecast;
}

export async function fetchWeather({
  data,
}: {
  data: { lat: number; lon: number; tz?: string; force?: boolean };
}): Promise<WeatherPayload> {
  const lat = Number(data.lat);
  const lon = Number(data.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { error: true };
  const tz = zoneName(data.tz);
  const key = cacheKey(lat, lon, tz);
  const hit = cache.get(key);
  if (!data.force && hit && hit.exp > Date.now()) return hit.data;
  const pending = weatherInflight.get(key);
  if (pending) return pending;
  const run = (async (): Promise<WeatherPayload> => {
    const payload = await firstWeather(lat, lon, tz);
    if (payload && !payload.error) {
      cache.set(key, { exp: Date.now() + CACHE_MS, staleExp: Date.now() + STALE_MS, data: payload });
      return payload;
    }
    if (hit && hit.staleExp > Date.now()) return hit.data;
    return { error: true };
  })().finally(() => weatherInflight.delete(key));
  weatherInflight.set(key, run);
  return run;
}

export type PlaceHit = { city: string; lat: number; lon: number; detail?: string };

function isoFrom(country?: string) {
  const cc = (country ?? "").trim().toUpperCase();
  if (!cc || cc === "EU") return "";
  return cc.slice(0, 2);
}

function placeLabel(name: string, admin?: string, country?: string) {
  return [name, admin, country].filter(Boolean).join(", ");
}

async function lookupZippopotam(postal: string, countries: string[]): Promise<PlaceHit | null> {
  const code = postal.replace(/\s+/g, "");
  for (const country of countries.slice(0, 4)) {
    try {
      const json = await httpJson<{
        "country abbreviation"?: string;
        places?: { "place name"?: string; state?: string; latitude?: string; longitude?: string }[];
      }>(`https://api.zippopotam.us/${country}/${encodeURIComponent(code)}`, { Accept: "application/json" });
      const place = json.places?.[0];
      const lat = Number(place?.latitude);
      const lon = Number(place?.longitude);
      if (!place || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      const city = [place["place name"], place.state].filter(Boolean).join(", ") || postal;
      return { city, lat, lon, detail: city };
    } catch {
      /* next */
    }
  }
  return null;
}

function cityFromAddress(a: Record<string, string>, fallback: string) {
  return a.city || a.town || a.municipality || a.village || a.suburb || a.county || a.state || fallback;
}

async function lookupNominatimPostal(postal: string, cc: string): Promise<PlaceHit | null> {
  const url = new URL("https://nominatim.openstreetmap.org/search");
  url.searchParams.set("postalcode", postal);
  url.searchParams.set("format", "json");
  url.searchParams.set("limit", "1");
  url.searchParams.set("addressdetails", "1");
  if (cc) url.searchParams.set("countrycodes", cc.toLowerCase());
  try {
    const json = (await nominatimGet(url)) as { lat?: string; lon?: string; address?: Record<string, string> }[] | null;
    const hit = json?.[0];
    const lat = Number(hit?.lat);
    const lon = Number(hit?.lon);
    if (!hit || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;
    const a = hit.address ?? {};
    const city = cityFromAddress(a, postal);
    return { city, lat, lon, detail: placeLabel(city, a.state, a.country) };
  } catch {
    return null;
  }
}

/** Card 228: keyless postal sources first; Nominatim only when the user asked (submit / Enter). */
async function lookupPostal(postal: string, deskCc: string, hint?: PostalHint, explicit = false) {
  const countries = postalCountries(deskCc, hint);
  const first = countries[0] ?? "";
  return (await lookupZippopotam(postal, countries)) ?? (explicit ? await lookupNominatimPostal(postal, first) : null);
}

type GeoRow = {
  name?: string;
  latitude: number;
  longitude: number;
  admin1?: string;
  country?: string;
  country_code?: string;
};

async function lookupNames(name: string, cc: string, count: number): Promise<PlaceHit[]> {
  const url = new URL("https://geocoding-api.open-meteo.com/v1/search");
  url.searchParams.set("name", name);
  url.searchParams.set("count", String(count));
  url.searchParams.set("language", "en");
  url.searchParams.set("format", "json");
  try {
    const json = await httpJson<{ results?: GeoRow[] }>(url.toString(), { Accept: "application/json" });
    const rows = [...(json.results ?? [])];
    if (cc) rows.sort((a, b) => Number(b.country_code?.toUpperCase() === cc) - Number(a.country_code?.toUpperCase() === cc));
    return rows
      .filter((hit) => Number.isFinite(hit.latitude) && Number.isFinite(hit.longitude))
      .map((hit) => {
        const city = [hit.name, hit.admin1].filter(Boolean).join(", ") || name;
        return {
          city,
          lat: hit.latitude,
          lon: hit.longitude,
          detail: placeLabel(hit.name || name, hit.admin1, hit.country),
        };
      });
  } catch {
    return [];
  }
}

type PlaceInput = {
  name: string;
  country?: string;
  /** The user pressed Enter / Search (not type-ahead): Nominatim may be asked. */
  explicit?: boolean;
};

export async function lookupPlace({ data }: { data: PlaceInput }): Promise<PlaceHit | null> {
  const hits = await findPlaces(data.name.trim(), isoFrom(data.country), 1, data.explicit);
  return hits[0] ?? null;
}

export async function lookupPlaces({ data }: { data: PlaceInput }): Promise<PlaceHit[]> {
  return findPlaces(data.name.trim(), isoFrom(data.country), 6, data.explicit);
}

async function findPlaces(name: string, cc: string, count: number, explicit = false): Promise<PlaceHit[]> {
  const postal = parsePostal(name);
  const out: PlaceHit[] = [];
  // Card 228: Open-Meteo geocoding first; postal sources after (Nominatim only when explicit).
  const names = await lookupNames(name, cc, count);
  if (postal) {
    const hit = await lookupPostal(postal.postal, cc, postal.hint, explicit);
    if (hit) out.push(hit);
    if (count <= 1 && out.length) return out;
  }
  for (const hit of names) {
    if (out.some((p) => samePlace(p, hit))) continue;
    out.push(hit);
    if (out.length >= count) break;
  }
  return out;
}

export async function reversePlace({ data }: { data: { lat: number; lon: number } }): Promise<PlaceHit> {
  const lat = Number(data.lat);
  const lon = Number(data.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return { city: "", lat: 0, lon: 0 };
  const url = new URL("https://nominatim.openstreetmap.org/reverse");
  url.searchParams.set("lat", lat.toFixed(4));
  url.searchParams.set("lon", lon.toFixed(4));
  url.searchParams.set("format", "json");
  url.searchParams.set("zoom", "16");
  url.searchParams.set("addressdetails", "1");
  try {
    // Card 228: reverse runs only from the user's "Use my location" (locateMe); ≤1/s and cached.
    const json = (await nominatimGet(url)) as { address?: Record<string, string> } | null;
    if (!json) return { city: "", lat, lon };
    const a = json.address ?? {};
    const place = a.city || a.town || a.municipality || a.village || a.suburb || a.county || "";
    const city = [place, a.postcode].filter(Boolean).join(" ");
    return { city, lat, lon };
  } catch {
    return { city: "", lat, lon };
  }
}

export function hasWeatherPin(p: { lat?: number | null; lon?: number | null }) {
  return typeof p.lat === "number" && typeof p.lon === "number" && Number.isFinite(p.lat) && Number.isFinite(p.lon);
}

export function mapsPin(lat: number, lon: number, z = 15) {
  const q = `${lat},${lon}`;
  return {
    src: `https://maps.google.com/maps?q=${encodeURIComponent(q)}&z=${z}&hl=en&output=embed`,
    href: `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(q)}`,
  };
}
