import { calculateMonthlyQuality, calculateQualitySummary, getStatusLabel, validateLot } from "./quality.js";
import { applyLedgerEvent, createLedger } from "./ledger.js";
import { loadLedger, saveLedger } from "./storage.js";
import { parseLotCsv } from "./csv.js";

const PROCESS = { input: "원자재 입고", forming: "성형", production: "융착·생산", sealing: "실링", packaging: "자동 포장" };
const STATUS = { collecting: "검사 전", inspectionRequested: "추가 검사 요청", verified: "검사 완료" };
const appState = { source: "", ledger: null, filter: "all", actionLotId: null, actionType: null };
const $ = (sel) => document.querySelector(sel);
const escapeHtml = (value) => String(value ?? "").replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
const number = (value) => new Intl.NumberFormat("ko-KR").format(value);
const pct = (value) => value === null ? "—" : `${(value * 100).toFixed(2)}%`;

try {
  const loaded = loadLedger(window.localStorage);
  appState.ledger = loaded.ledger;
  appState.source = loaded.source;
  render();
} catch (error) {
  document.body.innerHTML = `<main style="padding:48px;font:14px sans-serif"><h1>저장 데이터를 불러오지 못했습니다</h1><p>${escapeHtml(error.message)}</p><p>브라우저 저장 내용을 보존했습니다. 개발자 또는 데이터 담당자에게 복구를 요청해 주세요.</p></main>`;
}

function persist() { saveLedger(window.localStorage, appState.ledger); }
function dispatch(type, lotId, payload, actor = "D사 현장 사용자") {
  const event = { eventId: crypto.randomUUID(), type, lotId, occurredAt: new Date().toISOString(), actor, payload };
  const result = applyLedgerEvent(appState.ledger, event);
  appState.ledger = result.ledger;
  persist();
  render();
}
function render() {
  const lots = appState.ledger.lots;
  const summary = calculateQualitySummary(lots);
  const monthly = calculateMonthlyQuality(lots);
  $("#kpis").innerHTML = [
    kpi("검사 완료 생산량", number(summary.producedUnits), "개", "검사를 마친 로트의 생산량입니다", "▤"),
    kpi("처음 확인한 불량", number(summary.firstDefectUnits), "개", "제품 하나는 한 번만 셉니다", "⌑"),
    kpi("공정 불량률", pct(summary.defectRate), "", "교육 기준선 5.00% · 목표 4.00%", "↗", true),
    kpi("추가 검사 요청", number(summary.openInspectionRequests), "건", "담당자가 확인하고 기록해 주세요", "◷"),
  ].join("");
  $("#nav-open-count").textContent = summary.openInspectionRequests;
  $("#open-count").textContent = summary.openInspectionRequests;
  renderChart(monthly);
  renderQueue(lots.filter((lot) => lot.status === "inspectionRequested"));
  renderRows(lots);
  const syntheticCount = lots.filter((lot) => lot.isSynthetic).length;
  $(".synthetic-badge").innerHTML = syntheticCount === lots.length
    ? "<span>교육용 합성 데이터</span> · 실제 생산 실적 아님"
    : syntheticCount > 0
      ? `<span>합성 ${syntheticCount}개 · 현장 ${lots.length - syntheticCount}개</span> · 브라우저 로컬 저장`
      : "<span>현장 입력 데이터</span> · 브라우저 로컬 저장";
  $(".sidebar-note small").textContent = "자동 판정·설비 제어 없음";
}
function kpi(label, value, unit, foot, icon, green = false) {
  return `<article class="kpi"><div class="kpi-head"><span>${label}</span><span class="kpi-icon">${icon}</span></div><div class="kpi-value ${green ? "green" : ""}">${value}<small>${unit}</small></div><div class="kpi-foot">${foot}</div></article>`;
}
function renderChart(monthly) {
  if (!monthly.length) { $("#chart").innerHTML = `<div class="queue-empty">검사를 마친 로트가 없습니다.</div>`; return; }
  const max = Math.max(0.065, ...monthly.map((row) => row.defectRate ?? 0));
  $("#chart").innerHTML = monthly.slice(-6).map((row) => {
    const height = Math.max(5, Math.round((row.defectRate / max) * 116));
    return `<div class="bar-group"><span class="bar-val">${pct(row.defectRate)}</span><div class="bar" style="height:${height}px"></div><span class="bar-label">${row.month.slice(5)}월</span></div>`;
  }).join("");
}
function renderQueue(lots) {
  $("#queue").innerHTML = lots.length ? lots.slice(0, 3).map((lot) => `<div class="queue-item"><i class="queue-status"></i><div><b>${escapeHtml(lot.lotId)}</b><small>확인할 내용: ${escapeHtml(lot.manualReviewReason)}</small></div><button data-complete="${escapeHtml(lot.lotId)}">검사 기록하기</button></div>`).join("") : `<div class="queue-empty"><i>✓</i><span>추가 검사를 요청한 로트가 없습니다.</span></div>`;
}
function renderRows(lots) {
  const filtered = (appState.filter === "all" ? lots : lots.filter((lot) => lot.status === appState.filter)).slice().sort((a, b) => b.productionDate.localeCompare(a.productionDate));
  $("#lot-rows").innerHTML = filtered.map((lot) => {
    const rate = lot.producedUnits ? lot.firstDefectUnits / lot.producedUnits : 0;
    const action = lot.status === "verified" ? "불량 수 정정" : lot.status === "inspectionRequested" ? "검사 결과 기록" : "추가 검사 요청";
    const actionType = lot.status === "verified" ? "correct" : lot.status === "inspectionRequested" ? "complete" : "request";
    return `<tr><td><div class="lot-primary ${lot.isSynthetic ? "synthetic-row" : ""}">${escapeHtml(lot.lotId)}</div><div class="lot-sub">${escapeHtml(lot.productionDate)} · 원단 ${escapeHtml(lot.materialLot)}</div></td><td><span class="process-pill">${PROCESS[lot.process] ?? escapeHtml(lot.process)}</span><div class="lot-sub">${escapeHtml(lot.equipmentId)} · ${escapeHtml(lot.shift)}</div></td><td>${number(lot.producedUnits)} 개</td><td class="defect-value">${number(lot.firstDefectUnits)} 개<div class="lot-sub">${escapeHtml(lot.defectType || "불량 유형 미입력")}</div></td><td class="rate">${pct(rate)}</td><td><span class="status ${lot.status}">${STATUS[lot.status] ?? getStatusLabel(lot.status)}</span></td><td><button class="row-action" data-action="${actionType}" data-lot="${escapeHtml(lot.lotId)}" aria-label="${action}">⋮</button></td></tr>`;
  }).join("") || `<tr><td colspan="7" style="text-align:center;padding:25px;color:#89958e">아직 등록한 로트가 없습니다.</td></tr>`;
  $("#row-count").textContent = `${filtered.length}개 로트`;
}

