'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ATS, kpiSamples, readWb, sampleWb, templateWb, edit } = require('../helpers/app');
const K = ATS.kpi, D = ATS.date;

const SCORECARD = ['coverage', 'leakage', 'dde', 'aging', 'automation', 'milestones', 'environment', 'tsr', 'csat', 'resource', 'demand', 'commercial', 'raid'];
const EXTRA = ['execution', 'readiness'];
const RAGS = ['Green', 'Amber', 'Red', 'Grey'];
const TODAY = '2026-12-31'; // fixed "today" so the computation never depends on the real clock

const samples = kpiSamples().map((s) => ({ folder: s.folder, data: K.parse(readWb(s.file)) }));

test('there are five sample portfolios and each parses with weeks, defects, TSRs and milestones', () => {
  assert.equal(samples.length, 5);
  samples.forEach(({ folder, data }) => {
    assert.equal(data.kind, 'kpi');
    assert.equal(data.config.portfolio, folder, 'Config > Portfolio Name matches the folder');
    assert.ok(data.snapshots.length >= 10, folder + ' weekly rows');
    assert.ok(data.defects.length > 0 && data.tsrs.length > 0 && data.milestones.length > 0, folder);
    assert.ok(data.holidays.length > 10, folder + ' bank holidays');
    assert.deepEqual(data.warnings, [], folder + ' sample data should parse without warnings');
    data.snapshots.forEach((s, i) => { if (i) assert.ok(s.weekEnding > data.snapshots[i - 1].weekEnding, 'snapshots ascend'); });
    assert.ok(data.snapshots.every((s) => D.dow(s.weekEnding) === 5), folder + ': all week endings are Fridays');
  });
});

test('computeAll: every sample portfolio yields the 13 scorecard KPIs + 2 extras with valid RAG values', () => {
  samples.forEach(({ folder, data }) => {
    const res = K.computeAll(data, K.monthPeriod(K.months(data).slice(-2)[0]), { today: TODAY });
    assert.equal(res.items.length, 15, folder);
    assert.deepEqual(res.scorecard.map((x) => x.key), SCORECARD, folder + ' scorecard order');
    assert.deepEqual(res.items.filter((x) => K.metaByKey[x.key].extra).map((x) => x.key), EXTRA);
    res.items.forEach((it) => {
      assert.ok(RAGS.includes(it.rag), folder + '/' + it.key + ' rag ' + it.rag);
      assert.ok(RAGS.includes(it.autoRag), folder + '/' + it.key + ' autoRag ' + it.autoRag);
      assert.equal(typeof it.position, 'string');
      assert.ok(!/NaN|undefined|Infinity|\[object/.test(it.position + ' ' + it.exec + ' ' + it.highlights.join(' ') + ' ' + it.concern.join(' ')), folder + '/' + it.key + ' text has a bad token');
    });
    assert.ok(['Green', 'Amber', 'Red'].includes(res.overall.rag), folder + ' overall');
    assert.equal(res.overall.computed, ATS.rag.worst(res.scorecard.map((x) => x.rag)), 'computed overall = worst scorecard RAG');
  });
});

test('computeAll never throws and never yields NaN text for any week or month of any sample portfolio', () => {
  samples.forEach(({ folder, data }) => {
    const periods = K.weeks(data).map(K.weekPeriod).concat(K.months(data).map(K.monthPeriod));
    periods.forEach((p) => {
      const res = K.computeAll(data, p, { today: TODAY });
      res.items.forEach((it) => {
        assert.notEqual(it.position, 'Error computing', folder + ' ' + p.key + ' ' + it.key);
        assert.ok(!/NaN|undefined/.test(it.position), folder + ' ' + p.key + ' ' + it.key + ': ' + it.position);
        if (it.metric && it.metric.value != null) assert.ok(Number.isFinite(it.metric.value), folder + ' ' + p.key + ' ' + it.key + ' metric');
      });
    });
  });
});

test('month roll-up: flow measures (test days, downtime) are summed over the weeks that end in the month', () => {
  samples.forEach(({ folder, data }) => {
    const mk = '2026-09', p = K.monthPeriod(mk);
    const weeks = data.snapshots.filter((s) => s.weekEnding >= p.start && s.weekEnding <= p.end);
    assert.ok(weeks.length >= 3, folder + ' has weeks in Sep 2026');
    const days = weeks.reduce((a, s) => a + s.testDays, 0), down = weeks.reduce((a, s) => a + s.downtime, 0);
    const env = K.computeAll(data, p, { today: TODAY }).byKey.environment;
    assert.equal(env.detail.days, days, folder + ' summed test days');
    assert.equal(env.detail.down, down, folder + ' summed downtime');
    assert.equal(env.detail.req, days * data.th.hoursPerTestDay);
    assert.ok(Math.abs(env.detail.avail - (1 - down / (days * data.th.hoursPerTestDay))) < 1e-12);
    // each single week of the month, summed, equals the month
    const perWeek = weeks.map((s) => K.computeAll(data, K.weekPeriod(s.weekEnding), { today: TODAY, withPrev: false }).byKey.environment.detail);
    assert.equal(perWeek.reduce((a, d) => a + d.down, 0), down);
    assert.equal(perWeek.reduce((a, d) => a + d.days, 0), days);
  });
});

test('month roll-up: snapshot measures take the latest week of the month', () => {
  samples.forEach(({ folder, data }) => {
    const p = K.monthPeriod('2026-09');
    const last = data.snapshots.filter((s) => s.weekEnding <= p.end).pop();
    const res = K.computeAll(data, p, { today: TODAY });
    assert.equal(res.overall.snapWeek, last.weekEnding, folder);
    assert.equal(res.byKey.coverage.detail.snapWeek, last.weekEnding);
    const asWeek = K.computeAll(data, K.weekPeriod(last.weekEnding), { today: TODAY });
    ['coverage', 'automation', 'resource', 'commercial', 'execution'].forEach((k) => {
      assert.equal(res.byKey[k].position, asWeek.byKey[k].position, folder + '/' + k + ': month == its last week');
      assert.equal(res.byKey[k].rag, asWeek.byKey[k].rag, folder + '/' + k);
    });
  });
});

test('"as of" semantics: a past month is not changed by data added later', () => {
  const { data } = samples.find((s) => s.folder === 'PAYE');
  const aug = K.computeAll(data, K.monthPeriod('2026-08'), { today: TODAY });
  const trimmed = JSON.parse(JSON.stringify(data));
  delete trimmed._hols; // cached Set, not JSON-cloneable
  trimmed.snapshots = trimmed.snapshots.filter((s) => s.weekEnding <= '2026-08-31');
  trimmed.defects = trimmed.defects.filter((d) => d.raised <= '2026-08-31');
  trimmed.topicProgress = trimmed.topicProgress.filter((t) => t.weekEnding <= '2026-08-31');
  const augTrim = K.computeAll(trimmed, K.monthPeriod('2026-08'), { today: TODAY });
  ['coverage', 'environment', 'execution', 'dde'].forEach((k) => assert.equal(augTrim.byKey[k].position, aug.byKey[k].position, k));
});

test('computeAll: period metadata and previous-period link', () => {
  const { data } = samples[0];
  const res = K.computeAll(data, K.monthPeriod('2026-09'), { today: TODAY });
  assert.equal(res.period.start, '2026-09-01');
  assert.equal(res.period.end, '2026-09-30');
  assert.equal(res.prevPeriod.key, '2026-08');
  assert.equal(res.prev.period.key, '2026-08');
  assert.equal(res.items[0].prev, res.prev.byKey[res.items[0].key]);
  const wk = K.computeAll(data, K.weekPeriod('2026-09-25'), { today: TODAY });
  assert.equal(wk.period.start, '2026-09-19');
  assert.equal(wk.prevPeriod.key, '2026-09-18');
  assert.equal(K.months(data).join(), '2026-07,2026-08,2026-09,2026-10');
});

test('computeAll: asOf is capped at today so a future period never reads beyond it', () => {
  const { data } = samples[0];
  const res = K.computeAll(data, K.monthPeriod('2026-09'), { today: '2026-09-10' });
  assert.equal(res.asOf, '2026-09-10');
  assert.equal(K.computeAll(data, K.monthPeriod('2026-09'), { today: TODAY }).asOf, '2026-09-30');
});

test('RAG overrides from Excel win over computed colours and keep both visible', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Commentary', 'Week Ending', (aoa, c) => {
    c.append({ 'Week Ending': '2026-09-25', KPI: 'Environment Availability', 'RAG Override': 'Red', 'Executive Commentary': 'Manual wording from Excel' });
    c.append({ 'Week Ending': '2026-09-25', KPI: 'Overall', 'RAG Override': 'Amber', 'Executive Commentary': 'Overall words' });
  });
  const data = K.parse(wb), res = K.computeAll(data, K.weekPeriod('2026-09-25'), { today: TODAY });
  const env = res.byKey.environment;
  assert.equal(env.rag, 'Red');
  assert.equal(env.ragOverridden, env.autoRag !== 'Red');
  assert.equal(env.exec, 'Manual wording from Excel');
  assert.equal(env.src.exec, 'excel');
  assert.equal(res.overall.rag, 'Amber');
  assert.equal(res.overall.declared, 'Amber');
  assert.equal(res.overall.summary, 'Overall words');
  assert.equal(res.byKey.coverage.src.exec, 'auto', 'KPIs without commentary stay auto-drafted');
});

