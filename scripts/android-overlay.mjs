#!/usr/bin/env node
// Copy tracked Android sources over the generated project (src-tauri/gen/android is git-ignored)
// and harden AndroidManifest.xml (android:allowBackup="false" so hardware-bound keystore blobs
// are never backed up across devices).
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
export const OVERLAY = [
  [
    "src-tauri/android/MainActivity.kt",
    "src-tauri/gen/android/app/src/main/java/app/atrium/desktop/MainActivity.kt",
  ],
];

export function hardenAndroidManifest(root = ROOT) {
  const manifestPath = join(root, "src-tauri/gen/android/app/src/main/AndroidManifest.xml");
  if (!existsSync(manifestPath)) return false;
  const raw = readFileSync(manifestPath, "utf8");
  if (/android:allowBackup\s*=\s*"false"/.test(raw)) return false;
  let next = raw;
  if (/android:allowBackup\s*=\s*"true"/.test(next)) {
    next = next.replace(/android:allowBackup\s*=\s*"true"/, 'android:allowBackup="false"');
  } else {
    next = next.replace(/<application\b/, '<application android:allowBackup="false"');
  }
  if (next !== raw) {
    writeFileSync(manifestPath, next, "utf8");
    return true;
  }
  return false;
}

export function applyOverlay(root = ROOT) {
  if (!existsSync(join(root, "src-tauri/gen/android"))) return [];
  const done = [];
  for (const [from, to] of OVERLAY) {
    mkdirSync(dirname(join(root, to)), { recursive: true });
    copyFileSync(join(root, from), join(root, to));
    done.push(to);
  }
  if (hardenAndroidManifest(root)) {
    done.push("src-tauri/gen/android/app/src/main/AndroidManifest.xml (allowBackup=false)");
  }
  return done;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const done = applyOverlay();
  console.log(
    done.length
      ? `android overlay: ${done.join(", ")}`
      : "android overlay: no gen/android (run tauri android init first)",
  );
}