const lotDialog = $("#lot-dialog");
$("#open-lot").addEventListener("click", () => { $("#lot-form").reset(); $("#lot-error").textContent = ""; $("#lot-form [name=productionDate]").value = new Date().toISOString().slice(0, 10); lotDialog.showModal(); });
$("#lot-form").addEventListener("submit", (event) => {
  event.preventDefault();
  const data = Object.fromEntries(new FormData(event.currentTarget));
  data.producedUnits = Number(data.producedUnits); data.firstDefectUnits = Number(data.firstDefectUnits);
  data.status = "collecting"; data.manualReviewReason = ""; data.actionNote = ""; data.isSynthetic = false;
  const errors = validateLot(data, appState.ledger.lots.map((lot) => lot.lotId));
  if (errors.length) { $("#lot-error").textContent = errors.join(" "); return; }
  try { dispatch("lot.created", data.lotId, { lot: data }); appState.source = "saved"; lotDialog.close(); toast("로트를 등록했습니다. 검사를 마치면 월별 불량률에 반영합니다."); }
  catch (error) { $("#lot-error").textContent = error.message; }
});

const actionDialog = $("#action-dialog");
function openAction(type, lotId) {
  const lot = appState.ledger.lots.find((item) => item.lotId === lotId); if (!lot) return;
  appState.actionLotId = lotId; appState.actionType = type; $("#action-form").reset(); $("#action-error").textContent = "";
  $("#action-title").textContent = type === "request" ? "추가 검사 요청" : type === "complete" ? "검사 결과와 조치 기록" : "불량 수 정정 기록";
  $("#action-eyebrow").textContent = `${lot.lotId} · ${PROCESS[lot.process] ?? lot.process}`;
  $("#action-context").textContent = type === "request" ? "다시 확인할 로트와 이유를 검사 담당자에게 알립니다." : type === "complete" ? `처음 요청한 내용: ${lot.manualReviewReason}` : "처음 불량 수와 바꾼 불량 수, 정정 이유를 함께 남깁니다.";
  $("#action-label").innerHTML = type === "correct" ? `<span>수정한 불량 수</span><input name="units" type="number" min="0" max="${lot.producedUnits}" step="1" required value="${lot.firstDefectUnits}"><span>정정 이유</span><textarea name="reason" required rows="3" placeholder="검사표를 다시 확인한 경우"></textarea><span>불량 유형</span><input name="defectType" value="${escapeHtml(lot.defectType)}">` : `<span>${type === "request" ? "다시 검사할 이유" : "확인한 내용과 현장 조치"}</span><textarea name="note" required rows="4" placeholder="무엇을 확인했고, 어떤 조치를 했는지 적어 주세요"></textarea>`;
  actionDialog.showModal();
}
$("#action-form").addEventListener("submit", (event) => {
  event.preventDefault(); const form = new FormData(event.currentTarget); const type = appState.actionType; const lotId = appState.actionLotId;
  try {
    if (type === "request") dispatch("inspection.requested", lotId, { reason: form.get("note") });
    else if (type === "complete") dispatch("inspection.completed", lotId, { actionNote: form.get("note") });
    else {
      const old = appState.ledger.lots.find((lot) => lot.lotId === lotId);
      const changes = { firstDefectUnits: Number(form.get("units")), defectType: String(form.get("defectType") ?? "").trim() };
      const errors = validateLot({ ...old, ...changes }); if (errors.length) throw new Error(errors.join(" "));
      dispatch("lot.corrected", lotId, { changes, reason: form.get("reason") });
    }
    appState.source = "saved"; actionDialog.close(); toast(type === "complete" ? "검사 결과와 현장 조치를 기록했습니다." : type === "correct" ? "바꾸기 전·후 불량 수와 이유를 기록했습니다." : "추가 검사를 요청했습니다.");
  } catch (error) { $("#action-error").textContent = error.message; }
});

