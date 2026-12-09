/**
 * Calendar accounts: pure native local-only Google Calendar (OAuth PKCE in Rust, zero backend)
 * plus read-only "Other calendars" (ICS / iCal). Persisted in `atrium.calendar.v1` and mirrored
 * into the Rust state file (`SIDE_KEYS`). Tokens never reach localStorage or WebView JS.
 */
import { create } from "zustand";
import { createJSONStorage, persist, type StateStorage } from "zustand/middleware";
import { isTauri } from "../core/http.ts";
import { features } from "../core/features.ts";
import { uid } from "../core/format.ts";
import { isQuotaError, reportStorageQuota } from "../state/quota.ts";
import { realmRole } from "../state/realm-sync.ts";
import { mirrorStateToFile } from "../state/state-file.ts";
import { useAtrium } from "../state/store.ts";
import type { CalendarEvent, GCalDesk } from "../core/types.ts";
import { gcalLane } from "./google-cal.ts";
import { resolveOwner, type OwnerPatch } from "./move.ts";
import {
  cancelNativeOAuth,
  clearRefresh,
  disconnectNativeGcal,
  nativeGcalStatus,
  startNativeOAuth,
} from "./device-secret.ts";
import { CalendarApiError, GoogleSource, type ConnStatus } from "./google-source.ts";
import { LEGACY_ICS, withoutSource, type IcsSourceMeta } from "./ics-source.ts";
import { isWritableRole } from "./source.ts";
import { applyFlush, bannerFor, enqueue, flushPending, syncCalendar, writeOf, type PendingOp } from "./sync.ts";

export type Banner = "failed" | "expired" | "disconnected" | "offline" | "partial" | null;

type State = {
  status: ConnStatus | null;
  email: string | null;
  canEdit: boolean;
  lastSync: string | null;
  banner: Banner;
  syncTokens: Record<string, string>;
  ownerBackfill: Record<string, true>;
  pending: PendingOp[];
  icsSources: IcsSourceMeta[];
  /** Optional user-provided Google Desktop OAuth Client ID (when not baked via VITE_GOOGLE_CLIENT_ID). */
  googleClientId: string;
  /** Optional Google Desktop OAuth Client Secret (if required by the Google Cloud Desktop client). */
  googleClientSecret: string;
  connecting: boolean;
  syncing: boolean;
  newEventsTo: "google" | "local";
  notice?: string | null;
};

const initial: State = {
  newEventsTo: "google",
  status: null,
  email: null,
  canEdit: false,
  lastSync: null,
  banner: null,
  syncTokens: {},
  ownerBackfill: {},
  pending: [],
  icsSources: [],
  googleClientId: "",
  googleClientSecret: "",
  connecting: false,
  syncing: false,
};

