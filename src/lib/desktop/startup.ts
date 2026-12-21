/** Per-user Windows login auto-start (HKCU Run key). No-op off desktop Tauri. */
import { nativeWindows } from "../core/platform.ts";

export type StartupState = {
  supported: boolean;
  enabled: boolean;
  minimized: boolean;
};

const UNSUPPORTED: StartupState = { supported: false, enabled: false, minimized: false };

export async function getWindowsStartup(): Promise<StartupState> {
  if (!nativeWindows()) return UNSUPPORTED;
  try {
    const { invoke } = await import("@tauri-apps/api/core");
    return await invoke<StartupState>("startup_get");
  } catch {
    return UNSUPPORTED;
  }
}

export async function setWindowsStartup(enabled: boolean, minimized: boolean): Promise<StartupState> {
  if (!nativeWindows()) return UNSUPPORTED;
  const { invoke } = await import("@tauri-apps/api/core");
  return await invoke<StartupState>("startup_set", { enabled, minimized });
}
