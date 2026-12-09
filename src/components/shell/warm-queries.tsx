"use client";

import { useMarkets } from "@/components/finance/use-markets";
import { useWeather } from "@/components/weather/weather-panel";

export function WarmQueries() {
  useWeather();
  useMarkets();
  return null;
}
