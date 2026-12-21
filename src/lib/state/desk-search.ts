import { findInstrument, matchQuery, queryScore, tabForKind } from "../finance/market-board.ts";
import { looksLikeWhen } from "../calendar/parse-when.ts";
import { WATCH_CATALOG, type BoardTab, type ViewId, type WatchItem } from "../core/types.ts";

export type DeskCommand =
  | { type: "note"; text: string }
  | { type: "spend"; amount: number; payee: string }
  | { type: "view"; view: ViewId }
  | { type: "ticker"; item: WatchItem; tab: BoardTab }
  | { type: "search"; query: string }
  | { type: "event"; text: string }
  | { type: "unknown" };

export type CommandAction =
  | { kind: "open-note"; id: string }
  | { kind: "open-event"; day: string }
  | { kind: "open-saved"; url: string }
  | { kind: "open-options"; section: string }
  | { kind: "quick-action"; action: "new-note" | "new-event" | "float-widget" | "backup-profile" | "toggle-theme" };

export type PersonalSearchContext = {
  notes?: readonly { id: string; title?: string; text: string; html?: string }[];
  events?: readonly { id: string; title: string; start: string; loc?: string }[];
  saved?: readonly { id: string; title: string; url: string; src?: string }[];
  floats?: boolean;
};

export type CommandHit = {
  id: string;
  label: string;
  hint: string;
  fill: string;
  action?: CommandAction;
};

const VIEWS: { id: ViewId; keys: string[]; hint: string; label?: string }[] = [
  { id: "dashboard", keys: ["dashboard", "home", "desk", "today"], hint: "Go" },
  { id: "calendar", keys: ["calendar", "cal", "agenda", "events", "event"], hint: "Go" },
  { id: "weather", keys: ["weather", "forecast", "zip", "zipcode"], hint: "Go" },
  { id: "clock", keys: ["clock", "clocks", "timezone", "timezones", "world clock"], hint: "Go" },
  { id: "notes", keys: ["notes", "note", "sticky", "stickies"], hint: "Go" },
  { id: "finance", keys: ["finance", "markets", "market", "stocks", "stock", "watcher", "books", "wallet"], hint: "Go" },
  { id: "quotes", keys: ["quotes", "quote"], hint: "Go" },
  { id: "news", label: "Feed", keys: ["feed", "news", "briefing", "rss", "headlines", "digest"], hint: "Go" },
  { id: "system", keys: ["system", "sys", "cpu", "ram", "memory", "disk", "resources", "monitor", "stats"], hint: "Go" },
  { id: "options", keys: ["options", "settings", "prefs", "preferences"], hint: "Go" },
];

const OPTION_SECTIONS: { id: string; label: string; section: string; keys: string[] }[] = [
  { id: "appearance", label: "Appearance", section: "opt-appearance", keys: ["theme", "dark", "light", "appearance"] },
  { id: "profile", label: "Profile", section: "opt-profile", keys: ["profile", "name", "city", "location", "timezone", "pin"] },
  { id: "startup", label: "Startup", section: "opt-startup", keys: ["startup", "boot", "login", "autostart"] },
  { id: "dash", label: "Dashboard & modules", section: "opt-dash", keys: ["dashboard", "modules", "reorder", "matrix"] },
  { id: "desk", label: "Floating desk", section: "opt-desk", keys: ["windows", "float", "floating", "desktop", "desk"] },
  { id: "widgets", label: "Widget style", section: "opt-widgets", keys: ["widget", "widgets", "opacity", "snap"] },
  { id: "calendar", label: "Calendar accounts", section: "opt-calendar", keys: ["ics", "google", "ical", "sync"] },
  { id: "clock", label: "Clock options", section: "opt-clock", keys: ["24h", "analog", "digital", "seconds", "topbar"] },
  { id: "news", label: "Feed & digest", section: "opt-news", keys: ["digest", "sources", "curate", "muted"] },
  { id: "backup", label: "Backup & restore", section: "opt-backup", keys: ["backup", "restore", "export", "wipe"] },
  { id: "storage", label: "Storage", section: "opt-storage", keys: ["storage", "quota", "space"] },
  { id: "keys", label: "Shortcuts", section: "opt-keys", keys: ["shortcut", "shortcuts", "hotkeys", "keyboard"] },
];

