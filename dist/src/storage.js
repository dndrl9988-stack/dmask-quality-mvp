import { createLedger } from "./ledger.js";
import { seedDemoLots } from "./quality.js";

export const STORAGE_KEY = "dmask-quality-ledger-v1";

export function loadLedger(storage) {
  const raw = storage.getItem(STORAGE_KEY);
  if (raw === null) return { ledger: createLedger(seedDemoLots()), source: "synthetic-demo" };
  try {
    const ledger = JSON.parse(raw);
    if (!ledger || !Array.isArray(ledger.lots) || !Array.isArray(ledger.processedEventIds) || !Array.isArray(ledger.eventLog)) throw new Error("shape");
    const ids = ledger.lots.map((lot) => lot?.lotId);
    if (ids.some((id) => typeof id !== "string" || !id.trim()) || new Set(ids).size !== ids.length) throw new Error("invalid lot ids");
    if (new Set(ledger.processedEventIds).size !== ledger.processedEventIds.length) throw new Error("duplicate event ids");
    return { ledger, source: "saved" };
  } catch {
    throw new Error("저장된 기록을 읽을 수 없습니다. 원본을 보존했으니 데이터 복구를 확인해 주세요.");
  }
}

export function saveLedger(storage, ledger) {
  storage.setItem(STORAGE_KEY, JSON.stringify(ledger));
}

