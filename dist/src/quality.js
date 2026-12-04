const VALID_PROCESSES = new Set(["input", "forming", "production", "sealing", "packaging"]);
const VALID_STATUSES = new Set(["collecting", "inspectionRequested", "verified"]);

const STATUS_LABELS = Object.freeze({
  collecting: "검사 전",
  inspectionRequested: "추가 검사 요청",
  verified: "검사 완료",
});

function isValidDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.valueOf()) && parsed.toISOString().slice(0, 10) === value;
}

function assertUniqueLots(lots) {
  const seen = new Set();

  for (const lot of lots) {
    const id = String(lot?.lotId ?? "").trim();
    if (!id) continue;
    if (seen.has(id)) {
      throw new Error(`같은 로트 번호가 있어 생산 합계를 계산하지 않았습니다: ${id}`);
    }
    seen.add(id);
  }
}

export function validateLot(lot, existingIds = []) {
  const errors = [];
  const existingIdSet = new Set(existingIds.map((id) => String(id).trim()));
  const lotId = String(lot?.lotId ?? "").trim();
  const producedUnits = lot?.producedUnits;
  const firstDefectUnits = lot?.firstDefectUnits;

  if (!lotId) errors.push("로트 번호를 입력해 주세요.");
  else if (existingIdSet.has(lotId)) errors.push("이미 등록된 로트 번호입니다.");

  if (!String(lot?.materialLot ?? "").trim()) errors.push("원단 로트를 입력해 주세요.");
  if (!isValidDate(lot?.productionDate)) errors.push("생산일을 확인해 주세요.");
  if (!VALID_PROCESSES.has(lot?.process)) errors.push("공정을 선택해 주세요.");
  if (!String(lot?.equipmentId ?? "").trim()) errors.push("설비를 입력해 주세요.");
  if (!String(lot?.shift ?? "").trim()) errors.push("작업조를 입력해 주세요.");

  if (!Number.isSafeInteger(producedUnits) || producedUnits <= 0) {
    errors.push("생산 수량은 1 이상의 정수여야 합니다.");
  }
  if (!Number.isSafeInteger(firstDefectUnits) || firstDefectUnits < 0) {
    errors.push("최초 확인 불량 수량은 0 이상의 정수여야 합니다.");
  } else if (Number.isSafeInteger(producedUnits) && firstDefectUnits > producedUnits) {
    errors.push("불량 수량은 생산 수량보다 클 수 없습니다.");
  }

  if (firstDefectUnits > 0 && !String(lot?.defectType ?? "").trim()) {
    errors.push("불량 수량이 있으면 불량 유형을 입력해 주세요.");
  }
  if (!VALID_STATUSES.has(lot?.status)) errors.push("검사 상태를 선택해 주세요.");
  if (lot?.status === "inspectionRequested" && !String(lot?.manualReviewReason ?? "").trim()) {
    errors.push("추가 검사 요청 이유를 적어 주세요.");
  }
  if (lot?.status === "verified" && !String(lot?.actionNote ?? "").trim()) {
    errors.push("검사 결과와 조치 내용을 적어 주세요.");
  }

  return errors;
}

export function calculateQualitySummary(lots) {
  assertUniqueLots(lots);
  const verifiedLots = lots.filter((lot) => lot.status === "verified");
  const producedUnits = verifiedLots.reduce((sum, lot) => sum + lot.producedUnits, 0);
  const firstDefectUnits = verifiedLots.reduce((sum, lot) => sum + lot.firstDefectUnits, 0);

  return {
    verifiedLots: verifiedLots.length,
    producedUnits,
    firstDefectUnits,
    defectRate: producedUnits === 0 ? null : firstDefectUnits / producedUnits,
    openInspectionRequests: lots.filter((lot) => lot.status === "inspectionRequested").length,
  };
}

