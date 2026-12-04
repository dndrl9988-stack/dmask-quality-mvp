import test from "node:test";
import assert from "node:assert/strict";
import { applyLedgerEvent, createLedger } from "../src/ledger.js";

function newLot(lotId = "DM-LOT-101") {
  return {
    lotId,
    materialLot: "MAT-101",
    productionDate: "2026-12-04",
    process: "forming",
    equipmentId: "성형기 1",
    shift: "주간",
    producedUnits: 1000,
    firstDefectUnits: 0,
    defectType: "",
    status: "collecting",
    manualReviewReason: "",
    actionNote: "",
    isSynthetic: false,
  };
}

test("creates a ledger with an event log and immutable lot list", () => {
  const ledger = createLedger([newLot()]);

  assert.equal(ledger.lots.length, 1);
  assert.deepEqual(ledger.processedEventIds, []);
  assert.deepEqual(ledger.eventLog, []);
});

test("does not double-apply a replayed inspection request event", () => {
  const initial = createLedger([newLot()]);
  const event = {
    eventId: "evt-1001",
    type: "inspection.requested",
    lotId: "DM-LOT-101",
    occurredAt: "2026-12-04T10:00:00.000Z",
    payload: { reason: "조건 확인 필요" },
  };

  const first = applyLedgerEvent(initial, event);
  const replay = applyLedgerEvent(first.ledger, event);

  assert.equal(first.duplicate, false);
  assert.equal(replay.duplicate, true);
  assert.strictEqual(replay.ledger, first.ledger);
  assert.equal(replay.ledger.eventLog.length, 1);
  assert.equal(replay.ledger.lots[0].status, "inspectionRequested");
});

test("preserves corrections as versioned before-and-after evidence", () => {
  const initial = createLedger([newLot()]);
  const result = applyLedgerEvent(initial, {
    eventId: "evt-correct-1",
    type: "lot.corrected",
    lotId: "DM-LOT-101",
    occurredAt: "2026-12-04T10:30:00.000Z",
    actor: "품질 담당자",
    payload: {
      changes: { firstDefectUnits: 2, defectType: "융착 불량" },
      reason: "검사표 재대조",
    },
  });

  assert.equal(result.ledger.lots[0].firstDefectUnits, 2);
  assert.equal(result.ledger.lots[0].correctionHistory[0].before.firstDefectUnits, 0);
  assert.equal(result.ledger.eventLog[0].actor, "품질 담당자");
  assert.equal(initial.lots[0].firstDefectUnits, 0);
});

test("rejects events without an id or with an unknown lot", () => {
  const initial = createLedger([newLot()]);

  assert.throws(() => applyLedgerEvent(initial, { type: "inspection.requested" }), /이벤트 ID/);
  assert.throws(
    () => applyLedgerEvent(initial, {
      eventId: "evt-unknown",
      type: "inspection.requested",
      lotId: "MISSING",
      payload: { reason: "확인" },
    }),
    /로트를 찾을 수 없습니다/,
  );
});