document.addEventListener("click", (event) => {
  const action = event.target.closest("[data-action]"); if (action) openAction(action.dataset.action, action.dataset.lot);
  const complete = event.target.closest("[data-complete]"); if (complete) openAction("complete", complete.dataset.complete);
  if (event.target.closest("[data-close]")) event.target.closest("dialog").close();
});
$("#status-filter").addEventListener("change", (event) => { appState.filter = event.target.value; renderRows(appState.ledger.lots); });
$("#import-csv").addEventListener("change", async (event) => {
  const file = event.target.files?.[0]; event.target.value = ""; if (!file) return;
  try {
    const candidates = parseLotCsv(await file.text());
    const seen = new Set(appState.ledger.lots.map((lot) => lot.lotId));
    const errors = [];
    candidates.forEach((lot, index) => {
      const rowErrors = validateLot(lot, [...seen]);
      if (rowErrors.length) errors.push(`${index + 2}행: ${rowErrors.join(" ")}`);
      else seen.add(lot.lotId);
    });
    if (errors.length) throw new Error(errors.slice(0, 5).join("\n") + (errors.length > 5 ? `\n외 ${errors.length - 5}건` : ""));
    let next = appState.ledger;
    candidates.forEach((lot, index) => {
      const result = applyLedgerEvent(next, { eventId: crypto.randomUUID(), type: "lot.created", lotId: lot.lotId, occurredAt: new Date().toISOString(), actor: "CSV 가져오기", payload: { lot } });
      next = result.ledger;
    });
    appState.ledger = next; appState.source = "saved"; persist(); render(); toast(`${candidates.length}개 로트를 검사 대기 상태로 가져왔습니다.`);
  } catch (error) { alert(`CSV 파일을 가져오지 못했습니다.\n${error.message}`); }
});
$("#go-lots").addEventListener("click", () => $("#lots").scrollIntoView({ behavior: "smooth" }));
$("#export-csv").addEventListener("click", () => {
  const columns = ["lotId", "materialLot", "productionDate", "process", "equipmentId", "shift", "producedUnits", "firstDefectUnits", "defectType", "status", "isSynthetic"];
  const csv = [columns.join(","), ...appState.ledger.lots.map((lot) => columns.map((key) => `"${String(lot[key] ?? "").replaceAll('"', '""')}"`).join(","))].join("\r\n");
  const link = document.createElement("a"); link.href = URL.createObjectURL(new Blob(["\ufeff", csv], { type: "text/csv;charset=utf-8" })); link.download = "dmask-lot-quality.csv"; link.click(); URL.revokeObjectURL(link.href); toast("로트 목록을 CSV 파일로 내려받았습니다.");
});
let toastTimer;
function toast(message) { const element = $("#toast"); element.textContent = message; element.classList.add("show"); clearTimeout(toastTimer); toastTimer = setTimeout(() => element.classList.remove("show"), 3000); }

