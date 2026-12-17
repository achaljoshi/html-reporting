'use strict';
// Several weeks / months ticked together: one combined period, and the Updates sheet.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ATS, XLSX, kpiSamples, readWb } = require('../helpers/app');

const K = ATS.kpi, D = ATS.date;
const sample = () => readWb(kpiSamples().find((x) => x.folder === 'PAYE').file);
const noUpdates = (wb) => { delete wb.Sheets.Updates; wb.SheetNames = wb.SheetNames.filter((n) => n !== 'Updates'); return wb; };
const withUpdates = (wb, rows) => { noUpdates(wb); wb.Sheets.Updates = XLSX.utils.aoa_to_sheet([['Updates'], ['x'], ['x'], [], ['Week Ending', 'KPI', 'Update', 'Owner', 'Notes']].concat(rows)); wb.SheetNames.push('Updates'); return wb; };

test('combinePeriod: weeks and months span from the first start to the last end, label and previous period follow', () => {
  const one = K.combinePeriod('week', ['2026-09-11']);
  assert.equal(one.multi, undefined, 'one pick is an ordinary period');
  const p = K.combinePeriod('week', ['2026-09-18', '2026-09-11']);          // order does not matter
  assert.deepEqual([p.multi, p.key, p.start, p.end, p.units, p.gaps, p.keys], [true, '2026-09-18', '2026-09-05', '2026-09-18', 2, 0, ['2026-09-11', '2026-09-18']]);
  assert.match(p.label, /^Weeks ending 11 Sep, 18 Sep 2026$/);
  const gap = K.combinePeriod('week', ['2026-09-04', '2026-09-18']);
  assert.deepEqual([gap.units, gap.gaps], [3, 1], 'a week between two picks is inside the span and reported');
  const prev = K.prevPeriod(p);
  assert.deepEqual([prev.start, prev.end, prev.units], ['2026-08-22', '2026-09-04', 2], 'the previous period is the same length just before');
  const m = K.combinePeriod('month', ['2026-08', '2026-09']);
  assert.deepEqual([m.start, m.end, m.units, m.label], ['2026-08-01', '2026-09-30', 2, 'Aug 2026 + Sep 2026']);
  assert.equal(K.prevPeriod(m).start, '2026-06-01');
  assert.equal(K.combinePeriod('month', ['2026-05', '2026-06', '2026-07', '2026-08']).label, '4 months: May 2026 to Aug 2026');
  assert.equal(K.noun(m), 'selection'); assert.equal(K.noun(K.weekPeriod('2026-09-11')), 'week');
});

test('combinePeriod: the label discloses unticked periods inside the span', () => {
  const mg = K.combinePeriod('month', ['2026-01', '2026-03']);
  assert.equal(mg.gaps, 1);
  assert.match(mg.label, /incl\. 1 unticked month between/);
  const wg = K.combinePeriod('week', ['2026-09-04', '2026-09-25']);
  assert.equal(wg.gaps, 2);
  assert.match(wg.label, /incl\. 2 unticked weeks between/);
  assert.doesNotMatch(K.combinePeriod('month', ['2026-08', '2026-09']).label, /unticked/, 'consecutive picks need no disclosure');
  assert.doesNotMatch(K.combinePeriod('week', ['2026-09-11', '2026-09-18']).label, /unticked/);
});

test('two weeks combined: flow measures add up, cumulative ones read at the end, thresholds scale', () => {
  const data = K.parse(sample()), weeks = K.weeks(data), a = weeks[weeks.length - 2], b = weeks[weeks.length - 1];
  const ra = K.computeAll(data, K.weekPeriod(a), { today: '2099-01-01', withPrev: false }).byKey, rb = K.computeAll(data, K.weekPeriod(b), { today: '2099-01-01', withPrev: false }).byKey;
  const rc = K.computeAll(data, K.combinePeriod('week', [a, b]), { today: '2099-01-01' }).byKey;
  assert.equal(rc.environment.detail.days, ra.environment.detail.days + rb.environment.detail.days);
  assert.equal(rc.environment.detail.down, ra.environment.detail.down + rb.environment.detail.down);
  assert.equal(rc.environment.detail.greenAt, 2 * ra.environment.detail.greenAt);
  assert.deepEqual(rc.execution.detail.total, rb.execution.detail.total, 'cumulative counts are the latest week\'s');
  assert.equal(rc.resource.detail.act, rb.resource.detail.act);
});

test('Updates sheet: parsed, matched to the KPI by name, limited to the weeks ticked; older workbooks without it still load', () => {
  assert.deepEqual(K.parse(noUpdates(sample())).updates, [], 'no Updates sheet = no updates');
  const wb = withUpdates(sample(), [
    [new Date(Date.UTC(2026, 8, 11)), 'Test Execution Progress', 'Point one\nsecond line', 'Alex'],
    [new Date(Date.UTC(2026, 8, 18)), 'test execution progress', 'Point two', ''],
    [new Date(Date.UTC(2026, 8, 18)), 'Defect Aging', 'Other KPI', ''],
    [new Date(Date.UTC(2026, 8, 18)), 'Test Execution Progress', '', 'No text so skipped'],
  ]);
  const data = K.parse(wb);
  assert.equal(data.updates.length, 3);
  const upd = (p) => K.computeAll(data, p, { today: '2099-01-01', withPrev: false }).byKey.execution.updates.map((u) => u.text);
  assert.deepEqual(upd(K.weekPeriod('2026-09-11')), ['Point one\nsecond line']);
  assert.deepEqual(upd(K.combinePeriod('week', ['2026-09-11', '2026-09-18'])), ['Point one\nsecond line', 'Point two'], 'both weeks, oldest first');
  assert.equal(upd(K.monthPeriod('2026-09')).length, 2);
});

test('Commentary rows of several weeks are combined without repeating a line', () => {
  const data = K.parse(sample());
  data.commentary.push({ row: 1, weekEnding: '2026-09-11', kpi: 'Defect Aging', highlights: 'A\nB', concern: '', actions: '', exec: 'First', ragOverride: '', positionOverride: '' });
  data.commentary.push({ row: 2, weekEnding: '2026-09-18', kpi: 'Defect Aging', highlights: 'B\nC', concern: '', actions: '', exec: 'Second', ragOverride: '', positionOverride: '' });
  const r = K.computeAll(data, K.combinePeriod('week', ['2026-09-11', '2026-09-18']), { today: '2099-01-01', withPrev: false }).byKey.aging;
  assert.deepEqual(r.highlights, ['A', 'B', 'C']); assert.equal(r.exec, 'First\n\nSecond'); assert.equal(r.src.highlights, 'excel');
});

test('the sample workbooks demonstrate the Updates sheet, several organisations and a roster longer than 14', () => {
  const folders = kpiSamples();
  assert.ok(folders.length >= 5);
  folders.forEach((s) => {
    const d = K.parse(readWb(s.file));
    assert.ok(d.updates.length >= 5, s.folder + ' has Updates');
    assert.ok(new Set(d.resourcing.map((r) => r.org)).size >= 2, s.folder + ' has several organisations');
    assert.ok(d.readiness.some((r) => /\n/.test(r.notes)), s.folder + ' has a Readiness note with a line break');
  });
  assert.ok(K.parse(readWb(folders.find((x) => x.folder === 'Customs Declaration Service').file)).resourcing.length > 14);
});