test('computeAll: RAID KPI uses the RAID log when provided and is empty otherwise', () => {
  const kdata = samples.find((s) => s.folder === 'Self Assessment').data;
  const raid = ATS.raid.parse(sampleWb('Self Assessment', 'ATS_RAID_Log.xlsx'));
  const without = K.computeAll(kdata, K.monthPeriod('2026-09'), { today: TODAY }).byKey.raid;
  assert.equal(without.empty, true);
  assert.equal(without.rag, 'Grey');
  const withRaid = K.computeAll(kdata, K.monthPeriod('2026-09'), { today: TODAY, raid }).byKey.raid;
  assert.equal(withRaid.empty, false);
  assert.equal(withRaid.rag, 'Red', 'a Very High item is open');
  assert.equal(withRaid.metric.value, withRaid.detail.veryHigh + withRaid.detail.high);
});

test('the blank weekly template parses to zero rows and computes without errors', () => {
  const data = K.parse(templateWb('ATS_Weekly_Data_Template.xlsx'));
  assert.equal(data.snapshots.length + data.defects.length + data.tsrs.length + data.milestones.length, 0);
  assert.deepEqual(K.months(data), []);
  assert.deepEqual(K.weeks(data), []);
  const res = K.computeAll(data, K.monthPeriod('2026-09'), { today: TODAY });
  assert.equal(res.items.length, 15);
  res.items.forEach((it) => assert.notEqual(it.position, 'Error computing', it.key));
  assert.equal(res.byKey.coverage.empty, true);
  assert.equal(res.byKey.leakage.notInProd, true, 'no go-live date => Not in Production');
});

test('K.parse returns null for a non-KPI workbook', () => {
  assert.equal(K.parse(templateWb('ATS_RAID_Log_Template.xlsx')), null);
});

