import test from "node:test";
import assert from "node:assert/strict";
import { parseLotCsv } from "../src/csv.js";

test("parses quoted commas and converts the documented CSV columns", () => {
  const rows = parseLotCsv('lotId,materialLot,productionDate,process,equipmentId,shift,producedUnits,firstDefectUnits,defectType\r\nDM-1,MAT-1,2026-12-01,forming,"성형기 1",주간,1000,10,"접착, 주름"');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].equipmentId, "성형기 1");
  assert.equal(rows[0].defectType, "접착, 주름");
  assert.equal(rows[0].status, "collecting");
  assert.equal(rows[0].isSynthetic, false);
});

test("rejects a missing required header and malformed quoted row", () => {
  assert.throws(() => parseLotCsv("lotId,productionDate\nDM-1,2026-12-01"), /필수 열/);
  assert.throws(() => parseLotCsv('lotId,materialLot,productionDate,process,equipmentId,shift,producedUnits,firstDefectUnits\nDM-1,MAT-1,2026-12-01,forming,"broken,주간,100,1'), /CSV 형식/);
});

