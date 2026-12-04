const REQUIRED = ["lotId", "materialLot", "productionDate", "process", "equipmentId", "shift", "producedUnits", "firstDefectUnits"];

function parseRows(text) {
  const rows = []; let row = []; let field = ""; let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') {
      if (field.length) throw new Error("CSV 형식 오류: 따옴표 위치를 확인해 주세요.");
      quoted = true;
    } else if (char === ",") { row.push(field); field = ""; }
    else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i += 1;
      row.push(field); field = "";
      if (row.some((value) => value.trim() !== "")) rows.push(row);
      row = [];
    } else field += char;
  }
  if (quoted) throw new Error("CSV 형식 오류: 닫히지 않은 따옴표가 있습니다.");
  row.push(field); if (row.some((value) => value.trim() !== "")) rows.push(row);
  return rows;
}

export function parseLotCsv(text) {
  if (typeof text !== "string" || !text.trim()) throw new Error("CSV 파일에 데이터가 없습니다.");
  const rows = parseRows(text.replace(/^\uFEFF/, ""));
  const headers = rows.shift()?.map((value) => value.trim());
  if (!headers) throw new Error("CSV 파일에 헤더가 없습니다.");
  const missing = REQUIRED.filter((column) => !headers.includes(column));
  if (missing.length) throw new Error(`필수 열이 없습니다: ${missing.join(", ")}`);
  const index = Object.fromEntries(headers.map((header, i) => [header, i]));
  return rows.map((values, rowIndex) => {
    if (values.length !== headers.length) throw new Error(`CSV ${rowIndex + 2}행의 열 수가 헤더와 다릅니다.`);
    const record = Object.fromEntries(headers.map((header, i) => [header, values[i].trim()]));
    const producedUnits = Number(record.producedUnits), firstDefectUnits = Number(record.firstDefectUnits);
    if (!Number.isSafeInteger(producedUnits) || !Number.isSafeInteger(firstDefectUnits)) throw new Error(`CSV ${rowIndex + 2}행의 수량은 정수여야 합니다.`);
    return {
      lotId: record.lotId, materialLot: record.materialLot, productionDate: record.productionDate,
      process: record.process, equipmentId: record.equipmentId, shift: record.shift,
      producedUnits, firstDefectUnits, defectType: record.defectType ?? (firstDefectUnits ? "미분류" : ""),
      status: "collecting", manualReviewReason: "", actionNote: "", isSynthetic: false,
    };
  });
}

