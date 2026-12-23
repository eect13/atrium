import type { QueryClient } from "@tanstack/react-query";
import { syncNow } from "@/lib/calendar/accounts";
import { clearFeedCache } from "@/lib/feed/feeds";
import { clearWeatherCache } from "@/lib/weather/weather";

export const NEWS_REFRESH_SIGNAL = "atrium.news.refresh";

/** Trigger a live refresh for a single widget from its hover action pill. */
export function refreshWidgetData(id: string, queryClient: QueryClient) {
  if (id === "weather") {
    clearWeatherCache();
    void queryClient.invalidateQueries({ queryKey: ["weather"] });
    return;
  }
  if (id === "finance") {
    void queryClient.invalidateQueries({ queryKey: ["markets"] });
    void queryClient.invalidateQueries({ queryKey: ["watch-news"] });
    return;
  }
  if (id === "quote") {
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent("atrium:quote-shuffle"));
    return;
  }
  if (id === "calendar") {
    void syncNow();
    return;
  }
  if (id === "system") {
    void queryClient.invalidateQueries({ queryKey: ["system-stats"] });
    return;
  }
  if (id === "news") {
    clearFeedCache();
    void queryClient.invalidateQueries({ queryKey: ["feeds"] });
    // Also notify the main window when triggered from a detached native Feed float.
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(NEWS_REFRESH_SIGNAL, String(Date.now()));
      }
    } catch {
      /* ignore private mode */
    }
  }
}

export function widgetHasRefresh(id: string): boolean {
  return id === "weather" || id === "finance" || id === "quote" || id === "calendar" || id === "news" || id === "system";
}
