import { isTauri } from "../core/http.ts";
import { nativeWindows } from "../core/platform.ts";
import type { DeskSnap } from "../state/widget-prefs.ts";
import { clampToMonitors, type Area } from "./desk-snap.ts";

export { isTauri };

const KEEP_KEY = "atrium.float.keep";

function keepCount() {
  try {
    if (typeof localStorage === "undefined") return 0;
    const n = Number(localStorage.getItem(KEEP_KEY) || "0");
    return Number.isFinite(n) && n > 0 ? n : 0;
  } catch {
    return 0;
  }
}

/** True while the main window is closing floats on purpose. Child realms share localStorage, not JS memory. */
export function floatKeepRequested() {
  return keepCount() > 0;
}

export function beginFloatKeep() {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(KEEP_KEY, String(keepCount() + 1));
  } catch {
    /* private mode */
  }
}

export function endFloatKeep() {
  try {
    if (typeof localStorage === "undefined") return;
    const n = keepCount() - 1;
    if (n <= 0) localStorage.removeItem(KEEP_KEY);
    else localStorage.setItem(KEEP_KEY, String(n));
  } catch {
    /* private mode */
  }
}

function releaseFloatKeepSoon() {
  if (typeof window === "undefined") {
    endFloatKeep();
    return;
  }
  window.setTimeout(() => endFloatKeep(), 400);
}

export function labelFor(kind: "note" | "widget", id: string) {
  const safe = id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 40) || "x";
  return `${kind}-${safe}`;
}

const goneWatch = new Set<string>();
let closingAll = false;

async function watchGone(label: string, win: { once: (ev: string, cb: () => void) => Promise<unknown> | unknown }, onGone?: () => void) {
  if (!onGone || goneWatch.has(label)) return;
  goneWatch.add(label);
  try {
    await win.once("tauri://destroyed", () => {
      goneWatch.delete(label);
      if (closingAll || floatKeepRequested()) return;
      onGone();
    });
  } catch {
    goneWatch.delete(label);
  }
}

export async function openNativeFloat(
  kind: "note" | "widget",
  id: string,
  opts: { x: number; y: number; w: number; h: number; title: string; pinned?: boolean; behind?: boolean; frame?: boolean },
  onGone?: () => void,
) {
  if (!nativeWindows()) return false;
  const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const label = labelFor(kind, id);
  const existing = await WebviewWindow.getByLabel(label);
  if (existing) {
    // Already open — do not show/focus. Switching sidebar tabs re-renders the
    // desk and used to steal OS focus, popping every float in front.
    void watchGone(label, existing, onGone);
    return true;
  }
  const q = new URLSearchParams({ float: kind, id });
  const w = Math.max(186, Math.round(opts.w));
  const h = Math.max(186, Math.round(opts.h));
  let x = Math.round(opts.x);
  let y = Math.round(opts.y);
  try {
    const { availableMonitors } = await import("@tauri-apps/api/window");
    const mons = await availableMonitors().catch(() => []);
    const areas: Area[] = mons.map((m) => {
      const sc = m.scaleFactor || 1;
      const wa = m.workArea ?? { position: m.position, size: m.size };
      return { x: wa.position.x / sc, y: wa.position.y / sc, w: wa.size.width / sc, h: wa.size.height / sc };
    });
    const clamped = clampToMonitors({ x, y, w, h }, areas);
    x = clamped.x;
    y = clamped.y;
  } catch {
    /* monitor API unavailable */
  }
  const win = new WebviewWindow(label, {
    url: `index.html?${q.toString()}`,
    title: opts.title || (kind === "note" ? "Note" : "Atrium"),
    width: w,
    height: h,
    x,
    y,
    decorations: false,
    // Frameless + transparent + CSS shadow (window shadow false so outer bounds never clip).
    transparent: true,
    shadow: false,
    alwaysOnTop: Boolean(opts.pinned) && !opts.behind,
    alwaysOnBottom: Boolean(opts.behind),
    skipTaskbar: true,
    resizable: true,
    focus: false,
    // Start hidden until frontend fires ready/reveal to prevent white/black creation flash.
    visible: false,
    dragDropEnabled: false,
  });
  void watchGone(label, win, onGone);
  return true;
}