test('thresholds from Config override the defaults (and ratios accept % text)', () => {
  const wb = sampleWb('PAYE', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Config', 'Setting', (aoa, c) => {
    aoa.forEach((r) => { if (/^Defect Turnaround SLA/.test(r[0])) r[1] = 3; if (/^TSR SLA/.test(r[0])) r[1] = 7; if (/^Automation Target/i.test(r[0])) r[1] = '90%'; });
  });
  const th = K.parse(wb).th;
  assert.equal(th.turnSla, 3);
  assert.equal(th.tsrSla, 7);
  assert.equal(th.autoTarget, 0.9);
  assert.equal(th.hoursPerTestDay, 8, 'untouched settings keep their value');
});

test('defaultKey: weeks that are still in the future are ignored', () => {
  const past = ['2020-01-03', '2020-01-10', '2020-01-17'], future = ['2099-01-02', '2099-01-09'];
  assert.equal(K.defaultKey(past.concat(future), 'week', [past.concat(future).map((w) => ({ weekEnding: w }))]), '2020-01-17');
  assert.equal(K.defaultKey(past, 'week', [past.map((w) => ({ weekEnding: w }))]), '2020-01-17');
  assert.equal(K.defaultKey([], 'week', [[]]), null);
});

test('defaultKey: only-future data falls back to the latest period', () => {
  const future = ['2099-01-02', '2099-01-09'];
  assert.equal(K.defaultKey(future, 'week', [future.map((w) => ({ weekEnding: w }))]), '2099-01-09');
});

test('defaultKey: a month needs three started weeks, otherwise the previous month is shown', () => {
  const snaps = (ws) => [ws.map((w) => ({ weekEnding: w }))];
  const twoWeeksOfFeb = ['2020-01-03', '2020-01-10', '2020-01-17', '2020-01-24', '2020-01-31', '2020-02-07', '2020-02-14'];
  assert.equal(K.defaultKey(['2020-01', '2020-02'], 'month', snaps(twoWeeksOfFeb)), '2020-01');
  const threeWeeksOfFeb = twoWeeksOfFeb.concat(['2020-02-21']);
  assert.equal(K.defaultKey(['2020-01', '2020-02'], 'month', snaps(threeWeeksOfFeb)), '2020-02');
  const withFuture = twoWeeksOfFeb.concat(['2099-03-06', '2099-03-13', '2099-03-20']);
  assert.equal(K.defaultKey(['2020-01', '2020-02', '2099-03'], 'month', snaps(withFuture)), '2020-01', 'pre-filled future months are skipped');
  assert.equal(K.defaultKey(['2020-01'], 'month', snaps(['2020-01-10'])), '2020-01', 'a single month is always shown');
});

test('weeklySeries returns one computed result per week, ending at the requested week', () => {
  const { data } = samples[0];
  const s = K.weeklySeries(data, '2026-09-25', 4, { today: TODAY });
  assert.equal(s.length, 4);
  assert.equal(s[3].we, '2026-09-25');
  assert.deepEqual(s.map((x) => x.we), ['2026-09-04', '2026-09-11', '2026-09-18', '2026-09-25']);
  s.forEach((x) => assert.equal(x.res.items.length, 15));
});

test('milestones: a forecast slip before the due date is Forecast Late, not On Schedule', () => {
  const th = { msWindow: 5, msAmberShare: 0.2 };
  const m = { name: 'Go-live rehearsal', due: '2026-10-30', forecast: '2026-11-04', completed: '', critical: false };
  const ev = K.msEval(m, '2026-09-25', th);
  assert.equal(ev.status, 'Forecast Late');
  assert.equal(ev.rag, 'Amber', 'a 5-day slip is Amber, not Green');
  assert.equal(ev.slip, 5);
  assert.equal(ev.daysTo, 35);
  assert.equal(K.msEval({ ...m, critical: true }, '2026-09-25', th).rag, 'Red', 'a critical forecast slip is Red');
  assert.equal(K.msEval({ ...m, forecast: '2026-11-20' }, '2026-09-25', th).rag, 'Red', 'a slip beyond the amber window is Red');
  assert.equal(K.msEval({ ...m, forecast: '2026-10-30' }, '2026-09-25', th).status, 'On Schedule', 'a forecast on the due date is not late');
  assert.equal(K.msEval(m, '2026-11-02', th).status, 'Overdue', 'once the due date passes it is Overdue, not Forecast Late');
  const data = JSON.parse(JSON.stringify(samples[0].data)); delete data._hols;
  data.milestones = [m,
    { name: 'Done thing', due: '2026-09-01', forecast: '', completed: '2026-08-30', critical: false },
    { name: 'Later thing', due: '2026-12-01', forecast: '', completed: '', critical: false }];
  const res = K.computeAll(data, K.weekPeriod('2026-09-25'), { today: TODAY }).byKey.milestones;
  assert.equal(res.detail.forecastLate, 1);
  assert.equal(res.detail.onSched, 1, 'forecast-late milestones are not counted as on schedule');
  assert.match(res.position, /1 forecast late/);
  assert.ok(res.concern.some((s) => /Go-live rehearsal is forecast to complete 5 days after its planned date/.test(s)), res.concern.join(' | '));
  assert.equal(res.rag, 'Amber', 'one amber of three exceeds the 20% share');
  // a lone forecast slip among many milestones keeps the KPI Green by share, but still surfaces
  data.milestones = [m].concat(Array.from({ length: 9 }, (_, i) => ({ name: 'Future ' + i, due: '2027-0' + (i + 1) + '-15', forecast: '', completed: '', critical: false })));
  const quiet = K.computeAll(data, K.weekPeriod('2026-09-25'), { today: TODAY }).byKey.milestones;
  assert.equal(quiet.rag, 'Green', 'the amber-share rule is unchanged');
  assert.match(quiet.position, /1 forecast late/);
  assert.ok(quiet.concern.some((s) => /forecast to complete 5 days after/.test(s)), 'the slip still surfaces as a concern');
});

