/**
 * Unlimited local storage helper for Atrium.
 * Keeps small keys in `localStorage` for instant synchronous reads and cross-tab events,
 * and overflows seamlessly to memory + IndexedDB (web) or Rust's atomic `atrium.v1.json` (Tauri)
 * whenever `localStorage` hits its ~5 MB quota.
 */
import { isQuotaError, reportStorageQuota } from "./quota.ts";

const IDB_NAME = "atrium.unlimited.v1";
const IDB_STORE = "kv";
const REV_KEY = "atrium.v1.rev";
const STATE_KEY = "atrium.v1";

const memBlobs = new Map<string, string>();
const overflowKeys = new Set<string>();

let dbPromise: Promise<IDBDatabase | null> | null = null;
const pendingPuts = new Map<string, string>();
let putTimer: ReturnType<typeof setTimeout> | null = null;
const inFlightPuts = new Map<string, Promise<void>>();

function hasIdb(): boolean {
  try {
    return typeof indexedDB !== "undefined" && indexedDB !== null;
  } catch {
    return false;
  }
}

function openDb(): Promise<IDBDatabase | null> {
  if (!hasIdb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => {
        dbPromise = null;
        resolve(null);
      };
      req.onblocked = () => resolve(null);
    } catch {
      dbPromise = null;
      resolve(null);
    }
  });
  return dbPromise;
}

export async function idbGetAll(): Promise<Record<string, string>> {
  const db = await openDb();
  if (!db) return {};
  return new Promise<Record<string, string>>((resolve) => {
    try {
      const out: Record<string, string> = {};
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) return;
        if (typeof cursor.key === "string" && typeof cursor.value === "string") {
          out[cursor.key] = cursor.value;
        }
        cursor.continue();
      };
      tx.oncomplete = () => resolve(out);
      tx.onerror = () => resolve({});
      tx.onabort = () => resolve({});
    } catch {
      resolve({});
    }
  });
}

function runIdbPut(key: string, value: string): Promise<void> {
  const prev = inFlightPuts.get(key) ?? Promise.resolve();
  const next = prev
    .catch(() => {})
    .then(async () => {
      const db = await openDb();
      if (!db) return;
      await new Promise<void>((resolve, reject) => {
        try {
          const tx = db.transaction(IDB_STORE, "readwrite");
          tx.objectStore(IDB_STORE).put(value, key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => reject(tx.error ?? new Error("IndexedDB write failed"));
          tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write aborted"));
        } catch (err) {
          reject(err);
        }
      });
    });
  inFlightPuts.set(key, next);
  void next.finally(() => {
    if (inFlightPuts.get(key) === next) inFlightPuts.delete(key);
  });
  return next;
}

export function idbPut(key: string, value: string): Promise<void> {
  if (!hasIdb()) return Promise.resolve();
  return runIdbPut(key, value);
}

function scheduleIdbPut(key: string, value: string, reportOnQuota: boolean): void {
  if (!hasIdb()) return;
  pendingPuts.set(key, value);
  if (putTimer !== null) return;
  putTimer = setTimeout(() => {
    putTimer = null;
    const batch = [...pendingPuts.entries()];
    pendingPuts.clear();
    for (const [k, v] of batch) {
      void runIdbPut(k, v).catch((err) => {
        if (reportOnQuota && isQuotaError(err)) reportStorageQuota();
      });
    }
  }, 16);
}

export async function idbDelete(key: string): Promise<void> {
  pendingPuts.delete(key);
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function idbClear(): Promise<void> {
  pendingPuts.clear();
  if (putTimer !== null) {
    clearTimeout(putTimer);
    putTimer = null;
  }
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, "readwrite");
      tx.objectStore(IDB_STORE).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function isOverflowKey(key: string): boolean {
  return overflowKeys.has(key);
}

export function readBigItem(key: string): string | null {
  if (overflowKeys.has(key)) return memBlobs.get(key) ?? null;
  if (typeof localStorage !== "undefined") {
    try {
      const v = localStorage.getItem(key);
      if (v !== null) return v;
    } catch {
      /* ignore */
    }
  }
  return memBlobs.get(key) ?? null;
}

/**
 * Returns `true` if written to `localStorage`, or `false` if stored via overflow
 * (memory + IndexedDB on web, or Rust `atrium.v1.json` on Tauri).
 */
export function writeBigItem(key: string, value: string, opts?: { mirrorIdb?: boolean }): boolean {
  const mirrorIdb = Boolean(opts?.mirrorIdb);
  const bumpRev = mirrorIdb && key === STATE_KEY;
  const revStr = bumpRev ? String(Math.max(Number(readBigItem(REV_KEY) ?? "0") || 0, 0) + 1) : null;
  memBlobs.set(key, value);
  if (revStr !== null) memBlobs.set(REV_KEY, revStr);
  if (typeof localStorage === "undefined") {
    if (mirrorIdb) {
      scheduleIdbPut(key, value, true);
      if (revStr !== null) scheduleIdbPut(REV_KEY, revStr, false);
    }
    return true;
  }
  try {
    localStorage.setItem(key, value);
    if (revStr !== null) {
      try {
        localStorage.setItem(REV_KEY, revStr);
      } catch {
        /* rev stays in memBlobs + IDB */
      }
    }
    overflowKeys.delete(key);
    if (mirrorIdb) {
      scheduleIdbPut(key, value, false);
      if (revStr !== null) scheduleIdbPut(REV_KEY, revStr, false);
    }
    return true;
  } catch (err) {
    if (!isQuotaError(err)) throw err;
    overflowKeys.add(key);
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
    if (mirrorIdb) {
      void idbPut(key, value).catch((idbErr) => {
        if (isQuotaError(idbErr)) reportStorageQuota();
      });
      if (revStr !== null) {
        void idbPut(REV_KEY, revStr).catch(() => {});
      }
    }
    return false;
  }
}

export function removeBigItem(key: string): void {
  memBlobs.delete(key);
  overflowKeys.delete(key);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
  void idbDelete(key);
}

export function seedOverflowItem(key: string, value: string): void {
  memBlobs.set(key, value);
  overflowKeys.add(key);
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem(key);
    } catch {
      /* ignore */
    }
  }
}

