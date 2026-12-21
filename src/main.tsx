import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { parseFloatHash } from "./lib/desktop/native-float";
import { restoreFloatOverflowFromFile, restoreStateFromFile } from "./lib/state/state-file";
import "./styles.css";

const el = document.getElementById("atrium-root");
if (!el) {
  throw new Error("Atrium: #atrium-root missing");
}
const root = el;

// Auto-recover once if a rebuilt preview bundle invalidates a lazy-loaded JS chunk while the tab is open.
const CHUNK_RELOAD_KEY = "atrium.chunk-reload.v1";
window.addEventListener("vite:preloadError", (event) => {
  event.preventDefault();
  try {
    if (sessionStorage.getItem(CHUNK_RELOAD_KEY)) return;
    sessionStorage.setItem(CHUNK_RELOAD_KEY, String(Date.now()));
  } catch {
    /* private mode */
  }
  window.location.reload();
});
try {
  sessionStorage.removeItem(CHUNK_RELOAD_KEY);
} catch {
  /* ignore */
}

const flo = parseFloatHash();
const menuWindow = new URLSearchParams(location.search).get("float") === "menu";

// Main restores atrium.v1 from the app-data file (when newer) before the store is
// created, so app modules load only after that. Branch on float vs main so float
// windows don't evaluate the full AtriumApp graph (and Android never loads FloatShell).
async function boot() {
  if (menuWindow) {
    const { MenuWindow } = await import("./components/floats/menu-window");
    createRoot(root).render(<MenuWindow />);
    return;
  }
  if (!flo) await restoreStateFromFile();
  if (flo) {
    await restoreFloatOverflowFromFile();
    const [{ Providers }, { FloatShell }] = await Promise.all([
      import("./components/shell/providers"),
      import("./components/floats/float-shell"),
    ]);
    createRoot(root).render(
      <StrictMode>
        <Providers>
          <FloatShell kind={flo.kind} id={flo.id} />
        </Providers>
      </StrictMode>,
    );
    return;
  }
  const [{ Providers }, { AtriumApp }] = await Promise.all([
    import("./components/shell/providers"),
    import("./components/shell/atrium-app"),
  ]);
  createRoot(root).render(
    <StrictMode>
      <Providers>
        <AtriumApp />
      </Providers>
    </StrictMode>,
  );
}

void boot();
