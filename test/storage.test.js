import test from "node:test";
import assert from "node:assert/strict";
import { loadLedger, saveLedger } from "../src/storage.js";

function memoryStorage(initial = {}) {
  const values = new Map(Object.entries(initial));
  return {
    getItem(key) { return values.get(key) ?? null; },
    setItem(key, value) { values.set(key, value); },
    removeItem(key) { values.delete(key); },
  };
}

test("loads the synthetic ledger when the browser has no saved ledger", () => {
  const storage = memoryStorage();
  const result = loadLedger(storage);

  assert.equal(result.source, "synthetic-demo");
  assert.ok(result.ledger.lots.every((lot) => lot.isSynthetic));
});

test("round-trips a user ledger through browser storage", () => {
  const storage = memoryStorage();
  const ledger = {
    lots: [{ lotId: "DM-USER-1", isSynthetic: false }],
    processedEventIds: ["evt-1"],
    eventLog: [{ eventId: "evt-1", type: "lot.created" }],
  };

  saveLedger(storage, ledger);

  assert.deepEqual(loadLedger(storage), { ledger, source: "saved" });
});

test("does not overwrite unparseable browser data with demo records", () => {
  const storage = memoryStorage({ "dmask-quality-ledger-v1": "{broken" });

  assert.throws(() => loadLedger(storage), /저장된 기록을 읽을 수 없습니다/);
  assert.equal(storage.getItem("dmask-quality-ledger-v1"), "{broken");
});

