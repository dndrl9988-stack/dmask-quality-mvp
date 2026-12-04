import test from "node:test";
import assert from "node:assert/strict";
import { assessModelReadiness } from "../src/readiness.js";

const approvedGate = {
  labelDefinitionApproved: true,
  minimumsApproved: true,
  testSetLocked: true,
  syntheticLotCount: 0,
  minimums: {
    train: { normal: 10, defect: 10 },
    validation: { normal: 5, defect: 5 },
    test: { normal: 5, defect: 5 },
  },
  counts: {
    train: { normal: 20, defect: 12 },
    validation: { normal: 8, defect: 7 },
    test: { normal: 8, defect: 6 },
  },
};

test("keeps AI acceptance on hold when label, minimum sample, or test-lock approval is missing", () => {
  const result = assessModelReadiness({
    ...approvedGate,
    labelDefinitionApproved: false,
    minimumsApproved: false,
    testSetLocked: false,
  });

  assert.equal(result.ready, false);
  assert.ok(result.reasons.includes("불량 라벨 기준이 승인되지 않았습니다."));
  assert.ok(result.reasons.includes("최소 표본 기준이 승인되지 않았습니다."));
  assert.ok(result.reasons.includes("최종 시험 로트가 잠기지 않았습니다."));
});

test("does not count synthetic lots toward model training or acceptance", () => {
  const result = assessModelReadiness({ ...approvedGate, syntheticLotCount: 6 });

  assert.equal(result.ready, false);
  assert.ok(result.reasons.includes("교육용 합성 로트는 학습·시험 표본으로 계산하지 않습니다."));
});

test("holds the model when any normal or defect class is below its approved minimum", () => {
  const result = assessModelReadiness({
    ...approvedGate,
    counts: {
      ...approvedGate.counts,
      test: { normal: 4, defect: 5 },
    },
  });

  assert.equal(result.ready, false);
  assert.ok(result.reasons.some((reason) => reason.includes("최종 시험") && reason.includes("정상")));
});

test("marks model validation ready only after all approved gates pass", () => {
  assert.deepEqual(assessModelReadiness(approvedGate), { ready: true, reasons: [] });
});

