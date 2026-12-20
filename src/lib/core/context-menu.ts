export type ContextPoint = { x: number; y: number };

/**
 * Allows Atrium's right-click context menu on widget cards, floats, and notes
 * while preserving native browser right-click inside inputs, textareas, selects,
 * contentEditable note bodies, external links, active text selections, and Shift+Right-Click.
 */
export function shouldOpenContextMenu(e: { shiftKey?: boolean; target: EventTarget | null }): boolean {
  if (e.shiftKey) return false;
  if (typeof HTMLElement !== "undefined" && e.target instanceof HTMLElement) {
    if (e.target.closest('input, textarea, select, [contenteditable="true"], a[href]')) return false;
  }
  if (typeof window !== "undefined") {
    const sel = window.getSelection?.()?.toString().trim();
    if (sel) return false;
  }
  return true;
}
