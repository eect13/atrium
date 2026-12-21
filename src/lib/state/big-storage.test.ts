import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allBigStorageEntries,
  bigStorageBytes,
  clearBigStorage,
  readBigItem,
  resetBigStorageForTests,
  writeBigItem,
} from "./big-storage.ts";
import { resetStorageQuotaForTests } from "./quota.ts";

function quotaStorage(maxLen: number) {
  const bag = new Map<string, string>();
  return {
    bag,
    get length() {
      return bag.size;
    },
    key(i: number) {
      return [...bag.keys()][i] ?? null;
    },
    getItem(k: string) {
      return bag.has(k) ? bag.get(k)! : null;
    },
    setItem(k: string, v: string) {
      if (v.length > maxLen) {
        const err = new Error("quota");
        err.name = "QuotaExceededError";
        throw err;
      }
      bag.set(k, v);
    },
    removeItem(k: string) {
      bag.delete(k);
    },
    clear() {
      bag.clear();
    },
  };
}

test("writeBigItem overflows seamlessly on QuotaExceededError and never serves stale localStorage", () => {
  resetBigStorageForTests();
  resetStorageQuotaForTests();
  const prev = (globalThis as { localStorage?: Storage }).localStorage;
  const ls = quotaStorage(10);
  (globalThis as { localStorage: Storage }).localStorage = ls as unknown as Storage;
  try {
    assert.equal(writeBigItem("atrium.v1", "small"), true);
    assert.equal(readBigItem("atrium.v1"), "small");

    // Overflow removes stale copy so readBigItem returns the full large payload
    const large = "X".repeat(50);
    assert.equal(writeBigItem("atrium.v1", large), false);
    assert.equal(ls.getItem("atrium.v1"), null);
    assert.equal(readBigItem("atrium.v1"), large);

    // Other small keys stay in localStorage; entries and bytes merge without double counting
    assert.equal(writeBigItem("atrium.win", "ab"), true);
    ls.setItem("other.key", "z");
    const entries = allBigStorageEntries();
    assert.deepEqual(entries, { "atrium.v1": large, "atrium.win": "ab" });
    const expectedChars = "atrium.v1".length + large.length + "atrium.win".length + 2 + "other.key".length + 1;
    assert.equal(bigStorageBytes(), expectedChars * 2);

    // Clear wipes overflow entries
    clearBigStorage();
    assert.equal(readBigItem("atrium.v1"), null);
  } finally {
    resetBigStorageForTests();
    if (prev) (globalThis as { localStorage?: Storage }).localStorage = prev;
    else delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