export function getQuickActions(floats: boolean): CommandHit[] {
  const actions: CommandHit[] = [
    {
      id: "qa-note",
      label: "New sticky note",
      hint: "Action",
      fill: "",
      action: { kind: "quick-action", action: "new-note" },
    },
    {
      id: "qa-event",
      label: "New calendar event",
      hint: "Action",
      fill: "",
      action: { kind: "quick-action", action: "new-event" },
    },
  ];
  if (floats) {
    actions.push({
      id: "qa-float",
      label: "Float a widget…",
      hint: "Desk",
      fill: "",
      action: { kind: "quick-action", action: "float-widget" },
    });
  }
  actions.push(
    {
      id: "qa-backup",
      label: "Backup profile now",
      hint: "Backup",
      fill: "",
      action: { kind: "quick-action", action: "backup-profile" },
    },
    {
      id: "qa-theme",
      label: "Switch light / dark theme",
      hint: "Appearance",
      fill: "",
      action: { kind: "quick-action", action: "toggle-theme" },
    },
  );
  return actions;
}

function viewOf(word: string): ViewId | undefined {
  const k = word.trim().toLowerCase();
  if (!k) return undefined;
  return VIEWS.find((v) => v.id === k || v.keys.includes(k))?.id;
}

function viewLabel(id: ViewId) {
  const named = VIEWS.find((v) => v.id === id)?.label;
  if (named) return named;
  return id[0]!.toUpperCase() + id.slice(1);
}

function stripTags(html?: string): string {
  if (!html) return "";
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"');
}

function noteHitLabel(n: { title?: string; text: string; html?: string }): string {
  const explicit = (n.title ?? "").trim();
  if (explicit) return explicit.slice(0, 60);
  const plain = (stripTags(n.html) || n.text || "").trim();
  const first = plain.split(/\r?\n/).find((l) => l.trim())?.trim() ?? "";
  return first ? first.slice(0, 60) : "Untitled note";
}

export function suggestCommands(
  raw: string,
  catalog = WATCH_CATALOG,
  ctx?: PersonalSearchContext,
): CommandHit[] {
  const s = raw.trim();
  if (s.length < 1) return [];
  const stripped = s.replace(/^(go|open|show|find|search)\s+/i, "").trim() || s;
  const hits: CommandHit[] = [];

  if (/^(note:|sticky:)/i.test(s)) {
    const text = s.replace(/^(note:|sticky:)/i, "").trim();
    hits.push({ id: "note", label: text ? `Note: ${text}` : "Add a note", hint: "Sticky", fill: s });
  }
  if (/^(spend|paid|expense)\s/i.test(s)) {
    hits.push({ id: "spend", label: s, hint: "Books", fill: s });
  }

  const q = stripped.toLowerCase();
  for (const v of VIEWS) {
    const hit =
      v.id === q ||
      (q.length >= 2 && v.id.startsWith(q)) ||
      v.keys.some((k) => k === q || (q.length >= 2 && k.startsWith(q)) || (q.length >= 3 && k.includes(q)));
    if (hit) hits.push({ id: `view-${v.id}`, label: viewLabel(v.id), hint: v.hint, fill: v.id });
  }

  if (ctx && q.length >= 2) {
    if (ctx.notes?.length) {
      let count = 0;
      for (const n of ctx.notes) {
        const hay = `${n.title ?? ""} ${n.text ?? ""} ${stripTags(n.html)}`.toLowerCase();
        if (!hay.includes(q)) continue;
        hits.push({
          id: `note-${n.id}`,
          label: noteHitLabel(n),
          hint: "Note",
          fill: s,
          action: { kind: "open-note", id: n.id },
        });
        count += 1;
        if (count >= 3) break;
      }
    }

    if (ctx.events?.length) {
      const todayIso = new Date().toISOString().slice(0, 10);
      const matched = ctx.events
        .filter((ev) => `${ev.title} ${ev.loc ?? ""}`.toLowerCase().includes(q))
        .toSorted((a, b) => {
          const aDay = a.start.slice(0, 10);
          const bDay = b.start.slice(0, 10);
          const aUp = aDay >= todayIso ? 0 : 1;
          const bUp = bDay >= todayIso ? 0 : 1;
          if (aUp !== bUp) return aUp - bUp;
          return aUp === 0 ? a.start.localeCompare(b.start) : b.start.localeCompare(a.start);
        })
        .slice(0, 3);
      for (const ev of matched) {
        const day = ev.start.slice(0, 10);
        hits.push({
          id: `ev-${ev.id}-${day}`,
          label: ev.title,
          hint: `Event · ${day}`,
          fill: s,
          action: { kind: "open-event", day },
        });
      }
    }

    if (ctx.saved?.length) {
      let count = 0;
      for (const item of ctx.saved) {
        const hay = `${item.title} ${item.src ?? ""} ${item.url}`.toLowerCase();
        if (!hay.includes(q)) continue;
        hits.push({
          id: `saved-${item.id}`,
          label: item.title,
          hint: item.src ? `Saved · ${item.src}` : "Saved",
          fill: s,
          action: { kind: "open-saved", url: item.url },
        });
        count += 1;
        if (count >= 2) break;
      }
    }

    let optCount = 0;
    for (const sec of OPTION_SECTIONS) {
      if (sec.section === "opt-desk" && ctx.floats === false) continue;
      const hit =
        sec.label.toLowerCase().includes(q) ||
        sec.keys.some((k) => k === q || k.startsWith(q) || (q.length >= 3 && k.includes(q)));
      if (!hit) continue;
      hits.push({
        id: `opt-${sec.id}`,
        label: `Options › ${sec.label}`,
        hint: "Options",
        fill: s,
        action: { kind: "open-options", section: sec.section },
      });
      optCount += 1;
      if (optCount >= 2) break;
    }
  }

  const tickers = catalog
    .map((item) => ({ item, score: queryScore(stripped, item) }))
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || a.item.label.localeCompare(b.item.label))
    .slice(0, 6);
  for (const t of tickers) {
    hits.push({
      id: `t-${t.item.id}`,
      label: t.item.label,
      hint: t.item.name ?? t.item.kind,
      fill: t.item.label,
    });
  }

  if ((tickers.length !== 1 || !findInstrument(stripped, catalog)) && stripped.length >= 2) {
    const searchHit: CommandHit = {
      id: "search",
      label: `Search markets for “${stripped}”`,
      hint: "Finance",
      fill: `search ${stripped}`,
    };
    if (hits.length === 0) hits.unshift(searchHit);
    else hits.push(searchHit);
  }

  const seen = new Set<string>();
  const cap = ctx ? 10 : 8;
  return hits
    .filter((h) => {
      if (seen.has(h.id)) return false;
      seen.add(h.id);
      return true;
    })
    .slice(0, cap);
}