export function calculateMonthlyQuality(lots) {
  assertUniqueLots(lots);
  const monthly = new Map();

  for (const lot of lots) {
    if (lot.status !== "verified") continue;

    const month = lot.productionDate.slice(0, 7);
    const current = monthly.get(month) ?? {
      month,
      lotCount: 0,
      producedUnits: 0,
      firstDefectUnits: 0,
      defectRate: null,
    };

    current.lotCount += 1;
    current.producedUnits += lot.producedUnits;
    current.firstDefectUnits += lot.firstDefectUnits;
    current.defectRate = current.firstDefectUnits / current.producedUnits;
    monthly.set(month, current);
  }

  return [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function getStatusLabel(status) {
  return STATUS_LABELS[status] ?? "상태 확인 필요";
}

export function requestAdditionalInspection(lot, reason, changedAt = new Date().toISOString()) {
  const normalizedReason = String(reason ?? "").trim();
  if (!normalizedReason) throw new Error("추가 검사가 필요한 이유를 적어 주세요.");
  if (lot.status === "verified") throw new Error("검사 완료 로트는 추가 검사 요청 상태로 되돌릴 수 없습니다.");

  return {
    ...lot,
    status: "inspectionRequested",
    manualReviewReason: normalizedReason,
    actionNote: "",
    statusUpdatedAt: changedAt,
  };
}

export function completeInspection(lot, actionNote, changedAt = new Date().toISOString()) {
  const normalizedNote = String(actionNote ?? "").trim();
  if (lot.status !== "inspectionRequested") throw new Error("추가 검사 요청 상태의 로트만 완료 처리할 수 있습니다.");
  if (!normalizedNote) throw new Error("검사를 마치기 전에 확인 내용과 조치를 적어 주세요.");

  return {
    ...lot,
    status: "verified",
    actionNote: normalizedNote,
    inspectionCompletedAt: changedAt,
    statusUpdatedAt: changedAt,
  };
}

export function applyLotCorrection(lot, changes, reason, changedAt = new Date().toISOString()) {
  const normalizedReason = String(reason ?? "").trim();
  if (!normalizedReason) throw new Error("로트 정정 사유를 입력해 주세요.");

  const correctableFields = [
    "materialLot",
    "productionDate",
    "process",
    "equipmentId",
    "shift",
    "producedUnits",
    "firstDefectUnits",
    "defectType",
    "manualReviewReason",
    "actionNote",
  ];
  const before = {};
  const after = {};
  const appliedChanges = {};

  for (const field of correctableFields) {
    if (!(field in changes) || Object.is(lot[field], changes[field])) continue;
    before[field] = lot[field];
    after[field] = changes[field];
    appliedChanges[field] = changes[field];
  }

  if (Object.keys(appliedChanges).length === 0) {
    throw new Error("저장할 변경 사항이 없습니다.");
  }

  const correction = {
    reason: normalizedReason,
    changedAt,
    before,
    after,
  };

  return {
    ...lot,
    ...appliedChanges,
    correctionHistory: [...(lot.correctionHistory ?? []), correction],
    lastCorrectedAt: changedAt,
  };
}

export function seedDemoLots() {
  const rows = [
    ["2026-09-07", "DM-2026-09-A", "MAT-SYN-0901", "성형기 1", 24500],
    ["2026-09-22", "DM-2026-09-B", "MAT-SYN-0902", "성형기 2", 24500],
    ["2026-10-08", "DM-2026-10-A", "MAT-SYN-1001", "성형기 1", 25000],
    ["2026-10-21", "DM-2026-10-B", "MAT-SYN-1002", "성형기 3", 25000],
    ["2026-11-06", "DM-2026-11-A", "MAT-SYN-1101", "성형기 2", 25500],
    ["2026-11-19", "DM-2026-11-B", "MAT-SYN-1102", "성형기 3", 25500],
  ];

  return rows.map(([productionDate, lotId, materialLot, equipmentId, firstDefectUnits]) => ({
    lotId,
    materialLot,
    productionDate,
    process: "forming",
    equipmentId,
    shift: "주간",
    producedUnits: 500000,
    firstDefectUnits,
    defectType: firstDefectUnits === 0 ? "" : "미분류 합성 불량",
    status: "verified",
    manualReviewReason: "",
    actionNote: "교육용 합성 예시",
    isSynthetic: true,
  }));
}