test('computeAll: an errored scorecard KPI floors the overall RAG at Amber', () => {
  const data = JSON.parse(JSON.stringify(samples[0].data)); delete data._hols;
  data.milestones = undefined; // kMilestones throws on .length
  const res = K.computeAll(data, K.weekPeriod('2026-09-25'), { today: TODAY });
  assert.equal(res.byKey.milestones.errored, true);
  assert.equal(res.byKey.milestones.position, 'Error computing');
  assert.deepEqual(res.overall.errored, ['milestones']);
  assert.ok(['Amber', 'Red'].includes(res.overall.computed), 'computed floored: ' + res.overall.computed);
  assert.ok(['Amber', 'Red'].includes(res.overall.rag), 'overall floored: ' + res.overall.rag);
  // a manual Overall override is an explicit human decision and still wins over the floor
  data.commentary.push({ row: 999, weekEnding: '2026-09-25', kpi: 'Overall', highlights: '', concern: '', actions: '', exec: '', ragOverride: 'Green', positionOverride: '' });
  const overridden = K.computeAll(data, K.weekPeriod('2026-09-25'), { today: TODAY });
  assert.equal(overridden.overall.rag, 'Green', 'manual Overall override wins');
  assert.deepEqual(overridden.overall.errored, ['milestones'], 'the failure is still reported');
  // healthy data reports no errored KPIs
  assert.deepEqual(K.computeAll(samples[0].data, K.weekPeriod('2026-09-25'), { today: TODAY }).overall.errored, []);
});

test('delta: direction and goodness follow the metric\'s "better" direction', () => {
  const mk = (cur, prev, better, fmt) => ({ metric: { value: cur, better, fmt: fmt || 'pct' }, prev: { metric: { value: prev } } });
  const up = K.delta(mk(0.9, 0.8, 'up'));
  assert.equal(up.dir, 1); assert.equal(up.good, true); assert.equal(up.text, '▲ 10.0 pts');
  const downBad = K.delta(mk(0.7, 0.8, 'up'));
  assert.equal(downBad.dir, -1); assert.equal(downBad.good, false);
  assert.equal(K.delta(mk(3, 5, 'down', 'int')).good, true);
  assert.equal(K.delta(mk(5, 5, 'up')).text, 'no change');
  assert.equal(K.delta({ metric: { value: 1 } }), null, 'no previous period');
  assert.equal(K.delta(mk(null, 5, 'up')), null);
});

test('automation RAG: rated on the lower of test-data and test-case automation, with a Red band', () => {
  const auto = (tdDone, tcDone, prev) => {
    const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
    edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
      const rows = c.dataRows(), last = rows[rows.length - 1], before = rows[rows.length - 2];
      const set = (r, td, tc) => {
        aoa[r.i][c.col('Automatable Test Data Setups')] = 100; aoa[r.i][c.col('Automated Test Data Setups')] = td;
        aoa[r.i][c.col('Automatable Test Cases')] = 100; aoa[r.i][c.col('Automated Test Cases')] = tc;
      };
      set(last, tdDone, tcDone);
      if (prev) set(before, prev[0], prev[1]);
    });
    const data = K.parse(wb);
    const last = data.snapshots[data.snapshots.length - 1];
    return K.computeAll(data, K.weekPeriod(last.weekEnding), { today: TODAY }).byKey.automation;
  };
  // target is 95%: perfect test-data automation cannot mask 60% test-case automation
  const masked = auto(100, 60, [100, 100]);
  assert.equal(masked.rag, 'Amber', 'lower measure (60%) is below target and not improving');
  assert.equal(masked.metric.value, 0.6);
  assert.equal(masked.detail.binding, 'test cases');
  assert.match(masked.concern.join(' '), /test case execution remains manual/);
  // both measures below half the target -> Red
  assert.equal(auto(40, 30, [40, 30]).rag, 'Red');
  // both at/above target -> Green
  assert.equal(auto(96, 97, [96, 97]).rag, 'Green');
  // improving lower measure is Green even below target
  assert.equal(auto(80, 80, [50, 50]).rag, 'Green', 'lower measure improved 50% -> 80%');
});

test('leakage: production defects with unrecognised priorities are unbanded, counted, and floor the RAG at Amber', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    c.dataRows().forEach((x) => aoa[x.i].fill(''));
    [['UNB-1', '', '1'], ['UNB-2', '1', '1'], ['UNB-3', 'Sev1', '1'], ['UNB-4', 'Major', '2']].forEach(([id, pri, sev]) =>
      c.append({ 'Defect ID': id, Summary: 'Unbanded production defect', Priority: pri, Severity: sev, 'Raised Date': '2026-08-10', Status: 'Open', 'Found In': 'Production' }));
  });
  const data = K.parse(wb);
  assert.equal(data.defects.length, 4);
  const lk = K.computeAll(data, K.monthPeriod('2026-09'), { today: TODAY }).byKey.leakage;
  assert.equal(lk.metric.value, 4, 'all four production defects are counted');
  assert.deepEqual(lk.detail.counts, [0, 0, 0], 'none of them fall in a P1/P2/P3 band');
  assert.equal(lk.detail.unbanded, 4);
  assert.equal(lk.detail.counts.reduce((a, b) => a + b, 0) + lk.detail.unbanded, lk.metric.value, 'banded + unbanded = production total');
  assert.equal(lk.rag, 'Amber', 'leakage cannot be Green while production defects are unbanded');
  assert.equal(lk.autoRag, 'Amber');
  assert.match(lk.highlights.join(' '), /unreadable priority/);
  assert.match(lk.concern.join(' '), /unbanded/);
});

