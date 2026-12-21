/**
 * Card 204 / Card 203 root cause 1: every desk float is its own JS realm with its own store,
 * and all of them used to write the whole `atrium.v1` blob (last stale writer won).
 * Now the main window is the only writer. A float realm never writes storage: each of its
 * saves becomes a top-level patch (only the keys that changed) sent to main, which applies
 * it with setState and persists. Every realm re-reads the blob on the `storage` event.
 * Pure (no store import) so it can be tested with two stores on one storage.
 */
import type { StateStorage } from "zustand/middleware";

export type Patch = Record<string, unknown>;
export type Role = "main" | "float";

export function realmRole(href = typeof location !== "undefined" ? location.href : ""): Role {
  try {
    const u = new URL(href, "https://atrium.local/");
    const kind = u.searchParams.get("float") || new URLSearchParams(u.hash.replace(/^#/, "")).get("float");
    return kind === "note" || kind === "widget" ? "float" : "main";
  } catch {
    return "main";
  }
}

/**
 * Card 206 (Card 205 R1/R2): lists of `{id}` items are never replaced whole. A float sends only
 * the items it changed (`put`) and the ids it removed (`del`); main merges them by id, so a
 * float's stale copy cannot revert another float's move or drop a window main just opened.
 */
export const ID_LISTS = ["windows", "notes", "events", "watch", "feeds"] as const;
export const RECORD_MAPS = ["winBox", "winBoxSm", "calViews"] as const;
export const ITEMS = "__items";
export const MAP_DIFF = "__maps";
export const PREFS_DIFF = "__dashPrefs";
type Item = { id: string };
export type ItemOps = { put: Item[]; add?: Item[]; del: string[] };
type DashPrefsPatch = {
  widgets?: Record<string, Record<string, unknown>>;
  look?: Record<string, unknown>;
};

const isIdList = (v: unknown): v is Item[] => Array.isArray(v) && v.every((x) => x && typeof x === "object" && typeof (x as Item).id === "string");

function itemOps(prev: unknown, next: Item[]): ItemOps {
  const old = new Map((isIdList(prev) ? prev : []).map((x) => [x.id, JSON.stringify(x)]));
  const ids = new Set(next.map((x) => x.id));
  const put: Item[] = [];
  const add: Item[] = [];
  for (const x of next) {
    const prevJson = old.get(x.id);
    if (prevJson === undefined) add.push(x);
    else if (prevJson !== JSON.stringify(x)) put.push(x);
  }
  const del = [...old.keys()].filter((id) => !ids.has(id));
  return add.length ? { put, add, del } : { put, del };
}

function diffRecord(oldRec: Record<string, unknown> | undefined, nextRec: Record<string, unknown>): Record<string, unknown> | null {
  const changed: Record<string, unknown> = {};
  for (const k of Object.keys(nextRec)) {
    if (JSON.stringify(oldRec?.[k]) !== JSON.stringify(nextRec[k])) changed[k] = nextRec[k];
  }
  return Object.keys(changed).length ? changed : null;
}

function diffDashPrefs(prev: unknown, next: unknown): DashPrefsPatch | null {
  if (!next || typeof next !== "object" || Array.isArray(next)) return null;
  const oldObj = prev && typeof prev === "object" && !Array.isArray(prev) ? (prev as { widgets?: unknown; look?: unknown }) : {};
  const nextObj = next as { widgets?: unknown; look?: unknown };
  const out: DashPrefsPatch = {};

  const oldW = oldObj.widgets && typeof oldObj.widgets === "object" && !Array.isArray(oldObj.widgets) ? (oldObj.widgets as Record<string, unknown>) : {};
  const nextW = nextObj.widgets && typeof nextObj.widgets === "object" && !Array.isArray(nextObj.widgets) ? (nextObj.widgets as Record<string, unknown>) : {};
  const wPatch: Record<string, Record<string, unknown>> = {};
  for (const wk of Object.keys(nextW)) {
    const nv = nextW[wk];
    if (!nv || typeof nv !== "object" || Array.isArray(nv)) continue;
    const ov = oldW[wk] && typeof oldW[wk] === "object" && !Array.isArray(oldW[wk]) ? (oldW[wk] as Record<string, unknown>) : undefined;
    const d = diffRecord(ov, nv as Record<string, unknown>);
    if (d) wPatch[wk] = d;
  }
  if (Object.keys(wPatch).length) out.widgets = wPatch;

  const oldL = oldObj.look && typeof oldObj.look === "object" && !Array.isArray(oldObj.look) ? (oldObj.look as Record<string, unknown>) : undefined;
  if (nextObj.look && typeof nextObj.look === "object" && !Array.isArray(nextObj.look)) {
    const d = diffRecord(oldL, nextObj.look as Record<string, unknown>);
    if (d) out.look = d;
  }

  return Object.keys(out).length ? out : null;
}

/** Keys whose JSON differs between two persisted states; id lists become item ops under `__items`, map keys under `__maps`, and `dashPrefs` per-widget/per-look under `__dashPrefs`. */
export function topLevelDiff(prev: Record<string, unknown> | null, next: Record<string, unknown>): Patch {
  const out: Patch = {};
  const items: Record<string, ItemOps> = {};
  const maps: Record<string, Record<string, unknown>> = {};
  let prefsPatch: DashPrefsPatch | null = null;
  for (const k of Object.keys(next)) {
    if (prev && JSON.stringify(prev[k]) === JSON.stringify(next[k])) continue;
    const v = next[k];
    if (k === "dashPrefs") {
      const d = diffDashPrefs(prev?.[k], v);
      if (d) prefsPatch = d;
    } else if ((ID_LISTS as readonly string[]).includes(k) && isIdList(v)) {
      const ops = itemOps(prev?.[k], v);
      if (ops.put.length || ops.add?.length || ops.del.length) items[k] = ops;
    } else if ((RECORD_MAPS as readonly string[]).includes(k) && v && typeof v === "object" && !Array.isArray(v)) {
      const oldMap = prev?.[k] && typeof prev[k] === "object" ? (prev[k] as Record<string, unknown>) : {};
      const nextMap = v as Record<string, unknown>;
      const changed: Record<string, unknown> = {};
      for (const mk of Object.keys(nextMap)) {
        if (JSON.stringify(oldMap[mk]) !== JSON.stringify(nextMap[mk])) changed[mk] = nextMap[mk];
      }
      if (Object.keys(changed).length) maps[k] = changed;
    } else out[k] = v;
  }
  if (Object.keys(items).length) out[ITEMS] = items;
  if (Object.keys(maps).length) out[MAP_DIFF] = maps;
  if (prefsPatch) out[PREFS_DIFF] = prefsPatch;
  return out;
}

/** Main: turn a float patch into a state update (id lists merged by id; new non-window items appended; dashPrefs merged per-widget/per-key). */
export function applyRealmPatch<S extends Record<string, unknown>>(state: S, patch: Patch): Partial<S> {
  const { [ITEMS]: items, [MAP_DIFF]: maps, [PREFS_DIFF]: prefsPatch, ...plain } = patch as Patch & {
    [ITEMS]?: Record<string, ItemOps>;
    [MAP_DIFF]?: Record<string, Record<string, unknown>>;
    [PREFS_DIFF]?: DashPrefsPatch;
  };
  const out: Record<string, unknown> = { ...plain };
  for (const [k, ops] of Object.entries(items ?? {})) {
    const cur = isIdList(state[k]) ? (state[k] as Item[]) : [];
    const put = new Map(ops.put.map((x) => [x.id, x]));
    const del = new Set(ops.del);
    const merged = cur.filter((x) => !del.has(x.id)).map((x) => put.get(x.id) ?? x);
    // Stale `put` updates for missing ids never resurrect closed floats or deleted items.
    // Genuinely newly created non-window items (`add`) append cleanly.
    if (k !== "windows" && ops.add?.length) {
      const seen = new Set(merged.map((x) => x.id));
      for (const item of ops.add) {
        if (!del.has(item.id) && !seen.has(item.id)) {
          merged.push(item);
          seen.add(item.id);
        }
      }
    }
    out[k] = merged;
  }
  for (const [k, changed] of Object.entries(maps ?? {})) {
    const cur = state[k] && typeof state[k] === "object" && !Array.isArray(state[k]) ? (state[k] as Record<string, unknown>) : {};
    out[k] = { ...cur, ...changed };
  }
  if (prefsPatch) {
    const cur = state.dashPrefs && typeof state.dashPrefs === "object" && !Array.isArray(state.dashPrefs)
      ? (state.dashPrefs as { widgets?: Record<string, Record<string, unknown>>; look?: Record<string, unknown> })
      : {};
    const nextPrefs: { widgets?: Record<string, Record<string, unknown>>; look?: Record<string, unknown> } = { ...cur };
    if (prefsPatch.widgets) {
      const nextW = { ...(cur.widgets ?? {}) };
      for (const [wk, vals] of Object.entries(prefsPatch.widgets)) {
        nextW[wk] = { ...(nextW[wk] ?? {}), ...vals };
      }
      nextPrefs.widgets = nextW;
    }
    if (prefsPatch.look) {
      nextPrefs.look = { ...(cur.look ?? {}), ...prefsPatch.look };
    }
    out.dashPrefs = nextPrefs;
  }
  return out as Partial<S>;
}

function stateOf(raw: string | null): Record<string, unknown> | null {
  if (!raw) return null;
  try {
    const p = JSON.parse(raw) as { state?: Record<string, unknown> };
    return p && typeof p.state === "object" ? p.state : null;
  } catch {
    return null;
  }
}

/**
 * Main: pass-through. Float: reads pass through (and remember what was read);
 * writes become `send(patch)` and never touch storage.
 */
export type RealmStorage = StateStorage & { resend?: () => void };

export function realmStorage(base: StateStorage, role: Role, send: (patch: Patch) => void): RealmStorage {
  if (role === "main") return base;
  let last: Record<string, unknown> | null = null;
  // Card 206 (R6): patches sent since main last wrote; re-sent when a reloaded main says it is ready.
  let unseen: Patch[] = [];
  return {
    getItem: (key) => {
      const raw = base.getItem(key) as string | null;
      last = stateOf(raw);
      unseen = [];
      return raw;
    },
    setItem: (_key, value) => {
      const next = stateOf(value);
      if (!next) return;
      const patch = topLevelDiff(last, next);
      last = next;
      if (!Object.keys(patch).length) return;
      unseen.push(patch);
      send(patch);
    },
    resend: () => {
      for (const p of unseen) send(p);
    },
    removeItem: () => {
      /* floats never clear the shared blob */
    },
  };
}

export const PATCH_EVENT = "atrium:patch";
export const FLUSH_EVENT = "atrium:flush";
export const READY_EVENT = "atrium:main-ready";
export const STATE_REV_EVENT = "atrium:state-rev";

/**
 * Card 206 (R6): main holds patches while it is (re)hydrating and applies them after,
 * in arrival order.
 */
export function patchGate(apply: (p: Patch) => void) {
  let busy = 0;
  const queue: Patch[] = [];
  return {
    push: (p: Patch) => (busy ? queue.push(p) : apply(p)),
    async during(work: () => Promise<void> | void) {
      busy++;
      try {
        await work();
      } finally {
        busy--;
        if (!busy) while (queue.length) apply(queue.shift()!);
      }
    },
    get held() {
      return queue.length;
    },
  };
}
