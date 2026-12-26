#!/usr/bin/env node
/**
 * Windows NSIS packer for Atrium (Tauri 2).
 *   node scripts/deploy.mjs
 * Outputs one clean installer into `releases/Atrium-<version>-windows-x64-setup.exe`
 * and prunes any older Windows installer artifacts in `releases/`.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir, platform } from "node:os";
import { publishRelease, releasesDir } from "./release-dir.mjs";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const WIN = platform() === "win32";
const OUT = releasesDir(ROOT);
const NSIS = join(ROOT, "src-tauri", "target", "release", "bundle", "nsis");

function fail(msg) {
  console.error(`\n✗ ${msg}`);
  process.exit(1);
}

function run(cmd, args, env = process.env) {
  const r = spawnSync(cmd, args, { cwd: ROOT, stdio: "inherit", env, shell: WIN, windowsHide: true });
  return r.status ?? 1;
}

const cargoBin = join(homedir(), ".cargo", "bin");
const env = {
  ...process.env,
  PATH: `${cargoBin}${WIN ? ";" : ":"}${process.env.PATH || ""}`,
  TAURI_ENV_PLATFORM: process.env.TAURI_ENV_PLATFORM || "windows",
};

if (!existsSync(join(ROOT, "node_modules"))) {
  console.log("npm install…");
  if (run(WIN ? "npm.cmd" : "npm", ["install"], env) !== 0) fail("npm install failed");
}

const npx = WIN ? "npx.cmd" : "npx";
const gitSha = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: ROOT, encoding: "utf8", windowsHide: true }).stdout?.trim() || "unknown";
const gitDirty = Boolean(spawnSync("git", ["status", "--porcelain"], { cwd: ROOT, encoding: "utf8", windowsHide: true }).stdout?.trim());
console.log(`\nAtrium — Windows NSIS via Tauri 2 (git ${gitSha}${gitDirty ? ", dirty" : ""})\n`);
if (gitDirty) console.warn("⚠ Working tree has uncommitted changes — consider committing before shipping this installer.\n");
if (run(npx, ["tauri", "build", "--bundles", "nsis"], env) !== 0) fail("tauri build failed");

const PKG_VERSION = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).version;

if (!existsSync(NSIS)) fail(`No NSIS output at ${NSIS}`);
const exes = readdirSync(NSIS).filter(
  (f) => (f.endsWith("-setup.exe") || f.endsWith("_x64-setup.exe")) && f.includes(`_${PKG_VERSION}_`),
);
if (!exes.length) fail(`No setup exe for v${PKG_VERSION} in NSIS folder`);

const filename = `Atrium-${PKG_VERSION}-windows-x64-setup.exe`;
const { dest, pruned } = publishRelease({
  src: join(NSIS, exes[0]),
  filename,
  prunePatterns: [/^Atrium.*windows.*\.exe$/i, /^Atrium.*x64-setup\.exe$/i],
  outDir: OUT,
});
for (const old of pruned) console.log(`  pruned old ${old}`);
console.log(`  ${dest}`);
console.log("\nDone. Windows installer ready in releases\\.");
