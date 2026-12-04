import { applyLotCorrection, completeInspection, requestAdditionalInspection, validateLot } from "./quality.js";

export function createLedger(lots = []) {
  const ids = new Set();
  for (const lot of lots) {
    const errors = validateLot(lot);
    if (errors.length) throw new Error(`유효하지 않은 로트입니다: ${errors.join(" ")}`);
    if (ids.has(lot.lotId)) throw new Error(`중복 로트 번호가 있습니다: ${lot.lotId}`);
    ids.add(lot.lotId);
  }
  return { lots: lots.map((lot) => ({ ...lot })), processedEventIds: [], eventLog: [] };
}

export function applyLedgerEvent(ledger, event) {
  const eventId = String(event?.eventId ?? "").trim();
  if (!eventId) throw new Error("이벤트 ID가 필요합니다.");
  if (ledger.processedEventIds.includes(eventId)) return { ledger, duplicate: true };
  const lotIndex = ledger.lots.findIndex((lot) => lot.lotId === event.lotId);
  if (lotIndex < 0) throw new Error(`로트를 찾을 수 없습니다: ${event.lotId ?? ""}`);

  const oldLot = ledger.lots[lotIndex];
  const payload = event.payload ?? {};
  let nextLot;
  if (event.type === "inspection.requested") nextLot = requestAdditionalInspection(oldLot, payload.reason, event.occurredAt);
  else if (event.type === "inspection.completed") nextLot = completeInspection(oldLot, payload.actionNote, event.occurredAt);
  else if (event.type === "lot.corrected") {
    nextLot = applyLotCorrection(oldLot, payload.changes ?? {}, payload.reason, event.occurredAt);
    if (event.actor) {
      nextLot.correctionHistory = nextLot.correctionHistory.map((item, index) => index === nextLot.correctionHistory.length - 1 ? { ...item, actor: event.actor } : item);
    }
  } else if (event.type === "lot.created") {
    const created = payload.lot;
    const errors = validateLot(created, ledger.lots.map((lot) => lot.lotId));
    if (errors.length) throw new Error(`유효하지 않은 로트입니다: ${errors.join(" ")}`);
    return {
      ledger: { lots: [...ledger.lots, { ...created }], processedEventIds: [...ledger.processedEventIds, eventId], eventLog: [...ledger.eventLog, logEntry(event, eventId)] },
      duplicate: false,
    };
  } else throw new Error(`지원하지 않는 이벤트입니다: ${event.type ?? ""}`);

  const validationErrors = validateLot(nextLot);
  if (validationErrors.length) throw new Error(`변경 후 로트가 유효하지 않습니다: ${validationErrors.join(" ")}`);
  const lots = ledger.lots.slice();
  lots[lotIndex] = nextLot;
  return {
    ledger: { lots, processedEventIds: [...ledger.processedEventIds, eventId], eventLog: [...ledger.eventLog, logEntry(event, eventId)] },
    duplicate: false,
  };
}

function logEntry(event, eventId) {
  return { eventId, type: event.type, lotId: event.lotId ?? event.payload?.lot?.lotId, occurredAt: event.occurredAt ?? new Date().toISOString(), actor: event.actor ?? "현장 사용자", payload: structuredClone(event.payload ?? {}) };
}

