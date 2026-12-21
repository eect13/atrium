import assert from "node:assert/strict";
import { test } from "node:test";
import { resetBigStorageForTests, readBigItem } from "./big-storage.ts";
import { collectProfileBackup, formatBackupAge, parseProfileBackup, restoreProfileBackup, wipeAtriumStorage, PERSIST_KEY, PROFILE_KIND } from "./profile-desk.ts";

function mem() {
  const bag = new Map<string, string>();
  return {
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

test("wipeAtriumStorage drops only atrium.* keys", () => {
  const ls = mem();
  const ss = mem();
  (globalThis as { localStorage: Storage }).localStorage = ls as unknown as Storage;
  (globalThis as { sessionStorage: Storage }).sessionStorage = ss as unknown as Storage;
  ls.setItem(PERSIST_KEY, '{"notes":[]}');
  ls.setItem("atrium.win", "{}");
  ls.setItem("other.app", "keep");
  ss.setItem("atrium.news.snap", "{}");
  wipeAtriumStorage();
  assert.equal(ls.getItem(PERSIST_KEY), null);
  assert.equal(ls.getItem("atrium.win"), null);
  assert.equal(ls.getItem("other.app"), "keep");
  assert.equal(ss.getItem("atrium.news.snap"), null);
});

test("backup restore round-trips atrium keys and rejects junk", () => {
  const ls = mem();
  const ss = mem();
  (globalThis as { localStorage: Storage }).localStorage = ls as unknown as Storage;
  (globalThis as { sessionStorage: Storage }).sessionStorage = ss as unknown as Storage;
  ls.setItem(PERSIST_KEY, '{"view":"notes"}');
  const file = collectProfileBackup();
  assert.equal(file.kind, PROFILE_KIND);
  assert.equal(file.storage[PERSIST_KEY], '{"view":"notes"}');
  ls.setItem(PERSIST_KEY, "dirty");
  restoreProfileBackup(file);
  assert.equal(ls.getItem(PERSIST_KEY), '{"view":"notes"}');
  assert.throws(() => parseProfileBackup("{}"));
});

test("backup & restore round-trip overflowed >5 MB blobs cleanly when localStorage throws QuotaExceededError", () => {
  resetBigStorageForTests();
  const bag = new Map<string, string>();
  const ls = {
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
      if (v.length > 20) {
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
  const ss = mem();
  (globalThis as { localStorage: Storage }).localStorage = ls as unknown as Storage;
  (globalThis as { sessionStorage: Storage }).sessionStorage = ss as unknown as Storage;
  const bigPayload = JSON.stringify({ state: { notes: ["a".repeat(60)] } });
  const backup = {
    kind: PROFILE_KIND,
    app: "Atrium" as const,
    version: "1.4.0",
    savedAt: "2026-12-21T00:00:00.000Z",
    storage: { [PERSIST_KEY]: bigPayload, "atrium.v1.rev": "5" },
  };
  restoreProfileBackup(backup);
  assert.equal(ls.getItem(PERSIST_KEY), null);
  assert.equal(readBigItem(PERSIST_KEY), bigPayload);
  assert.equal(ls.getItem("atrium.v1.rev"), "6");
  const collected = collectProfileBackup();
  assert.equal(collected.storage[PERSIST_KEY], bigPayload);
  resetBigStorageForTests();
});

test("formatBackupAge covers never, just now, minutes, hours, days, and stale >14d", () => {
  const now = Date.parse("2026-12-21T12:00:00.000Z");
  assert.deepEqual(formatBackupAge(null, now), { label: "Never backed up on this device", stale: true });
  assert.deepEqual(formatBackupAge("not-a-date", now), { label: "Never backed up on this device", stale: true });
  assert.deepEqual(formatBackupAge("2026-12-21T11:59:30.000Z", now), { label: "Backed up just now", stale: false });
  assert.deepEqual(formatBackupAge("2026-12-21T11:45:00.000Z", now), { label: "Last backed up 15m ago", stale: false });
  assert.deepEqual(formatBackupAge("2026-12-21T07:00:00.000Z", now), { label: "Last backed up 5h ago", stale: false });
  assert.deepEqual(formatBackupAge("2026-12-18T12:00:00.000Z", now), { label: "Last backed up 3d ago", stale: false });
  assert.deepEqual(formatBackupAge("2026-12-01T12:00:00.000Z", now), {
    label: "Last backed up 20d ago — consider saving a fresh copy",
    stale: true,
  });
});