/** Reveal a newly created detached float after first paint (eliminates WebView2 creation flash). */
export async function revealThisWindow() {
  if (!nativeWindows()) return;
  try {
    const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    await getCurrentWebviewWindow().show();
  } catch {
    /* ignore */
  }
}

/** Resize this detached float window to a size preset (logical px). */
export async function resizeThisWindow(w: number, h: number) {
  if (!nativeWindows()) return;
  try {
    const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const { LogicalSize } = await import("@tauri-apps/api/dpi");
    await getCurrentWebviewWindow().setSize(new LogicalSize(Math.round(w), Math.round(h)));
  } catch {
    /* ignore */
  }
}

export type NativeResizeDir =
  | "North"
  | "South"
  | "East"
  | "West"
  | "NorthWest"
  | "NorthEast"
  | "SouthWest"
  | "SouthEast";

/** Initiate an OS-native resize drag from an edge or corner of a frameless detached float. */
export async function startNativeResize(dir: NativeResizeDir) {
  if (!nativeWindows()) return;
  try {
    const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    await getCurrentWebviewWindow().startResizeDragging(dir);
  } catch {
    /* ignore */
  }
}

export async function closeNativeFloat(kind: "note" | "widget", id: string) {
  if (!nativeWindows()) return;
  beginFloatKeep();
  try {
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const win = await WebviewWindow.getByLabel(labelFor(kind, id));
    if (win) await win.close();
  } finally {
    releaseFloatKeepSoon();
  }
}

