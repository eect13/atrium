/**
 * Card 212 (Form 209): per-widget desk flags. Keep on top and Stay behind are mutually exclusive.
 */
import type { FloatWin } from "../core/types";
import type { DeskNew } from "../state/widget-prefs";

export type DeskFlags = Pick<FloatWin, "locked" | "behind" | "frame" | "onTop" | "ghost">;

/** Flags a new widget starts with (only the ones that are on, so old saves stay identical). */
export function newDeskFlags(d: DeskNew): DeskFlags {
  return { ...(d.lock ? { locked: true } : {}), ...(d.behind ? { behind: true } : {}), ...(d.frame ? { frame: true } : {}) };
}

/** Toggle one flag; Keep on top ↔ Stay behind and Ghost ↔ Frame are mutually exclusive. */
export function toggleDeskFlag(w: DeskFlags, key: "locked" | "behind" | "frame" | "onTop" | "ghost"): DeskFlags {
  const on = !w[key];
  if (key === "behind" && on) return { behind: true, onTop: false };
  if (key === "onTop" && on) return { onTop: true, behind: false };
  if (key === "ghost" && on) return { ghost: true, frame: false };
  if (key === "frame" && on) return { frame: true, ghost: false };
  return { [key]: on };
}