test('leakage: unbanded concern text does not claim "held at Amber" when banded leakage is already Red', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    c.dataRows().forEach((x) => aoa[x.i].fill(''));
    c.append({ 'Defect ID': 'BND-1', Summary: 'Banded P1 production defect', Priority: 'P1', Severity: '1', 'Raised Date': '2026-08-10', Status: 'Open', 'Found In': 'Production' });
    c.append({ 'Defect ID': 'UNB-1', Summary: 'Unbanded production defect', Priority: 'Sev1', Severity: '1', 'Raised Date': '2026-08-10', Status: 'Open', 'Found In': 'Production' });
  });
  const lk = K.computeAll(K.parse(wb), K.monthPeriod('2026-09'), { today: TODAY }).byKey.leakage;
  assert.equal(lk.detail.unbanded, 1);
  assert.equal(lk.rag, 'Red', 'a banded P1 makes leakage Red regardless of the unbanded defect');
  assert.doesNotMatch(lk.concern.join(' '), /held at Amber/, 'concern text must not claim Amber when leakage is Red');
  assert.match(lk.concern.join(' '), /cannot be Green until/);
});

test('leakage: an unbanded defect from an earlier quarter does not hold the current quarter off Green', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    c.dataRows().forEach((x) => aoa[x.i].fill(''));
    c.append({ 'Defect ID': 'UNB-OLD', Summary: 'Unbanded production defect from an earlier quarter', Priority: 'Sev1', Severity: '1', 'Raised Date': '2026-02-10', Status: 'Open', 'Found In': 'Production' });
  });
  const lk = K.computeAll(K.parse(wb), K.monthPeriod('2026-09'), { today: TODAY }).byKey.leakage;
  assert.equal(lk.detail.unbanded, 0, 'leakage only counts the reporting quarter');
  assert.equal(lk.rag, 'Green');
});

test('leakage: recognised priorities keep their existing banding (a production P1 is Red, none unbanded)', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    c.dataRows().forEach((x) => aoa[x.i].fill(''));
    c.append({ 'Defect ID': 'BND-1', Summary: 'Banded production defect', Priority: 'P1', Severity: '1', 'Raised Date': '2026-08-10', Status: 'Open', 'Found In': 'Production' });
  });
  const lk = K.computeAll(K.parse(wb), K.monthPeriod('2026-09'), { today: TODAY }).byKey.leakage;
  assert.deepEqual(lk.detail.counts, [1, 0, 0]);
  assert.equal(lk.detail.unbanded, 0);
  assert.equal(lk.rag, 'Red');
});

// ---- #31 part 1 (PR D1): status synonyms + Found In dominance -----------------------------

test('#31 D1: Cancelled / Duplicate / Won\'t Fix defect statuses normalise to "Cancelled" and drop out of open counts', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    c.dataRows().forEach((x) => aoa[x.i].fill(''));
    [['CX-1', 'Cancelled'], ['CX-2', 'Duplicate'], ['CX-3', "Won't Fix"], ['CX-4', 'Wontfix'], ['CX-5', 'Cancelled - duplicate of CX-2']].forEach(([id, st]) =>
      c.append({ 'Defect ID': id, Summary: 'Excluded-status defect', Priority: 'P2', Severity: '2', 'Raised Date': '2026-08-10', Status: st, 'Found In': 'SIT', 'Test Type': 'SIT' }));
    c.append({ 'Defect ID': 'OP-1', Summary: 'Genuinely open defect', Priority: 'P2', Severity: '2', 'Raised Date': '2026-08-10', Status: 'Open', 'Found In': 'SIT', 'Test Type': 'SIT' });
  });
  const data = K.parse(wb);
  assert.equal(data.defects.length, 6);
  data.defects.filter((d) => d.id.startsWith('CX')).forEach((d) => assert.equal(d.status, 'Cancelled', d.id + ' normalises to the canonical Cancelled label'));
  assert.equal(typeof K.isExcluded, 'function', 'K.isExcluded helper exists');
  data.defects.forEach((d) => assert.equal(K.isExcluded(d), d.id.startsWith('CX'), d.id + ' isExcluded'));
  assert.equal(K.isExcluded({ status: 'Rejected' }), true, 'Rejected stays excluded');
  assert.equal(K.isExcluded({ status: 'Open' }), false);
  const res = K.computeAll(data, K.monthPeriod('2026-09'), { today: TODAY });
  assert.equal(res.byKey.dde.detail.cumulTotal, 1, 'DDE cumulative counts only the genuinely open defect');
  assert.deepEqual(res.byKey.aging.detail.open.map((x) => x.d.id), ['OP-1'], 'aging open list excludes Cancelled defects');
});

test('#31 D1: a Cancelled production P1 no longer drives Leakage Red', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    c.dataRows().forEach((x) => aoa[x.i].fill(''));
    c.append({ 'Defect ID': 'CX-P1', Summary: 'Cancelled production P1', Priority: 'P1', Severity: '1', 'Raised Date': '2026-08-10', Status: 'Cancelled', 'Found In': 'Production' });
  });
  const lk = K.computeAll(K.parse(wb), K.monthPeriod('2026-09'), { today: TODAY }).byKey.leakage;
  assert.equal(lk.detail.list.length, 0, 'a cancelled production defect is not in the leakage list');
  assert.deepEqual(lk.detail.counts, [0, 0, 0]);
  assert.equal(lk.rag, 'Green', 'leakage is Green once the only production P1 is cancelled');
});

