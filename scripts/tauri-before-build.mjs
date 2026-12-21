#!/usr/bin/env node
/**
 * Tauri hooks (cwd-safe).
 *   node scripts/tauri-before-build.mjs          # Vite SPA for desktop/android
 *   node scripts/tauri-before-build.mjs bundle   # after cargo
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const DIST = process.env.ATRIUM_OUT_DIR || join(ROOT, "dist");
const INDEX = join(DIST, "index.html");
const phase = process.argv[2] === "bundle" ? "bundle" : "frontend";

function fail(msg) {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}

function banner(title, body) {
  console.log(`
========================================
 ${title}
========================================
${body}`);
}

if (phase === "bundle") {
  banner(
    "Atrium — phase 3/3: write installers",
    "  Rust finished. Packing NSIS next.\n",
  );
  process.exit(0);
}

banner("Atrium — phase 1/3: pack the UI", "  Vite SPA build -> dist/.\n");

const tauriEnv = {
  ...process.env,
  TAURI_ENV_PLATFORM:
    process.env.TAURI_ENV_PLATFORM || process.env.TAURI_PLATFORM || process.env.TAURI_ENV_FAMILY || "desktop",
};

const viteBin = join(ROOT, "node_modules", "vite", "bin", "vite.js");
const vite = spawnSync(process.execPath, [viteBin, "build"], {
  cwd: ROOT,
  stdio: "inherit",
  env: tauriEnv,
  windowsHide: true,
});
if ((vite.status ?? 1) !== 0) fail("Vite build failed.");

if (!existsSync(INDEX)) fail("dist/index.html missing after Vite build.");
const html = readFileSync(INDEX, "utf8");
if (!html.includes("atrium-root") || !/assets\/[^"' ]+\.js/.test(html)) {
  fail("dist/index.html does not look like the Atrium shell.");
}

// Android-native sources live in src-tauri/android (tracked); copy into gen/android.
if (/^android$/i.test(tauriEnv.TAURI_ENV_PLATFORM)) {
  const overlay = spawnSync(process.execPath, [join(ROOT, "scripts", "android-overlay.mjs")], {
    cwd: ROOT,
    stdio: "inherit",
    env: tauriEnv,
    windowsHide: true,
  });
  if ((overlay.status ?? 1) !== 0) fail("Could not apply the Android overlay (src-tauri/android).");
}

banner("Atrium — phase 2/3: compile Rust", "  cargo / tauri continues after this script exits.\n");