export function resolveCommand(raw: string, catalog = WATCH_CATALOG): DeskCommand {
  const s = raw.trim();
  if (!s) return { type: "unknown" };

  if (/^(note:|sticky:)/i.test(s)) {
    return { type: "note", text: s.replace(/^(note:|sticky:)/i, "").trim() };
  }
  if (/^(spend|paid|expense)\s/i.test(s)) {
    const rest = s.replace(/^(spend|paid|expense)\s/i, "").trim();
    const num = rest.match(/-?\d[\d,]*(?:\.\d+)?/);
    if (!num) return { type: "unknown" };
    const amount = -Math.abs(Number(num[0].replaceAll(",", "")));
    if (!Number.isFinite(amount) || amount === 0) return { type: "unknown" };
    const payee = rest.replace(num[0], "").replace(/\s+/g, " ").trim() || "Expense";
    return { type: "spend", amount, payee };
  }

  const stripped = s.replace(/^(go|open|show|find|search)\s+/i, "").trim() || s;
  const parts = stripped.split(/\s+/);
  const first = parts[0] ?? "";
  const rest = parts.slice(1).join(" ").trim();
  const view = viewOf(first);

  if (view && rest) {
    if (view === "notes") return { type: "note", text: rest };
    if (view === "calendar") return { type: "event", text: rest };
    if (view === "finance") {
      const item = findInstrument(rest, catalog);
      if (item) return { type: "ticker", item, tab: tabForKind(item.kind) };
      return { type: "search", query: rest };
    }
    return { type: "view", view };
  }
  if (view) return { type: "view", view };

  const item = findInstrument(stripped, catalog);
  if (item) return { type: "ticker", item, tab: tabForKind(item.kind) };

  const many = catalog.filter((i) => matchQuery(stripped, i));
  if (many.length > 1) return { type: "search", query: stripped };
  if (many.length === 1 && many[0]) {
    return { type: "ticker", item: many[0], tab: tabForKind(many[0].kind) };
  }

  if (looksLikeWhen(s) || /^(event:|cal:)/i.test(s)) {
    return { type: "event", text: s.replace(/^(event:|cal:)/i, "").trim() || s };
  }

  if (stripped.length >= 2 && !/\s/.test(stripped)) {
    return { type: "search", query: stripped };
  }

  return { type: "unknown" };
}