test('#31 D1: a Cancelled TSR is treated like a Withdrawn one (not live)', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'TSR_Log', 'TSR Ref', (aoa, c) => {
    c.dataRows().forEach((x) => aoa[x.i].fill(''));
    c.append({ 'TSR Ref': 'TSR-CX', Description: 'Cancelled TSR', 'Received Date': '2026-09-01', Status: 'Cancelled' });
    c.append({ 'TSR Ref': 'TSR-OP', Description: 'Open TSR', 'Received Date': '2026-09-01', Status: 'Open' });
  });
  const data = K.parse(wb);
  assert.equal(data.tsrs.find((t) => t.ref === 'TSR-CX').status, 'Withdrawn', 'Cancelled normalises to Withdrawn');
  const tsr = K.computeAll(data, K.monthPeriod('2026-09'), { today: TODAY }).byKey.tsr;
  assert.deepEqual(tsr.detail.items.map((x) => x.t.ref), ['TSR-OP'], 'only the open TSR is live');
});

test('#31 D1: Resigned resourcing counts as Left and Inactive is not part of the active roster', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Resourcing', 'Role', (aoa, c) => {
    c.dataRows().forEach((x) => aoa[x.i].fill(''));
    c.append({ Role: 'Tester', Name: 'Resigned Person', Organisation: 'Org', Allocation: '100%', Status: 'Resigned' });
    c.append({ Role: 'Tester', Name: 'Inactive Person', Organisation: 'Org', Allocation: '100%', Status: 'Inactive' });
    c.append({ Role: 'Tester', Name: 'Active Person', Organisation: 'Org', Allocation: '100%', Status: 'Active' });
  });
  const data = K.parse(wb);
  assert.equal(data.resourcing.find((x) => x.name === 'Resigned Person').status, 'Left', 'Resigned normalises to Left');
  assert.equal(data.resourcing.find((x) => x.name === 'Inactive Person').status, 'Inactive', 'Inactive keeps its own label');
  const res = K.computeAll(data, K.monthPeriod('2026-09'), { today: TODAY }).byKey.resource;
  assert.deepEqual(res.detail.roster.map((x) => x.name), ['Active Person'], 'roster contains only the active person');
});

test('#31 D1: Found In dominates Test Type, and "Non-production" classifies as Testing', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    c.dataRows().forEach((x) => aoa[x.i].fill(''));
    c.append({ 'Defect ID': 'FI-1', Summary: 'x', Priority: 'P2', Severity: '2', 'Raised Date': '2026-08-10', Status: 'Open', 'Found In': 'Production', 'Test Type': 'SIT' });
    c.append({ 'Defect ID': 'FI-2', Summary: 'x', Priority: 'P2', Severity: '2', 'Raised Date': '2026-08-10', Status: 'Open', 'Found In': 'SIT', 'Test Type': 'Production Support' });
    c.append({ 'Defect ID': 'FI-3', Summary: 'x', Priority: 'P2', Severity: '2', 'Raised Date': '2026-08-10', Status: 'Open', 'Found In': 'Non-production', 'Test Type': '' });
    c.append({ 'Defect ID': 'FI-4', Summary: 'x', Priority: 'P2', Severity: '2', 'Raised Date': '2026-08-10', Status: 'Open', 'Found In': '', 'Test Type': 'Production' });
    c.append({ 'Defect ID': 'FI-5', Summary: 'x', Priority: 'P2', Severity: '2', 'Raised Date': '2026-08-10', Status: 'Open', 'Found In': 'Pre-Production', 'Test Type': 'Production' });
  });
  const byId = Object.fromEntries(K.parse(wb).defects.map((d) => [d.id, d.foundIn]));
  assert.deepEqual(byId, { 'FI-1': 'Production', 'FI-2': 'Testing', 'FI-3': 'Testing', 'FI-4': 'Production', 'FI-5': 'Testing' },
    'Production Found In stays Production; Testing Found In wins over a Production Test Type; blank Found In falls back to Test Type');
});

// ---- #32: KPI RAG / narrative must not contradict the data -------------------------------

const cloneData = (sample) => { const d = JSON.parse(JSON.stringify(sample.data)); delete d._hols; return d; };
const mkDefect = (id, foundIn, status) => ({ id, raised: '2026-09-05', resolved: status === 'Closed' || status === 'Rejected' ? '2026-09-10' : '', status: status || 'Closed', priority: 'P2 Medium', severity: '2', foundIn, testType: 'SIT', blocked: 0, owner: '', summary: 'x', topic: '' });
const ddeWith = (ft, fp, rej) => {
  const data = cloneData(samples[0]);
  data.defects = [];
  for (let i = 0; i < ft; i++) data.defects.push(mkDefect('T' + i, 'Testing'));
  for (let i = 0; i < fp; i++) data.defects.push(mkDefect('P' + i, 'Production', 'Open'));
  for (let i = 0; i < (rej || 0); i++) data.defects.push(mkDefect('R' + i, 'Testing', 'Rejected'));
  return K.computeAll(data, K.monthPeriod('2026-09'), { today: TODAY }).byKey.dde;
};

