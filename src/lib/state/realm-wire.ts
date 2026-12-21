/**
 * Card 204/206: Tauri transport for realm-sync. Floats emit patches to "main"; main merges them
 * (id lists by id), holding any that arrive while it is hydrating. Every realm reloads `atrium.v1`
 * on the `storage` event (also covers two browser tabs).
 */
import { nativeWindows } from "../core/platform";
import { hydrateBigStorageFromIdb, isOverflowKey } from "./big-storage";
import { mirrorStateToFile, restoreFloatOverflowFromFile } from "./state-file";
import { applyRealmPatch, FLUSH_EVENT, PATCH_EVENT, patchGate, READY_EVENT, realmRole, realmStorage, STATE_REV_EVENT, type Patch, type RealmStorage } from "./realm-sync";

export { realmRole };

const STATE_REV_CHANNEL = "atrium.state-rev";
let floatStorage: RealmStorage | null = null;
let stateRevChannel: BroadcastChannel | null = null;
let stateRevSeq = 0;

function getStateRevChannel(): BroadcastChannel | null {
  if (typeof window === "undefined" || typeof BroadcastChannel === "undefined") return null;
  if (!stateRevChannel) {
    try {
      stateRevChannel = new BroadcastChannel(STATE_REV_CHANNEL);
    } catch {
      stateRevChannel = null;
    }
  }
  return stateRevChannel;
}

function broadcastStateRev() {
  stateRevSeq += 1;
  if (nativeWindows()) {
    void import("@tauri-apps/api/event").then(({ emit }) => emit(STATE_REV_EVENT, stateRevSeq)).catch(() => {});
  } else {
    try {
      getStateRevChannel()?.postMessage({ rev: stateRevSeq, overflow: isOverflowKey("atrium.v1") });
    } catch {
      /* ignore */
    }
  }
}

/** The store's storage: wraps the float side so a reloaded main can ask for unseen patches. */
export function realmStorageWired(base: Parameters<typeof realmStorage>[0]) {
  // Card 208: main (sole writer) also mirrors each save to the app-data file (Tauri only) and signals overflow listeners.
  const wrapped: typeof base =
    realmRole() === "main"
      ? {
          ...base,
          setItem: (k, v) => {
            const r = base.setItem(k, v);
            if (k === "atrium.v1") {
              mirrorStateToFile(v);
              broadcastStateRev();
            }
            return r;
          },
        }
      : base;
  const s = realmStorage(wrapped, realmRole(), sendPatchToMain);
  if (realmRole() === "float") floatStorage = s;
  return s;
}

export function sendPatchToMain(patch: Patch) {
  if (!nativeWindows()) return;
  void import("@tauri-apps/api/event").then(({ emitTo }) => emitTo("main", PATCH_EVENT, patch)).catch(() => {});
}

type PersistStore = {
  getState: () => object;
  setState: (patch: object) => void;
  persist: { rehydrate: () => Promise<void> | void; hasHydrated: () => boolean; onFinishHydration: (fn: () => void) => () => void };
};

/** Main: apply float patches. All realms: reload when another realm/tab wrote the blob (including >5MB overflow). */
export function startRealmSync(store: PersistStore, onFlush?: () => Promise<void> | void) {
  const gate = patchGate((p) => store.setState(applyRealmPatch(store.getState() as Record<string, unknown>, p)));
  const onStorage = (e: StorageEvent) => {
    if (e.key === "atrium.v1") void gate.during(() => store.persist.rehydrate());
  };
  window.addEventListener("storage", onStorage);
  const offs: (() => void)[] = [];
  if (nativeWindows()) {
    const main = realmRole() === "main";
    void import("@tauri-apps/api/event")
      .then(async ({ emit, listen }) => {
        if (main) {
          // R6: hold patches until the first hydrate has finished.
          if (!store.persist.hasHydrated()) void gate.during(() => new Promise<void>((r) => { const off = store.persist.onFinishHydration(() => { off(); r(); }); }));
          offs.push(await listen<Patch>(PATCH_EVENT, (e) => gate.push(e.payload)));
          if (onFlush) offs.push(await listen(FLUSH_EVENT, () => void onFlush()));
          await emit(READY_EVENT);
        } else {
          offs.push(await listen(READY_EVENT, () => floatStorage?.resend?.()));
          offs.push(
            await listen(STATE_REV_EVENT, () => {
              if (typeof localStorage !== "undefined" && localStorage.getItem("atrium.v1") === null) {
                void gate.during(async () => {
                  await restoreFloatOverflowFromFile();
                  await store.persist.rehydrate();
                });
              }
            }),
          );
        }
      })
      .catch(() => {
        /* no event bridge */
      });
  } else {
    const ch = getStateRevChannel();
    if (ch) {
      const onMsg = (ev: MessageEvent<{ overflow?: boolean }>) => {
        if (ev.data?.overflow || (typeof localStorage !== "undefined" && localStorage.getItem("atrium.v1") === null)) {
          void gate.during(async () => {
            await hydrateBigStorageFromIdb();
            await store.persist.rehydrate();
          });
        }
      };
      ch.addEventListener("message", onMsg);
      offs.push(() => ch.removeEventListener("message", onMsg));
    }
  }
  return () => {
    window.removeEventListener("storage", onStorage);
    for (const off of offs) off();
  };
}
