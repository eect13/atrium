/**
 * Single unified output directory (`releases/`) inside the Atrium repo root.
 * Keeps one clean versioned artifact per platform and prunes older platform artifacts.
 */
import { copyFileSync, existsSync, mkdirSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";

export function releasesDir(root) {
  return join(root, "releases");
}

/**
 * Copy `src` into `outDir/filename` and prune any older files matching `prunePatterns`
 * whose name differs from `filename`. Returns `{ dest, pruned }`.
 */
export function publishRelease({ src, filename, prunePatterns = [], outDir }) {
  mkdirSync(outDir, { recursive: true });
  const pruned = [];
  if (existsSync(outDir) && prunePatterns.length > 0) {
    for (const entry of readdirSync(outDir)) {
      if (entry === filename) continue;
      if (prunePatterns.some((re) => re.test(entry))) {
        unlinkSync(join(outDir, entry));
        pruned.push(entry);
      }
    }
  }
  const dest = join(outDir, filename);
  copyFileSync(src, dest);
  return { dest, pruned };
}
