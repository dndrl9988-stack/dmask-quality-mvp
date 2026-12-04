import test from "node:test";
import assert from "node:assert/strict";
import {
  applyLotCorrection,
  calculateMonthlyQuality,
  calculateQualitySummary,
  completeInspection,
  getStatusLabel,
  requestAdditionalInspection,
  seedDemoLots,
  validateLot,
} from "../src/quality.js";

function lot(overrides = {}) {
  return {
    lotId: "DM-TEST-001",
    materialLot: "MAT-TEST-01",
    productionDate: "2026-12-01",
    process: "forming",
    equipmentId: "성형기 1",
    shift: "주간",
    producedUnits: 1000,
    firstDefectUnits: 20,
    defectType: "융착 불량",
    status: "verified",
    manualReviewReason: "",
    actionNote: "검사 완료",
    isSynthetic: false,
    ...overrides,
  };
}

test("accepts a complete lot record with valid quantities", () => {
  assert.deepEqual(validateLot(lot()), []);
});

test("supports material input and automatic packaging process steps", () => {
  assert.deepEqual(validateLot(lot({ process: "input" })), []);
  assert.deepEqual(validateLot(lot({ process: "packaging" })), []);
});

test("rejects defect quantities greater than production and missing defect types", () => {
  const errors = validateLot(lot({ producedUnits: 10, firstDefectUnits: 11, defectType: "" }));
  assert.ok(errors.includes("불량 수량은 생산 수량보다 클 수 없습니다."));
  assert.ok(errors.includes("불량 수량이 있으면 불량 유형을 입력해 주세요."));
});

test("requires a reason when a person requests additional inspection", () => {
  const errors = validateLot(lot({ status: "inspectionRequested", manualReviewReason: " " }));
  assert.ok(errors.includes("추가 검사 요청 이유를 적어 주세요."));
});

test("prevents duplicate lot identifiers from entering the ledger", () => {
  const errors = validateLot(lot(), ["DM-TEST-001"]);
  assert.ok(errors.includes("이미 등록된 로트 번호입니다."));
});

test("KPI includes only verified lots and counts first defects once per product", () => {
  const lots = [
    lot({ lotId: "DM-1", producedUnits: 1000, firstDefectUnits: 20 }),
    lot({ lotId: "DM-2", producedUnits: 500, firstDefectUnits: 10 }),
    lot({ lotId: "DM-3", producedUnits: 300, firstDefectUnits: 12, status: "collecting" }),
    lot({ lotId: "DM-4", producedUnits: 400, firstDefectUnits: 18, status: "inspectionRequested", manualReviewReason: "조건 확인" }),
  ];

  assert.deepEqual(calculateQualitySummary(lots), {
    verifiedLots: 2,
    producedUnits: 1500,
    firstDefectUnits: 30,
    defectRate: 0.02,
    openInspectionRequests: 1,
  });
});

test("monthly KPI uses production date and omits unverified lots", () => {
  const lots = [
    lot({ lotId: "DM-SEP", productionDate: "2026-09-10", producedUnits: 1000, firstDefectUnits: 50 }),
    lot({ lotId: "DM-OCT", productionDate: "2026-10-10", producedUnits: 2000, firstDefectUnits: 80 }),
    lot({ lotId: "DM-NOV", productionDate: "2026-11-10", producedUnits: 1000, firstDefectUnits: 30, status: "collecting" }),
  ];

  assert.deepEqual(calculateMonthlyQuality(lots), [
    { month: "2026-09", lotCount: 1, producedUnits: 1000, firstDefectUnits: 50, defectRate: 0.05 },
    { month: "2026-10", lotCount: 1, producedUnits: 2000, firstDefectUnits: 80, defectRate: 0.04 },
  ]);
});

test("refuses to aggregate duplicate lot IDs instead of silently double-counting", () => {
  assert.throws(
    () => calculateQualitySummary([lot(), lot()]),
    /같은 로트 번호/,
  );
});

test("labels operator-requested inspection in plain shop-floor language without presenting a model prediction", () => {
  assert.equal(getStatusLabel("inspectionRequested"), "추가 검사 요청");
  assert.equal(getStatusLabel("collecting"), "검사 전");
  assert.equal(getStatusLabel("verified"), "검사 완료");
});

test("requires an operator reason to request additional inspection", () => {
  assert.throws(() => requestAdditionalInspection(lot({ status: "collecting" }), " "), /이유를 적어 주세요/);
});

test("records the inspection action before closing an additional inspection request", () => {
  const requested = requestAdditionalInspection(lot({ status: "collecting" }), "성형 조건 확인 필요", "2026-12-01T10:00:00.000Z");
  assert.equal(requested.status, "inspectionRequested");
  assert.equal(requested.manualReviewReason, "성형 조건 확인 필요");

  const completed = completeInspection(requested, "설비 설정을 확인하고 추가 검사 완료", "2026-12-01T10:45:00.000Z");
  assert.equal(completed.status, "verified");
  assert.equal(completed.actionNote, "설비 설정을 확인하고 추가 검사 완료");
  assert.equal(completed.inspectionCompletedAt, "2026-12-01T10:45:00.000Z");
});

test("does not close an inspection request without an action record", () => {
  const requested = requestAdditionalInspection(lot({ status: "collecting" }), "조건 재확인", "2026-12-01T10:00:00.000Z");
  assert.throws(() => completeInspection(requested, " "), /확인 내용과 조치를 적어 주세요/);
});

test("keeps before-and-after values and a reason for lot corrections", () => {
  const original = lot({ firstDefectUnits: 20, actionNote: "초기 검사 완료" });
  const corrected = applyLotCorrection(
    original,
    { firstDefectUnits: 25, defectType: "융착 불량" },
    "검사표 재대조",
    "2026-12-01T12:00:00.000Z",
  );

  assert.equal(corrected.firstDefectUnits, 25);
  assert.equal(corrected.correctionHistory.length, 1);
  assert.equal(corrected.correctionHistory[0].before.firstDefectUnits, 20);
  assert.equal(corrected.correctionHistory[0].after.firstDefectUnits, 25);
  assert.equal(corrected.correctionHistory[0].reason, "검사표 재대조");
  assert.equal(original.firstDefectUnits, 20);
});

test("does not permit undocumented lot corrections", () => {
  assert.throws(() => applyLotCorrection(lot(), { firstDefectUnits: 22 }, " "), /정정 사유/);
});

test("includes clearly synthetic demo lots that pass the same validation rules", () => {
  const lots = seedDemoLots();
  assert.equal(lots.length, 6);
  assert.ok(lots.every((entry) => entry.isSynthetic));
  assert.ok(lots.every((entry) => validateLot(entry).length === 0));
  assert.deepEqual(calculateQualitySummary(lots), {
    verifiedLots: 6,
    producedUnits: 3000000,
    firstDefectUnits: 150000,
    defectRate: 0.05,
    openInspectionRequests: 0,
  });
});

