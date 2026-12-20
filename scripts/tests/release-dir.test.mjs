import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { publishRelease, releasesDir } from "../release-dir.mjs";

test("releasesDir resolves to <root>/releases", () => {
  assert.equal(releasesDir("/repo/Atrium"), join("/repo/Atrium", "releases"));
});

test("publishRelease writes unified file, prunes old same-platform artifacts, keeps other platforms", () => {
  const dir = mkdtempSync(join(tmpdir(), "atrium-rel-"));
  try {
    const outDir = releasesDir(dir);
    const srcExe = join(dir, "Atrium_1.4.0_x64-setup.exe");
    writeFileSync(srcExe, "new-exe");

    // Pre-populate old windows installers and an android apk
    publishRelease({ src: srcExe, filename: "Atrium-1.3.0-windows-x64-setup.exe", outDir });
    publishRelease({ src: srcExe, filename: "Atrium_1.2.0_x64-setup.exe", outDir });
    publishRelease({ src: srcExe, filename: "Atrium-1.4.0-android-arm64.apk", outDir });

    const { dest, pruned } = publishRelease({
      src: srcExe,
      filename: "Atrium-1.4.0-windows-x64-setup.exe",
      prunePatterns: [/windows.*\.exe$/i, /x64-setup\.exe$/i],
      outDir,
    });

    assert.equal(dest, join(outDir, "Atrium-1.4.0-windows-x64-setup.exe"));
    assert.equal(readFileSync(dest, "utf8"), "new-exe");
    assert.deepEqual(pruned.sort(), ["Atrium-1.3.0-windows-x64-setup.exe", "Atrium_1.2.0_x64-setup.exe"]);
    assert.equal(existsSync(join(outDir, "Atrium-1.4.0-android-arm64.apk")), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