const calStorage: StateStorage = {
  getItem: (key) => {
    if (typeof localStorage === "undefined") return null;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  setItem: (key, value) => {
    if (typeof localStorage === "undefined") return;
    try {
      localStorage.setItem(key, value);
      if (realmRole() === "main") mirrorStateToFile();
    } catch (err) {
      if (isQuotaError(err)) reportStorageQuota();
    }
  },
  removeItem: (key) => {
    if (typeof localStorage === "undefined") return;
    try {
      localStorage.removeItem(key);
      if (realmRole() === "main") mirrorStateToFile();
    } catch {
      /* ignore */
    }
  },
};

export const useCalAccounts = create<State>()(
  persist(() => initial, {
    name: "atrium.calendar.v1",
    version: 3,
    storage: createJSONStorage(() => calStorage),
    partialize: ({ connecting: _c, syncing: _s, status: _st, notice: _n, ...keep }) => keep,
    migrate: (persisted) => {
      const p = { ...(persisted as Record<string, unknown>) };
      delete p.session;
      delete p.handoff;
      return {
        ...initial,
        ...p,
        googleClientId: typeof p.googleClientId === "string" ? p.googleClientId : "",
        googleClientSecret: typeof p.googleClientSecret === "string" ? p.googleClientSecret : "",
      } as State;
    },
  }),
);

// Keep floating windows in sync when main updates atrium.calendar.v1.
if (typeof window !== "undefined") {
  window.addEventListener("storage", (e) => {
    if (e.key === "atrium.calendar.v1") void useCalAccounts.persist.rehydrate();
  });
}

const set = (p: Partial<State>) => useCalAccounts.setState(p);
const get = () => useCalAccounts.getState();
const source = () => new GoogleSource();
const online = () => (typeof navigator === "undefined" ? true : navigator.onLine !== false);

export { parseGoogleOAuthJson } from "./google-oauth-json.ts";

export function setGoogleOAuthConfig(clientId: string, clientSecret = "") {
  set({ googleClientId: clientId.trim(), googleClientSecret: clientSecret.trim() });
}

export function hasGoogleClientConfig(): boolean {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env;
  if (env?.VITE_GOOGLE_CLIENT_ID?.trim()) return true;
  if (get().googleClientId.trim()) return true;
  const st = get().status;
  return Boolean(st && st.state === "disconnected" && st.hasBuiltInClient);
}

export async function refreshStatus(): Promise<ConnStatus> {
  if (!features.googleCalendar) return { state: "disconnected" };
  if (!isTauri()) {
    const s: ConnStatus = { state: "disconnected", configured: false };
    set({ status: s });
    return s;
  }
  let s: ConnStatus;
  try {
    s = await nativeGcalStatus();
  } catch (e) {
    s = { state: "unreachable", message: e instanceof Error ? e.message : String(e) };
  }
  if (s.state === "connected") {
    set({
      status: s,
      email: s.email,
      canEdit: s.canEdit,
      banner: get().banner === "expired" || get().banner === "disconnected" ? null : get().banner,
    });
  } else if (s.state === "expired") {
    set({ status: s, banner: "expired" });
  } else if (s.state === "disconnected" && get().email) {
    await clearRefresh();
    set({ status: s, banner: "disconnected" });
  } else {
    set({
      status: s,
      ...(s.state === "unreachable" && get().email ? { banner: online() ? "failed" : "offline" } : {}),
    });
  }
  return s;
}

/** True while Google is disabled, or linked but this device can't write (expired or disconnected). */
export function googleWritesPaused(st: Pick<State, "banner" | "status"> = get()) {
  if (!features.googleCalendar) return true;
  return (
    st.banner === "disconnected" ||
    st.banner === "expired" ||
    st.status?.state === "expired" ||
    st.status?.state === "disconnected"
  );
}

export function discardPending() {
  const ops = get().pending;
  const created = new Set(ops.filter((o) => o.kind === "create").map((o) => o.localId));
  useAtrium.setState((s) => ({
    events: s.events.filter((e) => !(e.source === "google" && created.has(e.id) && !e.remoteId)),
  }));
  set({ pending: [], syncTokens: {}, ownerBackfill: {} });
}

/**
 * 1-click native local-only Google OAuth PKCE: Rust starts an ephemeral localhost callback,
 * opens the system browser, exchanges the PKCE code directly with Google, and seals the refresh
 * token with DPAPI (Windows) or AndroidKeyStore (Android).
 */
export async function connectGoogle(opts: { loginHint?: string; clientId?: string; clientSecret?: string } = {}) {
  if (!features.googleCalendar) return;
  const cid = (opts.clientId ?? get().googleClientId).trim();
  const csec = (opts.clientSecret ?? get().googleClientSecret).trim();
  set({ connecting: true, notice: null });
  try {
    const res = await startNativeOAuth({
      clientId: cid || undefined,
      clientSecret: csec || undefined,
      loginHint: opts.loginHint,
    });
    set({
      connecting: false,
      status: { state: "connected", email: res.email || null, canEdit: res.canEdit },
      email: res.email || null,
      canEdit: res.canEdit,
      banner: null,
    });
    await syncNow();
  } catch (e) {
    set({ connecting: false });
    const raw = e instanceof Error ? e.message : String(e);
    if (raw === "cancelled" || raw === "oauth_access_denied") return;
    if (raw === "missing_client_id") {
      throw new Error("Add your Google OAuth Client ID first (in Google Calendar setup below).");
    }
    if (raw === "timeout") {
      throw new Error("Sign-in timed out before Google returned to Atrium. Try again.");
    }
    throw new Error(raw || "Couldn't complete Google sign-in.");
  }
}

export function cancelConnect() {
  void cancelNativeOAuth();
  set({ connecting: false });
}

/** Disconnect revokes & clears the local sealed token; never deletes events in Google. */
export async function disconnectGoogle() {
  if (!features.googleCalendar) return;
  await disconnectNativeGcal();
  dropGoogleLocal();
  set({ status: { state: "disconnected" } });
}

function dropGoogleLocal() {
  useAtrium.setState((s) => ({
    events: s.events.filter((e) => e.source !== "google"),
    gcalCals: [],
    gcalOff: [],
  }));
  set({
    email: null,
    canEdit: false,
    lastSync: null,
    banner: null,
    syncTokens: {},
    ownerBackfill: {},
    pending: [],
  });
}

/** Calendars the user can write to, primary first. */
export function writableGoogleCalendars(cals: GCalDesk[] = useAtrium.getState().gcalCals, canEdit = get().canEdit) {
  if (!features.googleCalendar || !canEdit || googleWritesPaused()) return [];
  return cals
    .filter((c) => isWritableRole(c.accessRole))
    .sort((a, b) => Number(Boolean(b.primary)) - Number(Boolean(a.primary)));
}

export function isReadOnlyEvent(e: CalendarEvent, cals: GCalDesk[] = useAtrium.getState().gcalCals, canEdit = get().canEdit) {
  if (e.source === "ics") return true;
  if (e.source !== "google") return false;
  if (googleWritesPaused()) return true;
  const cal = cals.find((c) => c.id === e.calId);
  return !canEdit || !cal || !isWritableRole(cal.accessRole);
}

let syncing: Promise<void> | null = null;

/** Flush queued writes, refresh the calendar list, pull every shown calendar. */
export function syncNow(): Promise<void> {
  if (!features.googleCalendar || !isTauri()) return Promise.resolve();
  if (syncing) return syncing;
  syncing = (async () => {
    set({ syncing: true });
    try {
      if (get().status?.state !== "connected" && (await refreshStatus()).state !== "connected") return;
      const src = source();
      if (get().pending.length) {
        const r = await flushPending(src, get().pending);
        useAtrium.setState((s) => ({ events: applyFlush(s.events, r) }));
        set({ pending: r.left });
        const refused = r.conflicts.find((c) => c.kind === "move");
        if (refused) {
          const name = useAtrium.getState().gcalCals.find((c) => c.id === refused.moveTo)?.label ?? "that calendar";
          set({ notice: `Couldn't move to ${name}. Nothing changed.` });
        } else if (r.conflicts.length) {
          set({ notice: "Some calendar changes conflicted with Google and were refreshed from Google." });
        }
        if (r.stopped) {
          set({ banner: bannerFor(r.stopped, online()) });
          return;
        }
      }
      const metas = await src.listCalendars();
      const cals: GCalDesk[] = metas.map((m) => {
        const prev = useAtrium.getState().gcalCals.find((c) => c.id === m.id);
        return {
          ...gcalLane({ id: m.id, summary: m.name, primary: m.primary, accessRole: m.accessRole }),
          ...(prev?.colour ? { colour: prev.colour } : {}),
        };
      });
      useAtrium.getState().setGcalCals(cals);
      const off = new Set(useAtrium.getState().gcalOff);
      const tokens = { ...get().syncTokens };
      const backfill = { ...get().ownerBackfill };
      const pendingIds = new Set(get().pending.map((p) => p.localId));
      for (const c of cals) {
        if (off.has(c.id)) continue;
        const r = await syncCalendar(
          src,
          useAtrium.getState().events,
          c.id,
          tokens[c.id],
          Boolean(backfill[c.id]),
          pendingIds,
        );
        useAtrium.setState({ events: r.events });
        backfill[c.id] = true;
        if (r.token) tokens[c.id] = r.token;
        else delete tokens[c.id];
      }
      const known = new Set(cals.map((c) => c.id));
      useAtrium.setState((s) => ({
        events: s.events.filter((e) => e.source !== "google" || !e.calId || known.has(e.calId)),
      }));
      set({ syncTokens: tokens, ownerBackfill: backfill, lastSync: new Date().toISOString(), banner: null });
    } catch (e) {
      const err = e instanceof CalendarApiError ? e : new CalendarApiError(0, "offline");
      set({ banner: bannerFor({ code: err.code, status: err.status }, online()) });
    } finally {
      set({ syncing: false });
      syncing = null;
    }
  })();
  return syncing;
}

export async function toggleGoogleCalendar(id: string) {
  const turningOn = useAtrium.getState().gcalOff.includes(id);
  useAtrium.getState().toggleGcal(id);
  if (turningOn) await syncNow();
}

export function setCalendarColour(id: string, colour: string) {
  useAtrium.setState((s) => ({
    gcalCals: s.gcalCals.map((c) => (c.id === id ? { ...c, colour } : c)),
  }));
}

export async function queueGoogleWrite(kind: PendingOp["kind"], e: CalendarEvent) {
  await queueGoogleWrites([{ kind, event: e }]);
}

export async function checkOwner(localId: string): Promise<boolean> {
  if (!features.googleCalendar) return false;
  const e = useAtrium.getState().events.find((x) => x.id === localId);
  if (!e) return false;
  let patch: OwnerPatch | null = null;
  try {
    const src = source();
    patch = await resolveOwner(e, (cal, rid) => src.getEvent(cal, rid));
  } catch {
    patch = null;
  }
  if (!patch) return false;
  useAtrium.setState((s) => ({ events: s.events.map((x) => (x.id === localId ? { ...x, ...patch } : x)) }));
  return true;
}

export async function resolveGoogleInstanceId(
  calendarId: string,
  masterRemoteId: string,
  occStart: string,
): Promise<string | null> {
  if (!features.googleCalendar || !isTauri()) return null;
  return source().findInstanceId(calendarId, masterRemoteId, occStart);
}

export async function queueGoogleWrites(
  ops: { kind: PendingOp["kind"]; event: CalendarEvent; moveTo?: string; notify?: "all" | "none" }[],
) {
  if (!features.googleCalendar) return;
  let q = get().pending;
  for (const { kind, event: e, moveTo, notify } of ops) {
    if (!e.calId) continue;
    q = enqueue(q, {
      id: uid(),
      kind,
      calId: e.calId,
      localId: e.id,
      remoteId: e.remoteId,
      etag: e.etag,
      write: kind === "delete" || kind === "move" ? undefined : writeOf(e),
      moveTo,
      notify,
      at: new Date().toISOString(),
    });
  }
  set({ pending: q });
  if (syncing) await syncing;
  await syncNow();
}

export function setNewEventsTo(v: "google" | "local") {
  set({ newEventsTo: v });
}

export function defaultEventTarget(writable: GCalDesk[], pref = get().newEventsTo) {
  if (!features.googleCalendar) return "local";
  return pref === "google" ? (writable[0]?.id ?? "local") : "local";
}

// ---------- Other calendars (read-only) ----------

export function icsSourcesWithLegacy(events: CalendarEvent[], sources: IcsSourceMeta[]): IcsSourceMeta[] {
  const legacy = events.some((e) => e.source === "ics" && !e.srcId);
  return legacy && !sources.some((s) => s.id === LEGACY_ICS)
    ? [...sources, { id: LEGACY_ICS, kind: "ics", name: "Earlier imports" }]
    : sources;
}

export function addIcsSource(meta: Omit<IcsSourceMeta, "id">, events: CalendarEvent[]) {
  const id = `ics-${uid()}`;
  set({ icsSources: [...get().icsSources, { ...meta, id }] });
  return useAtrium.getState().importEvents(events.map((e) => ({ ...e, source: "ics" as const, srcId: id })));
}

export function refreshIcsSource(id: string, events: CalendarEvent[]) {
  useAtrium.setState((s) => ({ events: withoutSource(s.events, id) }));
  const n = useAtrium.getState().importEvents(events.map((e) => ({ ...e, source: "ics" as const, srcId: id })));
  set({
    icsSources: get().icsSources.map((s) => (s.id === id ? { ...s, refreshedAt: new Date().toISOString() } : s)),
  });
  return n;
}

export function removeIcsSource(id: string) {
  useAtrium.setState((s) => ({ events: withoutSource(s.events, id) }));
  set({ icsSources: get().icsSources.filter((s) => s.id !== id) });
}

export function hiddenIcsSources(sources: IcsSourceMeta[] = get().icsSources) {
  return new Set(sources.filter((s) => s.shown === false).map((s) => s.id));
}

export function updateIcsSource(id: string, patch: Partial<IcsSourceMeta>) {
  set({ icsSources: get().icsSources.map((s) => (s.id === id ? { ...s, ...patch } : s)) });
}

export function clearNotice() {
  set({ notice: null });
}
