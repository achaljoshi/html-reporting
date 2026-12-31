'use strict';
// Schema release (ATS.VER 13): the Go to Green Commentary column and the baseline-date
// columns for KPI Milestones and POAP_Milestones. All three are optional — workbooks
// without them must parse exactly as before.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ATS, kpiSamples, readWb, sampleWb, edit } = require('../helpers/app');
const K = ATS.kpi, P = ATS.poap;

const TODAY = '2026-12-31';
const kpiWb = () => readWb(kpiSamples()[0].file);
const poapWb = () => sampleWb('Self Assessment', 'ATS_POAP.xlsx');

// append a header cell to a sheet's header row and return its column index
const addCol = (aoa, hdr, name) => { aoa[hdr].push(name); return aoa[hdr].length - 1; };

test('ATS.VER is 13 for the combined schema release', () => {
  assert.equal(ATS.VER, 13);
});

test('commentary: a workbook without a Go to Green column parses with it empty', () => {
  const d = K.parse(kpiWb());
  assert.ok(d.commentary.length > 0);
  d.commentary.forEach((c) => assert.equal(c.goToGreen, ''));
  const res = K.computeAll(d, K.weekPeriod('2026-09-25'), { today: TODAY });
  res.items.forEach((it) => { assert.deepEqual(it.goToGreen, []); assert.equal(it.src.goToGreen, 'auto'); });
});

test('commentary: the Go to Green column is parsed and carried onto the KPI result', () => {
  const wb = kpiWb();
  edit(wb, 'Commentary', 'Week Ending', (aoa, c) => {
    const ix = addCol(aoa, c.hdr, 'Go to Green');
    const row = c.dataRows().find((x) => x.r[c.col('KPI')] === 'Overall');
    assert.ok(row, 'sample has an Overall commentary row');
    aoa[row.i][c.col('KPI')] = 'Milestone Delivery';
    aoa[row.i][ix] = 'Recover the two slipped milestones\nRe-plan the test completion report';
  });
  const d = K.parse(wb);
  const row = d.commentary.find((x) => x.kpi === 'Milestone Delivery');
  assert.ok(row, 'commentary row parsed');
  assert.equal(row.goToGreen, 'Recover the two slipped milestones\nRe-plan the test completion report');
  const res = K.computeAll(d, K.weekPeriod('2026-09-25'), { today: TODAY });
  assert.deepEqual(res.byKey.milestones.goToGreen, ['Recover the two slipped milestones', 'Re-plan the test completion report']);
  assert.equal(res.byKey.milestones.src.goToGreen, 'excel');
  assert.deepEqual(res.byKey.coverage.goToGreen, [], 'other KPIs stay empty');
});

test('commentary: the Road to Green header is accepted for the same column', () => {
  const wb = kpiWb();
  edit(wb, 'Commentary', 'Week Ending', (aoa, c) => {
    const ix = addCol(aoa, c.hdr, 'Road to Green');
    const row = c.dataRows().find((x) => x.r[c.col('KPI')] === 'Overall');
    aoa[row.i][ix] = 'Bring the position back to Green';
  });
  const d = K.parse(wb);
  assert.equal(d.commentary[0].goToGreen, 'Bring the position back to Green');
});

test('milestones: without a Baseline Due Date column every baseline is null and nothing warns', () => {
  const d = K.parse(kpiWb());
  assert.ok(d.milestones.length > 0);
  d.milestones.forEach((m) => assert.equal(m.baseline, null, m.name));
  assert.deepEqual(d.warnings, []);
});

test('milestones: a Baseline Due Date column is parsed; blank cells stay null', () => {
  const wb = kpiWb();
  let firstName = '';
  edit(wb, 'Milestones', 'Milestone', (aoa, c) => {
    const ix = addCol(aoa, c.hdr, 'Baseline Due Date');
    const row = c.dataRows()[0];
    firstName = row.r[c.col('Milestone')];
    aoa[row.i][ix] = '2026-01-01';
  });
  const d = K.parse(wb);
  const m = d.milestones.find((x) => x.name === firstName);
  assert.equal(m.baseline, '2026-01-01');
  d.milestones.filter((x) => x.name !== firstName).forEach((x) => assert.equal(x.baseline, null, x.name));
  assert.deepEqual(d.warnings, []);
});

test('milestones: an unreadable Baseline Due Date is ignored with a warning, not a crash', () => {
  const wb = kpiWb();
  edit(wb, 'Milestones', 'Milestone', (aoa, c) => {
    const ix = addCol(aoa, c.hdr, 'Baseline Due Date');
    aoa[c.dataRows()[0].i][ix] = 'not a date';
  });
  const d = K.parse(wb);
  assert.equal(d.milestones[0].baseline, null);
  assert.ok(d.warnings.some((w) => w.sheet === 'Milestones' && /Baseline Due Date/.test(w.msg)), 'warning names the column');
});

test('poap milestones: without a Baseline Date column every baseDate is empty', () => {
  const d = P.parse(poapWb());
  assert.ok(d.milestones.length > 0);
  d.milestones.forEach((m) => assert.equal(m.baseDate, '', m.id));
});

test('poap milestones: a Baseline Date column is parsed onto the milestone', () => {
  const wb = poapWb();
  edit(wb, 'POAP_Milestones', 'ID', (aoa, c) => {
    const ix = addCol(aoa, c.hdr, 'Baseline Date');
    const row = c.dataRows().find((x) => x.r[c.col('ID')] === 'M-01');
    assert.ok(row, 'sample has milestone M-01');
    aoa[row.i][ix] = '2026-08-01';
  });
  const d = P.parse(wb);
  assert.equal(d.milestones.find((m) => m.id === 'M-01').baseDate, '2026-08-01');
  d.milestones.filter((m) => m.id !== 'M-01').forEach((m) => assert.equal(m.baseDate, '', m.id));
});
