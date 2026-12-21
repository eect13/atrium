import { downloadText } from "../finance/books.ts";
import { isoDate } from "../core/format.ts";
import { isTauri } from "../core/http.ts";
import { isMobileApp, nativeWindows } from "../core/platform.ts";
import { APP_VERSION } from "../core/version.ts";
import { allBigStorageEntries, clearBigStorage, writeBigItem } from "./big-storage.ts";

export const PROFILE_KIND = "atrium.profile" as const;
export const PERSIST_KEY = "atrium.v1";
export const LAST_BACKUP_KEY = "atrium.backup.lastAt";
export const BACKUP_RECORDED_EVENT = "atrium:backup-recorded";

export function readLastBackupAt(): string | null {
  if (typeof localStorage === "undefined") return null;
  try {
    const raw = localStorage.getItem(LAST_BACKUP_KEY);
    return raw && Number.isFinite(Date.parse(raw)) ? raw : null;
  } catch {
    return null;
  }
}

export function recordLastBackupAt(at = new Date().toISOString()): string {
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(LAST_BACKUP_KEY, at);
    } catch {
      /* ignore quota errors when recording timestamp */
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent<string>(BACKUP_RECORDED_EVENT, { detail: at }));
  }
  return at;
}

export function formatBackupAge(iso: string | null, nowMs = Date.now()): { label: string; stale: boolean } {
  if (!iso) return { label: "Never backed up on this device", stale: true };
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return { label: "Never backed up on this device", stale: true };
  const diff = Math.max(0, nowMs - ms);
  if (diff < 60_000) return { label: "Backed up just now", stale: false };
  if (diff < 3_600_000) {
    const mins = Math.floor(diff / 60_000);
    return { label: `Last backed up ${mins}m ago`, stale: false };
  }
  if (diff < 86_400_000) {
    const hrs = Math.floor(diff / 3_600_000);
    return { label: `Last backed up ${hrs}h ago`, stale: false };
  }
  const days = Math.floor(diff / 86_400_000);
  if (days > 14) {
    return { label: `Last backed up ${days}d ago — consider saving a fresh copy`, stale: true };
  }
  return { label: `Last backed up ${days}d ago`, stale: false };
}

export type ProfileBackup = {
  kind: typeof PROFILE_KIND;
  app: "Atrium";
  version: string;
  savedAt: string;
  storage: Record<string, string>;
};

function atriumKeys(store: Storage) {
  const keys: string[] = [];
  for (let i = 0; i < store.length; i++) {
    const k = store.key(i);
    if (k?.startsWith("atrium.")) keys.push(k);
  }
  return keys;
}

export const CALENDAR_ACCOUNTS_KEY = "atrium.calendar.v1";

/**
 * Card 170 (Card 166 E3c / Card 168): secret iCal addresses are credentials and never leave
 * the device in a backup; the old v1 Bearer `session` is dropped too. Subscriptions come back
 * by name and can be re-added by address.
 */
export function scrubCalendarAccounts(raw: string): string {
  try {
    const data = JSON.parse(raw) as {
      state?: { session?: unknown; googleClientSecret?: unknown; icsSources?: { url?: string }[] };
    };
    if (!data?.state) return raw;
    delete data.state.session;
    delete data.state.googleClientSecret;
    if (Array.isArray(data.state.icsSources)) {
      data.state.icsSources = data.state.icsSources.map(({ url: _u, ...rest }) => rest);
    }
    return JSON.stringify(data);
  } catch {
    return "{}";
  }
}

const CACHE_ONLY_KEYS = new Set([
  "atrium.markets.snap",
  "atrium.news.snap",
  "atrium.tape.v1",
  "atrium.books.snap",
  "atrium.v1.rev",
  "atrium.v1.savedAt",
  "atrium.float.keep",
]);

function isCacheKey(k: string) {
  return CACHE_ONLY_KEYS.has(k) || k.startsWith("atrium.quotes.v2:") || k.startsWith("atrium.quote.session");
}

export function collectProfileBackup(): ProfileBackup {
  const storage: Record<string, string> = {};
  for (const [k, v] of Object.entries(allBigStorageEntries())) {
    if (isCacheKey(k)) continue;
    storage[k] = k === CALENDAR_ACCOUNTS_KEY ? scrubCalendarAccounts(v) : v;
  }
  if (typeof sessionStorage !== "undefined") {
    for (const k of atriumKeys(sessionStorage)) {
      if (isCacheKey(k)) continue;
      const v = sessionStorage.getItem(k);
      if (v != null) storage[`session:${k}`] = v;
    }
  }
  return {
    kind: PROFILE_KIND,
    app: "Atrium",
    version: APP_VERSION,
    savedAt: new Date().toISOString(),
    storage,
  };
}

export function downloadProfileBackup() {
  const file = collectProfileBackup();
  downloadText(`atrium-profile-${isoDate()}.json`, JSON.stringify(file, null, 2), "application/json");
}

export async function getBackupDefaultDir(): Promise<string | null> {
  if (!nativeWindows()) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const info = await invoke<{ defaultBackupDir?: string }>("state_info");
    return typeof info?.defaultBackupDir === "string" && info.defaultBackupDir.trim()
      ? info.defaultBackupDir.trim()
      : null;
  } catch {
    return null;
  }
}