test('#32 DDE: production escapes cap the RAG by escape share (≤5% none, 5–10% Amber, >10% Red); the cap only lowers', () => {
  const none = ddeWith(95, 5); // 5% escapes, no rejections
  assert.equal(none.detail.escShare, 0.05);
  assert.equal(none.detail.escCap, null, 'a 5% escape share does not cap');
  assert.equal(none.rag, 'Green');
  const justOver5 = ddeWith(94, 6); // 6%
  assert.equal(justOver5.detail.escCap, 'Amber');
  assert.equal(justOver5.rag, 'Amber', 'a 6% escape share caps Green at Amber');
  const at10 = ddeWith(90, 10); // exactly 10%
  assert.equal(at10.detail.escCap, 'Amber', 'a 10% escape share caps at Amber, not Red');
  assert.equal(at10.rag, 'Amber');
  const over10 = ddeWith(89, 11); // 11%
  assert.equal(over10.detail.escCap, 'Red');
  assert.equal(over10.rag, 'Red', 'an 11% escape share caps at Red');
  const mass = ddeWith(2000, 250); // the charter case: 250 escapes, share 11.1%
  assert.equal(mass.rag, 'Red', '250 escapes cannot leave DDE Green');
  const rejRed = ddeWith(79, 6, 15); // rejection rate 15% (Red) with a 7% escape share (Amber cap)
  assert.equal(rejRed.detail.escCap, 'Amber');
  assert.equal(rejRed.rag, 'Red', 'the cap never raises a RAG the rejection rate already set');
});

test('#32 DDE: the narrative mentions escapes whenever any exist, and names the cap when it binds', () => {
  const clean = ddeWith(50, 0);
  assert.match(clean.exec, /remains effective/, 'no escapes: the original wording stands');
  assert.match(clean.highlights.join(' '), /no defects have escaped to production/);
  const some = ddeWith(95, 5); // escapes exist, no cap
  assert.match(some.exec, /escaped to production/, 'escapes are named in the exec summary');
  assert.doesNotMatch(some.exec, /remains effective:/, 'the unqualified claim is dropped when escapes exist');
  assert.match(some.highlights.join(' '), /escaped to production \(5\.0% of classified defects\)/);
  const capped = ddeWith(89, 11);
  assert.match(capped.exec, /caps DDE at Red/, 'a binding cap is named as the reason for the RAG');
  assert.match(capped.concern.join(' '), /no better than Red/, 'the concern explains the cap');
});

test('#32 automation: Green earned by improvement below target says so in the exec summary', () => {
  const auto = (tdDone, tcDone, prev) => {
    const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
    edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
      const rows = c.dataRows(), last = rows[rows.length - 1], before = rows[rows.length - 2];
      const set = (r, td, tc) => {
        aoa[r.i][c.col('Automatable Test Data Setups')] = 100; aoa[r.i][c.col('Automated Test Data Setups')] = td;
        aoa[r.i][c.col('Automatable Test Cases')] = 100; aoa[r.i][c.col('Automated Test Cases')] = tc;
      };
      set(last, tdDone, tcDone);
      if (prev) set(before, prev[0], prev[1]);
    });
    const data = K.parse(wb);
    const last = data.snapshots[data.snapshots.length - 1];
    return K.computeAll(data, K.weekPeriod(last.weekEnding), { today: TODAY }).byKey.automation;
  };
  const byImprovement = auto(30, 30, [20, 20]); // 30% vs a 95% target: Red band, but improving
  assert.equal(byImprovement.rag, 'Green', 'the documented improving rule still applies');
  assert.equal(byImprovement.detail.greenOnImprovement, true);
  assert.match(byImprovement.exec, /below the 95% target/, 'the exec summary acknowledges the shortfall');
  assert.match(byImprovement.exec, /improv/, 'and credits the improvement');
  const byTarget = auto(96, 97, [96, 97]);
  assert.equal(byTarget.rag, 'Green');
  assert.equal(byTarget.detail.greenOnImprovement, false, 'Green on target is not Green on improvement');
  assert.doesNotMatch(byTarget.exec, /below the 95% target/);
});

test('#32 automation: a blank "done" count is no data for that measure, not 0%', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
    const last = c.dataRows().pop();
    aoa[last.i][c.col('Automatable Test Data Setups')] = 100; aoa[last.i][c.col('Automated Test Data Setups')] = 100;
    aoa[last.i][c.col('Automatable Test Cases')] = 100; aoa[last.i][c.col('Automated Test Cases')] = '';
  });
  const data = K.parse(wb);
  const last = data.snapshots[data.snapshots.length - 1];
  const a = K.computeAll(data, K.weekPeriod(last.weekEnding), { today: TODAY }).byKey.automation;
  assert.equal(a.detail.tc, null, 'blank automated test cases is null, not 0');
  assert.equal(a.rag, 'Green', 'the reported measure (100% test data) carries the KPI');
  assert.match(a.position, /— test cases/);
  assert.doesNotMatch(a.highlights.join(' '), /covers — of/, 'no "covers — of N" highlight');
  // both measures blank -> the KPI itself is no-data Grey
  const wb2 = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb2, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
    const last2 = c.dataRows().pop();
    aoa[last2.i][c.col('Automated Test Data Setups')] = '';
    aoa[last2.i][c.col('Automated Test Cases')] = '';
  });
  const data2 = K.parse(wb2);
  const last2 = data2.snapshots[data2.snapshots.length - 1];
  const a2 = K.computeAll(data2, K.weekPeriod(last2.weekEnding), { today: TODAY }).byKey.automation;
  assert.equal(a2.empty, true);
  assert.equal(a2.rag, 'Grey');
});

test('#32 automation: ratios above 100% are clamped in the position (666% cannot display)', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
    const last = c.dataRows().pop();
    aoa[last.i][c.col('Automatable Test Data Setups')] = 150; aoa[last.i][c.col('Automated Test Data Setups')] = 999;
    aoa[last.i][c.col('Automatable Test Cases')] = 100; aoa[last.i][c.col('Automated Test Cases')] = 100;
  });
  const data = K.parse(wb);
  const last = data.snapshots[data.snapshots.length - 1];
  const a = K.computeAll(data, K.weekPeriod(last.weekEnding), { today: TODAY }).byKey.automation;
  assert.equal(a.detail.td, 1, 'the test-data ratio is clamped at 100%');
  assert.match(a.position, /^100% test data/);
  assert.doesNotMatch(a.position + a.exec, /666%/);
});

