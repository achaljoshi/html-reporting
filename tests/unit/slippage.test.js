"use strict";
/* Date slippage (schema release PR 3): slipDays/base on milestone events, measured from the
   frozen Baseline Due Date when the workbook carries one, else from the Due Date itself;
   the current date is the forecast while open, the Due Date once completed. */
const test = require("node:test");
const assert = require("node:assert/strict");
const { ATS, XLSX, readWb, kpiSamples } = require("../helpers/app");
const K = ATS.kpi;

function sample() { return readWb(kpiSamples()[0].file); } // Child Benefit
function msSheet(wb) {
  const ws = wb.Sheets["Milestones"];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true, defval: null });
  const hi = aoa.findIndex((r) => r[0] === "Milestone");
  return { ws, aoa, hi, cols: Object.fromEntries(aoa[hi].map((h, i) => [String(h || "").trim(), i])) };
}
function setForecast(wb, name, date) {
  const { ws, aoa, hi, cols } = msSheet(wb);
  const ri = aoa.findIndex((r, i) => i > hi && r[0] === name);
  assert.ok(ri > 0, "milestone row found: " + name);
  aoa[ri][cols["Forecast Date"]] = date;
  wb.Sheets["Milestones"] = XLSX.utils.aoa_to_sheet(aoa);
  return wb;
}
function addBaseline(wb, name, iso) {
  const { ws, aoa, hi } = msSheet(wb);
  const ci = aoa[hi].length;
  aoa[hi][ci] = "Baseline Due Date";
  const ri = aoa.findIndex((r, i) => i > hi && r[0] === name);
  aoa[ri][ci] = iso;
  wb.Sheets["Milestones"] = XLSX.utils.aoa_to_sheet(aoa);
  return wb;
}
function milestonesAt(wb) {
  const data = K.parse(wb);
  const res = K.computeAll(data, K.weekPeriod("2026-09-25"), { today: "2026-12-31" });
  return res.byKey.milestones;
}

test("fallback baseline = Due Date: a later forecast slips by forecast - due", () => {
  const m = milestonesAt(setForecast(sample(), "Test Completion Report", new Date(2027, 0, 1)));
  const e = m.detail.ev.find((x) => x.m.name === "Test Completion Report");
  assert.equal(e.base, "2026-12-11", "no Baseline column -> baseline is the Due Date");
  assert.equal(e.slipDays, 21);
  assert.equal(m.detail.slipped, 1);
  assert.equal(m.detail.worstSlip, 21);
  const plain = m.detail.ev.find((x) => x.m.name.startsWith("Automation of Smoke"));
  assert.equal(plain.slipDays, 0, "an on-plan milestone does not slip");
  const done = m.detail.ev.find((x) => x.m.name === "Test Approach");
  assert.equal(done.slipDays, 0, "a completed milestone is measured on its Due Date, not a forecast");
});

test("a Baseline Due Date freezes first planning: slip is measured from the baseline", () => {
  let wb = setForecast(sample(), "Test Completion Report", new Date(2027, 0, 1));
  wb = addBaseline(wb, "Test Completion Report", "2026-12-04");
  const m = milestonesAt(wb);
  const e = m.detail.ev.find((x) => x.m.name === "Test Completion Report");
  assert.equal(e.base, "2026-12-04");
  assert.equal(e.slipDays, 28, "1 Jan 2027 forecast vs 4 Dec 2026 first planning");
  assert.equal(m.detail.worstSlip, 28);
});

test("the unmodified sample has no slippage at this week", () => {
  const m = milestonesAt(sample());
  assert.equal(m.detail.slipped, 0);
  assert.equal(m.detail.worstSlip, 0);
  assert.ok(m.detail.ev.every((e) => e.slipDays === 0));
});