export async function pickBackupFolder(initialDir?: string): Promise<string | null> {
  if (!nativeWindows()) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const picked = await invoke<string | null>("backup_pick_dir", {
      initialDir: initialDir?.trim() || null,
    });
    return typeof picked === "string" && picked.trim() ? picked.trim() : null;
  } catch {
    return null;
  }
}

export async function openBackupFolder(dir: string): Promise<boolean> {
  if (!nativeWindows() || !dir.trim()) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("backup_open_folder", { dir: dir.trim() });
    return true;
  } catch {
    return false;
  }
}

export async function pickProfileBackupFile(initialDir?: string): Promise<string | null> {
  if (!nativeWindows()) return null;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    const text = await invoke<string | null>("backup_pick_open_file", {
      initialDir: initialDir?.trim() || null,
    });
    return typeof text === "string" ? text : null;
  } catch {
    return null;
  }
}

type SaveFileHandle = {
  name?: string;
  createWritable: () => Promise<{ write: (data: string) => Promise<void>; close: () => Promise<void> }>;
};

export async function saveProfileBackup(opts?: {
  dir?: string;
  prompt?: boolean;
}): Promise<{ saved: boolean; path?: string; via: "file" | "dialog" | "picker" | "download" }> {
  const filename = `atrium-profile-${isoDate()}.json`;
  const json = JSON.stringify(collectProfileBackup(), null, 2);

  if (nativeWindows()) {
    const { invoke } = await import("@tauri-apps/api/core");
    if (opts?.prompt) {
      const path = await invoke<string | null>("backup_save_dialog", {
        defaultName: filename,
        initialDir: opts.dir?.trim() || null,
        text: json,
      });
      if (path) recordLastBackupAt();
      return { saved: Boolean(path), path: path ?? undefined, via: "dialog" };
    }
    const targetDir = opts?.dir?.trim() || (await getBackupDefaultDir());
    if (targetDir) {
      const path = await invoke<string>("backup_write_file", {
        dir: targetDir,
        filename,
        text: json,
      });
      recordLastBackupAt();
      return { saved: true, path, via: "file" };
    }
    downloadText(filename, json, "application/json");
    recordLastBackupAt();
    return { saved: true, via: "download" };
  }

  if (isMobileApp()) {
    downloadText(filename, json, "application/json");
    recordLastBackupAt();
    return { saved: true, via: "download" };
  }

  if (
    opts?.prompt &&
    typeof window !== "undefined" &&
    typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker === "function"
  ) {
    try {
      const picker = (window as unknown as {
        showSaveFilePicker: (opts: unknown) => Promise<SaveFileHandle>;
      }).showSaveFilePicker;
      const handle = await picker({
        suggestedName: filename,
        types: [{ description: "Atrium profile backup", accept: { "application/json": [".json"] } }],
      });
      const writable = await handle.createWritable();
      await writable.write(json);
      await writable.close();
      recordLastBackupAt();
      return { saved: true, path: handle.name || filename, via: "picker" };
    } catch (err) {
      if (err && typeof err === "object" && "name" in err && (err as { name?: string }).name === "AbortError") {
        return { saved: false, via: "picker" };
      }
      /* fall through to download */
    }
  }

  downloadText(filename, json, "application/json");
  recordLastBackupAt();
  return { saved: true, via: "download" };
}

export function parseProfileBackup(raw: string): ProfileBackup {
  const data = JSON.parse(raw) as Partial<ProfileBackup>;
  if (data.kind !== PROFILE_KIND || !data.storage || typeof data.storage !== "object") {
    throw new Error("Not an Atrium profile file");
  }
  return data as ProfileBackup;
}

export function wipeAtriumStorage() {
  clearBigStorage();
  if (typeof localStorage !== "undefined") {
    for (const k of atriumKeys(localStorage)) localStorage.removeItem(k);
  }
  if (typeof sessionStorage !== "undefined") {
    for (const k of atriumKeys(sessionStorage)) sessionStorage.removeItem(k);
  }
}

export function restoreProfileBackup(file: ProfileBackup) {
  const prevRev =
    typeof localStorage !== "undefined" ? Number(localStorage.getItem("atrium.v1.rev") || "0") || 0 : 0;
  wipeAtriumStorage();
  let backupRev = 0;
  const mirrorIdb = !isTauri();
  for (const [k, v] of Object.entries(file.storage)) {
    if (typeof v !== "string") continue;
    if (k.startsWith("session:atrium.")) {
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem(k.slice("session:".length), v);
      }
    } else if (k.startsWith("atrium.")) {
      if (k === "atrium.v1.rev") {
        backupRev = Math.max(backupRev, Number(v) || 0);
        continue;
      }
      writeBigItem(k, v, { mirrorIdb });
    }
  }
  // Keep rev strictly above both previous local/Rust rev and backup rev so restoreStateFromFile()
  // never overwrites the restored backup with pre-restore data on reload.
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem("atrium.v1.rev", String(Math.max(prevRev, backupRev) + 1));
    } catch {
      /* rev is mirrored by flushStateFile on Tauri */
    }
  }
}
