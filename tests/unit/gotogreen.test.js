'use strict';
// Go to Green: the worsened rule and the missing-plan gaps behind the Data Quality
// warnings, the KPI-page panels and the Programme roll-up. Uses the Child Benefit
// sample, whose W/E 2026-09-25 has Leakage Amber, DDE Red (worsened from Amber)
// and Demand Red, with the Overall Green.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ATS, kpiSamples, readWb, edit } = require('../helpers/app');
const K = ATS.kpi;

const TODAY = '2026-12-31';
const WE = '2026-09-25';
const wb = () => readWb(kpiSamples()[0].file);
const addCol = (aoa, hdr, name) => { aoa[hdr].push(name); return aoa[hdr].length - 1; };
// give one KPI (or Overall) a Go to Green entry for the sample's commentary week
const withPlan = (w, kpiName, text) => edit(w, 'Commentary', 'Week Ending', (aoa, c) => {
  const ix = addCol(aoa, c.hdr, 'Go to Green');
  const row = c.dataRows().find((x) => x.r[c.col('KPI')] === 'Overall');
  assert.ok(row, 'sample has an Overall commentary row');
  aoa[row.i][c.col('KPI')] = kpiName;
  aoa[row.i][ix] = text;
});

test('worsened: only a move to a worse band counts, and Grey never counts', () => {
  assert.equal(K.worsened('Red', 'Amber'), true);
  assert.equal(K.worsened('Amber', 'Green'), true);
  assert.equal(K.worsened('Red', 'Green'), true);
  assert.equal(K.worsened('Amber', 'Amber'), false);
  assert.equal(K.worsened('Green', 'Red'), false);
  assert.equal(K.worsened('Red', 'Grey'), false);
  assert.equal(K.worsened('Red', ''), false);
  assert.equal(K.worsened('Red', null), false);
  assert.equal(K.worsened('Grey', 'Green'), false);
});

test('gaps: every Amber/Red KPI without a plan is listed, Green and Grey are not', () => {
  const d = K.parse(wb());
  const res = K.computeAll(d, K.weekPeriod(WE), { today: TODAY });
  assert.deepEqual(K.goToGreenGaps(res), [
    { name: 'Production Defect Leakage', rag: 'Amber' },
    { name: 'Defect Detection Effectiveness', rag: 'Red' },
    { name: 'Demand Forecast', rag: 'Red' },
  ]);
});

test('gaps: a KPI with a plan recorded drops out of the gaps', () => {
  const w = wb();
  withPlan(w, 'Defect Detection Effectiveness', 'Close the escape-analysis gap');
  const res = K.computeAll(K.parse(w), K.weekPeriod(WE), { today: TODAY });
  assert.deepEqual(res.byKey.dde.goToGreen, ['Close the escape-analysis gap']);
  assert.deepEqual(K.goToGreenGaps(res).map((g) => g.name), ['Production Defect Leakage', 'Demand Forecast']);
});

test('gaps: the Overall is judged on its own plan, from the Overall commentary row', () => {
  const w = wb();
  edit(w, 'Commentary', 'Week Ending', (aoa, c) => {
    const row = c.dataRows().find((x) => x.r[c.col('KPI')] === 'Overall');
    aoa[row.i][c.col('RAG Override')] = 'Red';
  });
  const res = K.computeAll(K.parse(w), K.weekPeriod(WE), { today: TODAY });
  assert.equal(res.overall.rag, 'Red');
  assert.deepEqual(res.overall.goToGreen, []);
  assert.ok(K.goToGreenGaps(res).some((g) => g.name === 'Overall' && g.rag === 'Red'), 'Red Overall with no plan is a gap');
  const w2 = wb();
  edit(w2, 'Commentary', 'Week Ending', (aoa, c) => {
    const ix = addCol(aoa, c.hdr, 'Go to Green');
    const row = c.dataRows().find((x) => x.r[c.col('KPI')] === 'Overall');
    aoa[row.i][c.col('RAG Override')] = 'Red';
    aoa[row.i][ix] = 'Agree the resourcing decision';
  });
  const res2 = K.computeAll(K.parse(w2), K.weekPeriod(WE), { today: TODAY });
  assert.deepEqual(res2.overall.goToGreen, ['Agree the resourcing decision']);
  assert.ok(!K.goToGreenGaps(res2).some((g) => g.name === 'Overall'), 'Red Overall with a plan is not a gap');
});