/** Close every child float. The store keeps which pads were up so the next open restores them. */
export async function closeAllNativeFloats(opts: { withMenu?: boolean } = {}) {
  if (!nativeWindows()) return;
  beginFloatKeep();
  try {
    const { getAllWebviewWindows, getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const self = getCurrentWebviewWindow().label;
    const all = await getAllWebviewWindows();
    await Promise.all(
      all.map(async (win) => {
        if (win.label === self) return;
        // Card 228: the shared ⋯ popup stays (hidden) unless the app is exiting.
        if (win.label === "menu" && !opts.withMenu) return;
        try {
          await win.close();
        } catch {
          /* already gone */
        }
      }),
    );
  } finally {
    releaseFloatKeepSoon();
  }
}

/**
 * Main window is going away: close the floats, wait until they are gone, then
 * drop the keep flag. The 400 ms release timer dies with the main window, which
 * left `atrium.float.keep` stuck in localStorage for every later session.
 */
export async function closeAllNativeFloatsForExit(timeoutMs = 1500) {
  if (!nativeWindows()) return;
  closingAll = true;
  await closeAllNativeFloats({ withMenu: true });
  try {
    const { getAllWebviewWindows, getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const self = getCurrentWebviewWindow().label;
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
      const all = await getAllWebviewWindows();
      if (all.every((w) => w.label === self)) break;
      await new Promise((r) => setTimeout(r, 50));
    }
  } catch {
    /* window list unavailable: clear anyway */
  }
  try {
    if (typeof localStorage !== "undefined") localStorage.removeItem(KEEP_KEY);
  } catch {
    /* private mode */
  }
}

/** Rejects Windows hidden/minimized sentinel coordinates (e.g. -32000,-32000) and degenerate sizes. */
export function isValidNativeBox(box: { x: number; y: number; w: number; h: number }): boolean {
  return (
    Number.isFinite(box.x) &&
    Number.isFinite(box.y) &&
    box.x > -10_000 &&
    box.y > -10_000 &&
    box.w >= 100 &&
    box.h >= 80
  );
}

/** Card 204 (Card 203 S3c): read every open float's box from main before closing, so a pending debounce is not lost. */
export async function captureFloatBoxes(): Promise<{ label: string; box: { x: number; y: number; w: number; h: number } }[]> {
  if (!nativeWindows()) return [];
  try {
    const { getAllWebviewWindows, getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const self = getCurrentWebviewWindow().label;
    const out: { label: string; box: { x: number; y: number; w: number; h: number } }[] = [];
    for (const w of await getAllWebviewWindows()) {
      if (w.label === self || w.label === "menu") continue;
      try {
        const [visible, minimized] = await Promise.all([
          w.isVisible().catch(() => true),
          w.isMinimized().catch(() => false),
        ]);
        if (!visible || minimized) continue;
        const scale = await w.scaleFactor();
        const pos = await w.outerPosition();
        const size = await w.innerSize();
        const box = {
          x: Math.round(pos.x / scale),
          y: Math.round(pos.y / scale),
          w: Math.round(size.width / scale),
          h: Math.round(size.height / scale),
        };
        if (isValidNativeBox(box)) out.push({ label: w.label, box });
      } catch {
        /* window already gone */
      }
    }
    return out;
  } catch {
    return [];
  }
}

export async function closeThisWindow() {
  if (!nativeWindows()) return;
  const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  await getCurrentWebviewWindow().close();
}

/**
 * Card 212: apply this widget's desk flags to its own window. Lock = click-through (the Rust tray /
 * Ctrl+Shift+F12 / Options can always clear it); behind and onTop are exclusive.
 */
export async function applyDeskFlags(f: { locked?: boolean; behind?: boolean; onTop?: boolean; frame?: boolean }) {
  if (!nativeWindows()) return;
  const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  const w = getCurrentWebviewWindow();
  await Promise.allSettled([
    w.setIgnoreCursorEvents(Boolean(f.locked)),
    f.behind ? w.setAlwaysOnTop(false).then(() => w.setAlwaysOnBottom(true)) : w.setAlwaysOnBottom(false).then(() => w.setAlwaysOnTop(Boolean(f.onTop))),
    // Shadows are rendered via CSS inside 8px transparent padding so OS window bounds never clip.
    w.setShadow(false),
  ]);
}

export async function setNativeAlwaysOnTop(on: boolean) {
  if (!nativeWindows()) return;
  const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
  await getCurrentWebviewWindow().setAlwaysOnTop(on);
}

/** Persist the last box then dock/close in the store when the OS chrome dismisses the window. */
export function watchNativeClose(onClose: () => void) {
  if (!nativeWindows()) return () => {};
  let un: (() => void) | undefined;
  let dead = false;
  void (async () => {
    const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const win = getCurrentWebviewWindow();
    const stop = await win.onCloseRequested(() => {
      if (dead || floatKeepRequested()) return;
      onClose();
    });
    if (dead) stop();
    else un = stop;
  })();
  return () => {
    dead = true;
    un?.();
  };
}

export function watchNativeBounds(onBox: (box: { x: number; y: number; w: number; h: number }) => void) {
  if (!nativeWindows()) return () => {};
  let dead = false;
  let timer = 0;
  let un1: (() => void) | undefined;
  let un2: (() => void) | undefined;
  let un3: (() => void) | undefined;
  void (async () => {
    const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const win = getCurrentWebviewWindow();
    const save = async () => {
      if (dead) return;
      try {
        const [visible, minimized] = await Promise.all([
          win.isVisible().catch(() => true),
          win.isMinimized().catch(() => false),
        ]);
        if (!visible || minimized) return;
        const scale = await win.scaleFactor();
        const pos = await win.outerPosition();
        const size = await win.innerSize();
        const box = {
          x: Math.round(pos.x / scale),
          y: Math.round(pos.y / scale),
          w: Math.round(size.width / scale),
          h: Math.round(size.height / scale),
        };
        if (isValidNativeBox(box)) onBox(box);
      } catch {
        /* window gone */
      }
    };
    const bump = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void save(), 160);
    };
    const stopMoved = await win.onMoved(bump);
    if (dead) stopMoved();
    else un1 = stopMoved;
    const stopResized = await win.onResized(bump);
    if (dead) stopResized();
    else un2 = stopResized;
    const stopDone = await win.listen("atrium:bounds-done", () => {
      window.clearTimeout(timer);
      void save();
    });
    if (dead) stopDone();
    else un3 = stopDone;
  })();
  return () => {
    dead = true;
    window.clearTimeout(timer);
    un1?.();
    un2?.();
    un3?.();
  };
}