test('#32 coverage: covered requirements above the total clamp to 100%, not 1388%', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
    const last = c.dataRows().pop();
    aoa[last.i][c.col('High Risk – Requirements')] = 72;
    aoa[last.i][c.col('High Risk – Covered Reqs')] = 999;
  });
  const data = K.parse(wb);
  const last = data.snapshots[data.snapshots.length - 1];
  const cov = K.computeAll(data, K.weekPeriod(last.weekEnding), { today: TODAY }).byKey.coverage;
  assert.equal(cov.detail.levels.high.pct, 1, 'coverage share is clamped at 100%');
  assert.match(cov.position, /^100% High/);
  assert.doesNotMatch(cov.position + cov.exec + cov.highlights.join(' '), /1388/);
});

test('#32 resource: a blank Resources Actual is no-data Grey, not "null of 6 FTE" Red', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
    const last = c.dataRows().pop();
    aoa[last.i][c.col('Resources Planned')] = 6;
    aoa[last.i][c.col('Resources Actual')] = '';
  });
  const data = K.parse(wb);
  const last = data.snapshots[data.snapshots.length - 1];
  const r = K.computeAll(data, K.weekPeriod(last.weekEnding), { today: TODAY }).byKey.resource;
  assert.equal(r.empty, true);
  assert.equal(r.rag, 'Grey');
  assert.doesNotMatch(r.position + r.highlights.join(' ') + r.exec, /null/);
});

test('#32 commercial: with no forecast recorded the exec summary does not claim "above budget"', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
    const last = c.dataRows().pop();
    aoa[last.i][c.col('Forecast at Completion')] = '';
  });
  const data = K.parse(wb);
  assert.ok(data.snapshots[data.snapshots.length - 1].spend != null, 'spend is still recorded');
  const last = data.snapshots[data.snapshots.length - 1];
  const cm = K.computeAll(data, K.weekPeriod(last.weekEnding), { today: TODAY }).byKey.commercial;
  assert.equal(cm.rag, 'Grey');
  assert.doesNotMatch(cm.exec, /above budget/);
  assert.match(cm.exec, /cannot be assessed/);
});

test('#32 environment: downtime beyond the required hours floors availability at 0%, never −150%', () => {
  const wb = sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
    const last = c.dataRows().pop();
    aoa[last.i][c.col('Planned Test Days')] = 1;
    aoa[last.i][c.col('Downtime Hours')] = 20; // 20h down against 8 required hours = −150%
  });
  const data = K.parse(wb);
  const last = data.snapshots[data.snapshots.length - 1];
  const env = K.computeAll(data, K.weekPeriod(last.weekEnding), { today: TODAY }).byKey.environment;
  assert.equal(env.detail.avail, 0);
  assert.equal(env.position, '0.0%');
  assert.doesNotMatch(env.position + env.exec + env.highlights.join(' '), /-150|−150/);
});

test('#32 demand: planned demand with no availability recorded is Grey, not Green "Capacity aligned"', () => {
  const data = cloneData(samples[0]);
  data.demand.forEach((d) => { d.available = null; });
  const dm = K.computeAll(data, K.monthPeriod('2026-10'), { today: TODAY }).byKey.demand;
  assert.equal(dm.rag, 'Grey');
  assert.equal(dm.empty, true);
  assert.equal(dm.position, 'Availability not recorded');
  assert.equal(dm.metric.value, null);
  assert.doesNotMatch(dm.exec, /aligned/);
  const withAvail = K.computeAll(samples[0].data, K.monthPeriod('2026-10'), { today: TODAY }).byKey.demand;
  assert.notEqual(withAvail.position, 'Availability not recorded', 'recorded availability keeps the normal path');
});

test('#32 milestones: adherence excludes forecast-late and forecast-passed milestones; the exec counts all variance', () => {
  const th = { msWindow: 5, msAmberShare: 0.2 };
  const passed = { name: 'Forecast slipped away', due: '2026-10-30', forecast: '2026-09-20', completed: '', critical: false };
  const evP = K.msEval(passed, '2026-09-25', th);
  assert.equal(evP.status, 'Forecast Passed', 'a forecast date that has passed without completion is not "On Schedule"');
  assert.equal(evP.rag, 'Amber');
  const data = cloneData(samples[0]);
  data.milestones = [
    { name: 'Late forecast', due: '2026-10-30', forecast: '2026-11-04', completed: '', critical: false },
    { name: 'Fine one', due: '2026-12-01', forecast: '', completed: '', critical: false }];
  const ms = K.computeAll(data, K.weekPeriod('2026-09-25'), { today: TODAY }).byKey.milestones;
  assert.equal(ms.detail.forecastLate, 1);
  assert.equal(ms.detail.adherence, 0.5, 'forecast-late milestones no longer count as on schedule');
  data.milestones = [
    { name: 'Overdue one', due: '2026-09-01', forecast: '', completed: '', critical: false },
    { name: 'Late forecast', due: '2026-10-30', forecast: '2026-11-04', completed: '', critical: false },
    { name: 'Fine one', due: '2026-12-01', forecast: '', completed: '', critical: false }];
  const ms2 = K.computeAll(data, K.weekPeriod('2026-09-25'), { today: TODAY }).byKey.milestones;
  assert.equal(ms2.detail.adherence, 1 / 3);
  assert.doesNotMatch(ms2.exec, /single milestone/, 'variance across two milestones is not "concentrated in a single milestone"');
  assert.match(ms2.exec, /2 milestones/);
});
