"use client";

import { useMarkets } from "@/components/finance/use-markets";
import { useWeather } from "@/components/weather/weather-panel";
import { useAtrium } from "@/lib/state/store";

function WarmWeather() {
  useWeather();
  return null;
}

function WarmMarkets() {
  useMarkets();
  return null;
}

export function WarmQueries() {
  const weatherOn = useAtrium((s) => s.modules.weather !== false);
  const financeOn = useAtrium((s) => Boolean(s.modules.finance));
  return (
    <>
      {weatherOn ? <WarmWeather /> : null}
      {financeOn ? <WarmMarkets /> : null}
    </>
  );
}