export async function hydrateBigStorageFromIdb(): Promise<void> {
  if (!hasIdb()) return;
  try {
    const entries = await idbGetAll();
    const idbState = entries[STATE_KEY];
    if (typeof idbState !== "string") return;

    let lsState: string | null = null;
    let lsRev = 0;
    if (typeof localStorage !== "undefined") {
      try {
        lsState = localStorage.getItem(STATE_KEY);
        lsRev = Number(localStorage.getItem(REV_KEY) ?? "0") || 0;
      } catch {
        lsState = null;
        lsRev = 0;
      }
    }
    const idbRev = Number(entries[REV_KEY] ?? "0") || 0;
    if (lsState !== null && idbRev <= lsRev) return;

    for (const [k, v] of Object.entries(entries)) {
      if (!k.startsWith("atrium.")) continue;
      memBlobs.set(k, v);
      if (typeof localStorage === "undefined") continue;
      try {
        localStorage.setItem(k, v);
        overflowKeys.delete(k);
      } catch (err) {
        if (isQuotaError(err)) seedOverflowItem(k, v);
      }
    }
  } catch {
    /* keep existing localStorage state */
  }
}

export function allBigStorageEntries(): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof localStorage !== "undefined") {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k || !k.startsWith("atrium.")) continue;
        const v = localStorage.getItem(k);
        if (v !== null) out[k] = v;
      }
    } catch {
      /* ignore */
    }
  }
  for (const [k, v] of memBlobs.entries()) {
    if (!k.startsWith("atrium.")) continue;
    if (overflowKeys.has(k) || !(k in out)) {
      out[k] = v;
    }
  }
  return out;
}

export function bigStorageBytes(): number {
  const seen = new Map<string, string>();
  if (typeof localStorage !== "undefined") {
    try {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (!k) continue;
        const v = localStorage.getItem(k);
        if (v !== null) seen.set(k, v);
      }
    } catch {
      /* ignore */
    }
  }
  for (const [k, v] of memBlobs.entries()) {
    if (overflowKeys.has(k) || !seen.has(k)) {
      seen.set(k, v);
    }
  }
  let n = 0;
  for (const [k, v] of seen.entries()) {
    n += k.length + v.length;
  }
  return n * 2;
}

export function clearBigStorage(): void {
  memBlobs.clear();
  overflowKeys.clear();
  void idbClear();
}

export function resetBigStorageForTests(): void {
  memBlobs.clear();
  overflowKeys.clear();
  pendingPuts.clear();
  if (putTimer !== null) {
    clearTimeout(putTimer);
    putTimer = null;
  }
}
