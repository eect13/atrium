/**
 * What Android Back closes, in priority order:
 *   1. Open overflow menu / note color or delete popover / WhyThis dialog
 *   2. Open inline ConfirmRow
 *   3. Nav drawer
 *   4. Open Sheet or Dialog (Radix layer)
 * Returns true when something was dismissed (MainActivity then keeps the app open).
 */
export function androidBack(drawerOpen: boolean, closeDrawer: () => void, doc: Document = document): boolean {
  const esc = () =>
    doc.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));

  const popup = doc.querySelector?.<HTMLElement>("[data-overflow-menu], [data-desk-menu], [data-why-popover]");
  if (popup) {
    esc();
    return true;
  }

  const confirmCancel = doc.querySelector?.<HTMLButtonElement>("[data-confirm-open] [data-confirm-cancel]");
  if (confirmCancel) {
    confirmCancel.click();
    return true;
  }

  if (drawerOpen) {
    closeDrawer();
    return true;
  }

  const open = (kind: string) =>
    doc.querySelectorAll(`[data-atrium-layer="${kind}"][data-state="open"]`).length > 0;
  if (open("sheet") || open("dialog")) {
    esc();
    return true;
  }
  return false;
}
