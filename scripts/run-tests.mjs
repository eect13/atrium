#!/usr/bin/env node
/**
 * Cross-platform test runner for Atrium (Windows & POSIX).
 * Discovers all `src/**\/*.test.ts` and `scripts/**\/*.test.mjs` without relying on shell globs.
 */
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

function walk(dir, suffix, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) walk(full, suffix, out);
    else if (entry.name.endsWith(suffix)) out.push(relative(ROOT, full));
  }
  return out;
}

const mode = process.argv[2] || "all";

function runNode(args, label) {
  const res = spawnSync(process.execPath, args, { cwd: ROOT, stdio: "inherit" });
  if ((res.status ?? 1) !== 0) {
    console.error(`\n✗ ${label} failed (exit ${res.status ?? 1})`);
    process.exit(res.status ?? 1);
  }
}

if (mode === "src" || mode === "all") {
  const srcTests = walk(join(ROOT, "src"), ".test.ts").sort();
  if (!srcTests.length) {
    console.error("✗ No src/*.test.ts tests found.");
    process.exit(1);
  }
  runNode(["--experimental-strip-types", "--test", ...srcTests], "src tests");
}

if (mode === "scripts" || mode === "all") {
  const scriptTests = walk(join(ROOT, "scripts"), ".test.mjs").sort();
  if (!scriptTests.length) {
    console.error("✗ No scripts/*.test.mjs tests found.");
    process.exit(1);
  }
  runNode(["--test", ...scriptTests], "script tests");
}