/** Sync live native snapping mode across all open desktop float windows. */
export async function syncNativeSnapMode(mode: DeskSnap): Promise<void> {
  if (!nativeWindows()) return;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    await invoke("desk_set_snap_mode", { mode });
  } catch {
    /* ignore */
  }
}

/** Attach OS-native live snapping (WM_MOVING / WM_SIZING / WM_EXITSIZEMOVE on Windows). */
export async function attachNativeSnap(mode: DeskSnap): Promise<boolean> {
  if (!nativeWindows()) return false;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return Boolean(await invoke<boolean>("desk_attach_snap", { mode }));
  } catch {
    return false;
  }
}

/** Card 204: move this float to a snapped spot on its monitor's work area (logical px). */
export async function snapThisWindow(box: { x: number; y: number; w: number; h: number }, place: (box: { x: number; y: number; w: number; h: number }, area: { x: number; y: number; w: number; h: number }) => { x: number; y: number }) {
  if (!nativeWindows()) return;
  try {
    const { getCurrentWebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const { currentMonitor } = await import("@tauri-apps/api/window");
    const { LogicalPosition } = await import("@tauri-apps/api/dpi");
    const mon = await currentMonitor();
    if (!mon) return;
    const sc = mon.scaleFactor || 1;
    const wa = mon.workArea ?? { position: mon.position, size: mon.size };
    const area = { x: wa.position.x / sc, y: wa.position.y / sc, w: wa.size.width / sc, h: wa.size.height / sc };
    const to = place(box, area);
    if (Math.round(to.x) !== box.x || Math.round(to.y) !== box.y) await getCurrentWebviewWindow().setPosition(new LogicalPosition(Math.round(to.x), Math.round(to.y)));
  } catch {
    /* monitor unavailable */
  }
}

/** Move all open native floating windows to their reset coordinates ("Bring windows home"). */
export async function homeNativeFloats(items: { kind: "note" | "widget"; id: string; x: number; y: number }[]) {
  if (!nativeWindows()) return;
  try {
    const { WebviewWindow } = await import("@tauri-apps/api/webviewWindow");
    const { LogicalPosition } = await import("@tauri-apps/api/dpi");
    await Promise.all(
      items.map(async (it) => {
        const win = await WebviewWindow.getByLabel(labelFor(it.kind, it.id));
        if (!win) return;
        await win.unminimize().catch(() => {});
        await win.show().catch(() => {});
        await win.setPosition(new LogicalPosition(Math.round(it.x), Math.round(it.y))).catch(() => {});
      }),
    );
  } catch {
    /* ignore */
  }
}

export function parseFloatHash(href = typeof location !== "undefined" ? location.href : "") {
  try {
    const u = new URL(href, "https://atrium.local/");
    const kind = u.searchParams.get("float") || new URLSearchParams(u.hash.replace(/^#/, "")).get("float");
    const id = u.searchParams.get("id") || new URLSearchParams(u.hash.replace(/^#/, "")).get("id");
    if ((kind === "note" || kind === "widget") && id) return { kind: kind as "note" | "widget", id };
  } catch {
    /* ignore */
  }
  return null;
}
