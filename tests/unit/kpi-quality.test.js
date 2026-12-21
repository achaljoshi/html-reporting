'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { ATS, XLSX, sampleWb, edit, dropSheet, lastFriday } = require('../helpers/app');
const K = ATS.kpi, D = ATS.date;

const base = () => sampleWb('Self Assessment', 'ATS_Weekly_Data.xlsx');
const msgs = (data, sheet) => K.quality(data).filter((w) => !sheet || w.sheet === sheet).map((w) => w.msg);
const has = (list, re) => list.some((m) => re.test(m));
// keep only the first n weekly rows so the data is certain to be old (the sample's own dates are in 2026)
const truncate = (wb, n) => edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => { c.dataRows().slice(n).forEach((x) => aoa[x.i].fill('')); });
// make the latest weekly row a recent Friday so the data is "fresh" whatever the real date is
const freshen = (wb) => edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => { const rows = c.dataRows(); aoa[rows[rows.length - 1].i][c.col('Week Ending')] = lastFriday(0); });

test('quality: a clean, fresh sample workbook has no warnings', () => {
  const data = K.parse(freshen(base()));
  assert.deepEqual(K.quality(data), []);
});

test('quality: text in a number cell is reported and the value ignored', () => {
  const wb = base();
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => { const r = c.dataRows()[2]; aoa[r.i][c.col('Downtime Hours')] = 'about four'; });
  const data = K.parse(wb);
  const w = data.warnings.filter((x) => x.sheet === 'Weekly_Snapshot');
  assert.equal(w.length, 1);
  assert.match(w[0].msg, /"about four" in Downtime Hours is not a number/);
  assert.match(w[0].msg, /^W\/E 2026-07-24/);
  assert.equal(data.snapshots[2].downtime, null);
  assert.ok(has(msgs(data, 'Weekly_Snapshot'), /not a number/), 'also surfaced by K.quality');
});

test('quality: a weekly row with an unreadable date is dropped and reported', () => {
  const wb = base();
  const before = K.parse(base()).snapshots.length;
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => { aoa[c.dataRows()[3].i][c.col('Week Ending')] = '2026-25-09'; });
  const data = K.parse(wb);
  assert.equal(data.snapshots.length, before - 1);
  assert.ok(has(msgs(data, 'Weekly_Snapshot'), /"2026-25-09" is not a valid date — this row is not counted/));
});

test('quality: an empty Week Ending on a row with data is reported', () => {
  const wb = base();
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => { aoa[c.dataRows()[1].i][c.col('Week Ending')] = ''; });
  assert.ok(has(msgs(K.parse(wb), 'Weekly_Snapshot'), /Week Ending is empty/));
});

test('quality: a duplicated Week Ending is reported and only the later row is counted', () => {
  const wb = base();
  const before = K.parse(base()).snapshots.length;
  let rows, we;
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
    rows = c.dataRows();
    we = aoa[rows[0].i][c.col('Week Ending')];
    aoa[rows[1].i][c.col('Week Ending')] = we;
  });
  const data = K.parse(wb);
  assert.equal(data.snapshots.length, before - 1);
  const dup = msgs(data, 'Weekly_Snapshot').filter((m) => /appears twice/.test(m));
  assert.equal(dup.length, 1);
  assert.match(dup[0], new RegExp('rows ' + (rows[0].i + 1) + ' and ' + (rows[1].i + 1)));
  // the later row wins: the surviving snapshot for that week carries the second row's sheet row
  assert.equal(data.snapshots.find((s) => s.weekEnding === D.toIso(we)).row, rows[1].i + 1);
});

test('quality: a missing Bank_Holidays sheet is reported, not silently treated as no holidays', () => {
  const data = K.parse(dropSheet(base(), 'Bank_Holidays'));
  assert.deepEqual(data.holidays, []);
  assert.ok(has(msgs(data, 'Bank_Holidays'), /No bank holidays were read \(sheet missing or empty\)/));
  // a workbook with holidays read does not warn
  assert.ok(!has(msgs(K.parse(base()), 'Bank_Holidays'), /bank holidays/i));
});

test('quality: defects / TSRs / milestones with unreadable dates or no ID are reported, not silently lost', () => {
  const wb = base();
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => { aoa[c.dataRows()[0].i][c.col('Raised Date')] = 'next Tuesday'; aoa[c.dataRows()[1].i][c.col('Defect ID')] = ''; });
  edit(wb, 'TSR_Log', 'TSR Ref', (aoa, c) => { aoa[c.dataRows()[0].i][c.col('Received Date')] = '31/02/2026'; });
  edit(wb, 'Milestones', 'Milestone', (aoa, c) => { aoa[c.dataRows()[0].i][c.col('Due Date')] = ''; });
  const clean = K.parse(base());
  const data = K.parse(wb);
  assert.equal(data.defects.length, clean.defects.length - 2);
  assert.equal(data.tsrs.length, clean.tsrs.length - 1);
  assert.equal(data.milestones.length, clean.milestones.length - 1);
  assert.ok(has(msgs(data, 'Defect_Log'), /Raised Date "next Tuesday" is not a valid date/));
  assert.ok(has(msgs(data, 'Defect_Log'), /Defect ID is empty/));
  assert.ok(has(msgs(data, 'TSR_Log'), /Received Date "31\/02\/2026" is not a valid date/));
  assert.ok(has(msgs(data, 'Milestones'), /Due Date is empty/));
});

test('quality: UK day-first dates in cells are understood, not flagged', () => {
  const wb = base();
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => { aoa[c.dataRows()[0].i][c.col('Raised Date')] = '25/09/2026'; aoa[c.dataRows()[1].i][c.col('Raised Date')] = 'Sep 25, 2026'; });
  const data = K.parse(wb);
  assert.deepEqual(data.warnings, []);
  assert.equal(data.defects.find((d) => d.raised === '2026-09-25') !== undefined, true);
});

test('quality: future (pre-filled) weeks are flagged and still counted', () => {
  const wb = freshen(base());
  const future = '2099-01-02'; // a Friday
  assert.equal(D.dow(future), 5);
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => { c.append({ 'Week Ending': future }); });
  const data = K.parse(wb);
  assert.ok(data.snapshots.some((s) => s.weekEnding === future));
  assert.ok(has(msgs(data, 'Weekly_Snapshot'), /W\/E 2099-01-02 is in the future — it looks pre-filled/));
});

test('quality: stale data (latest week more than 9 days old) is flagged, fresh data is not', () => {
  const stale = K.parse(truncate(base(), 4));
  const w = msgs(stale, 'Weekly_Snapshot').filter((m) => /days old/.test(m));
  assert.equal(w.length, 1);
  assert.match(w[0], /Latest weekly snapshot is \d+ days old \(W\/E 2026-07-31\) — add this week's row/);
  assert.ok(!has(msgs(K.parse(freshen(base()))), /days old/));
});

test('quality: a week ending that is not a Friday is flagged', () => {
  const wb = freshen(base());
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => { aoa[c.dataRows()[1].i][c.col('Week Ending')] = '2026-07-15'; }); // a Wednesday
  assert.ok(has(msgs(K.parse(wb), 'Weekly_Snapshot'), /W\/E 2026-07-15 is not a Friday/));
});

test('quality: coverage / automation numbers that cannot be right are flagged', () => {
  const wb = freshen(base());
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
    const r = c.dataRows()[2].i;
    aoa[r][c.col('High Risk – Covered Reqs')] = 500; // more covered than requirements (72)
    aoa[r][c.col('Automated Test Data Setups')] = 9999;
  });
  const m = msgs(K.parse(wb), 'Weekly_Snapshot');
  assert.ok(has(m, /high risk covered requirements exceed total requirements/));
  assert.ok(has(m, /automated test-data setups exceed automatable/));
});

test('quality: defect status / date contradictions are flagged', () => {
  const wb = freshen(base());
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    const rows = c.dataRows();
    aoa[rows[0].i][c.col('Status')] = 'Closed'; aoa[rows[0].i][c.col('Resolved Date')] = '';           // closed, no resolved date
    aoa[rows[1].i][c.col('Raised Date')] = '2026-09-10'; aoa[rows[1].i][c.col('Resolved Date')] = '2026-09-01'; // resolved before raised
    aoa[rows[2].i][c.col('Status')] = 'Open'; aoa[rows[2].i][c.col('Resolved Date')] = '2026-09-02';           // open but resolved
  });
  const data = K.parse(wb), m = msgs(data, 'Defect_Log');
  assert.ok(has(m, new RegExp(data.defects[0].id + ' is Closed but has no Resolved Date')));
  assert.ok(has(m, new RegExp(data.defects[1].id + ': Resolved Date is before Raised Date')));
  assert.ok(has(m, new RegExp(data.defects[2].id + ' has a Resolved Date but status is Open')));
});

test('quality: TSR returned before received is flagged', () => {
  const wb = freshen(base());
  edit(wb, 'TSR_Log', 'TSR Ref', (aoa, c) => { const r = c.dataRows()[1].i; aoa[r][c.col('Received Date')] = '2026-06-10'; aoa[r][c.col('Returned Date')] = '2026-06-01'; });
  assert.ok(has(msgs(K.parse(wb), 'TSR_Log'), /Returned Date is before Received Date/));
});

test('quality: the "today" argument is accepted without changing results for clean data', () => {
  const data = K.parse(freshen(base()));
  assert.deepEqual(K.quality(data, '2030-01-01'), K.quality(data));
});

test('parse: classification of defects (priority, status, found-in) is normalised', () => {
  const wb = base();
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    const rows = c.dataRows();
    aoa[rows[0].i][c.col('Priority')] = 'critical'; aoa[rows[0].i][c.col('Status')] = 'rejected - duplicate';
    aoa[rows[1].i][c.col('Priority')] = 'medium'; aoa[rows[1].i][c.col('Status')] = 'in progress'; aoa[rows[1].i][c.col('Found In')] = 'Production';
    aoa[rows[2].i][c.col('Priority')] = 'P3'; aoa[rows[2].i][c.col('Status')] = 're-open';
  });
  const d = K.parse(wb).defects;
  assert.equal(d[0].priority, 'P1 High'); assert.equal(d[0].status, 'Rejected');
  assert.equal(d[1].priority, 'P2 Medium'); assert.equal(d[1].status, 'In Progress'); assert.equal(d[1].foundIn, 'Production');
  assert.equal(d[2].priority, 'P3 Low'); assert.equal(d[2].status, 'Re-Open');
});

test('parse: resourcing statuses are normalised so mixed case counts correctly', () => {
  const wb = base();
  // the sample roster reuses the placeholder name "TBC", so give the three rows unique names to assert by
  const names = ['Pat Planned', 'Lou Left', 'Ada Active'];
  edit(wb, 'Resourcing', 'Role', (aoa, c) => {
    const rows = c.dataRows();
    names.forEach((n, k) => { aoa[rows[k].i][c.col('Name')] = n; });
    aoa[rows[0].i][c.col('Status')] = 'planned';
    aoa[rows[1].i][c.col('Status')] = 'LEFT';
    aoa[rows[2].i][c.col('Status')] = 'active';
    c.append({ Role: 'Extra Role', Name: 'New Person', Organisation: 'ATS', Allocation: 1 });
  });
  const data = K.parse(wb);
  const byName = (n) => data.resourcing.find((x) => x.name === n);
  assert.equal(byName(names[0]).status, 'Planned');
  assert.equal(byName(names[1]).status, 'Left');
  assert.equal(byName(names[2]).status, 'Active');
  assert.equal(byName('New Person').status, 'Active', 'blank status still defaults to Active');
  const res = K.computeAll(data, K.monthPeriod(K.months(data).slice(-1)[0]), { today: '2026-12-31' }).byKey.resource;
  assert.ok(res.detail.planned.some((x) => x.name === names[0]), 'planned person is listed as planned');
  assert.ok(!res.detail.roster.some((x) => x.name === names[0] || x.name === names[1]), 'planned/left people are not on the active roster');
});

test('parse: TSR statuses are normalised (withdrawn excluded, open-with-returned-date flagged)', () => {
  const wb = base();
  let refs;
  edit(wb, 'TSR_Log', 'TSR Ref', (aoa, c) => {
    const rows = c.dataRows();
    refs = rows.slice(0, 3).map((x) => aoa[x.i][c.col('TSR Ref')]);
    aoa[rows[0].i][c.col('Status')] = 'withdrawn'; aoa[rows[0].i][c.col('Returned Date')] = '';
    aoa[rows[1].i][c.col('Status')] = 'open'; aoa[rows[1].i][c.col('Returned Date')] = '2026-09-02';
    aoa[rows[2].i][c.col('Status')] = 'On Hold';
  });
  const data = K.parse(wb);
  const byRef = (r) => data.tsrs.find((t) => t.ref === r);
  assert.equal(byRef(refs[0]).status, 'Withdrawn');
  assert.equal(byRef(refs[1]).status, 'Open');
  assert.equal(byRef(refs[2]).status, 'On Hold', 'unknown statuses are kept as typed');
  assert.ok(has(msgs(data, 'TSR_Log'), /has a Returned Date but status is Open/));
  const res = K.computeAll(data, K.monthPeriod(K.months(data).slice(-1)[0]), { today: '2026-12-31' }).byKey.tsr;
  assert.ok(!res.detail.items.some((x) => x.t.ref === refs[0]), 'withdrawn TSR is excluded from the SLA items');
});

test('parse: Pre-Production and Prod-like defects are Testing, not production leakage', () => {
  const wb = base();
  const cases = [['FI-1', 'Pre-Production', 'Testing'], ['FI-2', 'Prod-like', 'Testing'], ['FI-3', 'Production', 'Production'], ['FI-4', 'Prod', 'Production'], ['FI-5', 'Live', 'Production'], ['FI-6', 'SIT', 'Testing']];
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    cases.forEach(([id, found]) => c.append({ 'Defect ID': id, Summary: 'found-in classification', Priority: 'P2', 'Raised Date': '2026-09-01', Status: 'Open', 'Found In': found }));
  });
  const d = K.parse(wb).defects;
  cases.forEach(([id, found, expected]) => assert.equal(d.find((x) => x.id === id).foundIn, expected, id + ' found in ' + found));
});

test('rows whose Notes start with EXAMPLE are ignored', () => {
  const wb = base();
  const n = K.parse(base()).defects.length;
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => { c.append({ 'Defect ID': 'EX-1', Summary: 'example', Priority: 'P1', 'Raised Date': '2026-09-01', Status: 'Open', Notes: 'EXAMPLE row — delete me' }); });
  assert.equal(K.parse(wb).defects.length, n);
});

test('quality: duplicate Defect IDs and TSR Refs are reported once per ID (rows still counted, not de-duplicated)', () => {
  const wb = freshen(base());
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    c.append({ 'Defect ID': 'DUP-9', Summary: 'first copy', Priority: 'P2', 'Raised Date': '2026-09-01', Status: 'Open', 'Found In': 'SIT' });
    c.append({ 'Defect ID': 'DUP-9', Summary: 'second copy', Priority: 'P2', 'Raised Date': '2026-09-02', Status: 'Open', 'Found In': 'SIT' });
  });
  edit(wb, 'TSR_Log', 'TSR Ref', (aoa, c) => {
    c.append({ 'TSR Ref': 'DUP-TSR', Description: 'first', 'Received Date': '2026-09-01', Status: 'Open' });
    c.append({ 'TSR Ref': 'DUP-TSR', Description: 'second', 'Received Date': '2026-09-03', Status: 'Open' });
  });
  const data = K.parse(wb);
  assert.equal(data.defects.filter((d) => d.id === 'DUP-9').length, 2, 'both duplicate defect rows are still counted');
  assert.equal(data.tsrs.filter((t) => t.ref === 'DUP-TSR').length, 2, 'both duplicate TSR rows are still counted');
  const dm = msgs(data, 'Defect_Log').filter((m) => /DUP-9/.test(m));
  assert.equal(dm.length, 1, 'one warning per duplicated defect ID');
  assert.match(dm[0], /appears 2 times \(rows \d+, \d+\)/);
  const tm = msgs(data, 'TSR_Log').filter((m) => /DUP-TSR/.test(m));
  assert.equal(tm.length, 1, 'one warning per duplicated TSR Ref');
  assert.match(tm[0], /appears 2 times \(rows \d+, \d+\)/);
});

test('quality: duplicate topic-week rows are reported and only the later row is counted', () => {
  const wb = freshen(base());
  edit(wb, 'Topic_Progress', 'Week Ending', (aoa, c) => {
    c.append({ 'Week Ending': '2026-09-04', Topic: 'Dup Topic', Phase: 'Test Prep', 'TCs Planned': 10 });
    c.append({ 'Week Ending': '2026-09-04', Topic: 'Dup Topic', Phase: 'Test Prep', 'TCs Planned': 20 });
  });
  const data = K.parse(wb);
  assert.equal(data.topicProgress.filter((r) => r.topic === 'Dup Topic').length, 2, 'both rows are parsed (the warning, not the parser, flags them)');
  const m = msgs(data, 'Topic_Progress').filter((x) => /Dup Topic/.test(x));
  assert.equal(m.length, 1, 'one warning per duplicated topic-week');
  assert.match(m[0], /only the later row is counted/);
});

test('quality: unrecognised statuses are reported once per distinct value per sheet, and a blank defect status warns', () => {
  const wb = freshen(base());
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    c.append({ 'Defect ID': 'UNK-1', Summary: 'x', Priority: 'P2', 'Raised Date': '2026-09-01', Status: 'On Hold', 'Found In': 'SIT' });
    c.append({ 'Defect ID': 'UNK-2', Summary: 'x', Priority: 'P2', 'Raised Date': '2026-09-01', Status: 'On Hold', 'Found In': 'SIT' });
    c.append({ 'Defect ID': 'UNK-3', Summary: 'x', Priority: 'P2', 'Raised Date': '2026-09-01', Status: '', 'Found In': 'SIT' });
  });
  edit(wb, 'TSR_Log', 'TSR Ref', (aoa, c) => {
    c.append({ 'TSR Ref': 'UNK-T', Description: 'x', 'Received Date': '2026-09-01', Status: 'Pending Review' });
  });
  edit(wb, 'Resourcing', 'Role', (aoa, c) => {
    c.append({ Role: 'Extra Role', Name: 'Sam Seconded', Organisation: 'ATS', Allocation: 1, Status: 'Seconded' });
  });
  const data = K.parse(wb);
  const dm = msgs(data, 'Defect_Log').filter((m) => /not a recognised/.test(m));
  assert.equal(dm.length, 1, 'two rows with the same unknown status aggregate into one warning');
  assert.match(dm[0], /"On Hold" is not a recognised defect status \(2 rows\)/);
  assert.ok(has(msgs(data, 'Defect_Log'), /Status is blank on 1 defect — it counts as open/));
  assert.ok(has(msgs(data, 'TSR_Log'), /"Pending Review" is not a recognised TSR status \(1 row\)/));
  assert.ok(has(msgs(data, 'Resourcing'), /"Seconded" is not a recognised resourcing status \(1 row\)/));
});

test('quality: a missing TSR_Log sheet warns at parse time and the TSR scorecard is Grey, not Green', () => {
  const missing = K.parse(dropSheet(freshen(base()), 'TSR_Log'));
  assert.equal(missing.sheets.tsr, false);
  assert.ok(has(msgs(missing, 'TSR_Log'), /no TSR_Log sheet/));
  const res = K.computeAll(missing, K.monthPeriod(K.months(missing).slice(-1)[0]), { today: '2026-12-31' }).byKey.tsr;
  assert.equal(res.rag, 'Grey');
  assert.equal(res.position, 'No TSR sheet');
  assert.equal(res.empty, true);
  // sheet present but empty: still Green "No TSRs in period"
  const wb = freshen(base());
  edit(wb, 'TSR_Log', 'TSR Ref', (aoa, c) => { c.dataRows().forEach((x) => aoa[x.i].fill('')); });
  const emptyData = K.parse(wb);
  assert.equal(emptyData.sheets.tsr, true);
  assert.deepEqual(emptyData.tsrs, []);
  const res2 = K.computeAll(emptyData, K.monthPeriod(K.months(emptyData).slice(-1)[0]), { today: '2026-12-31' }).byKey.tsr;
  assert.equal(res2.rag, 'Green');
  assert.equal(res2.position, 'No TSRs in period');
});

test('quality: unparseable Milestone Forecast / Completed dates are reported at parse time; blank stays silent', () => {
  const wb = freshen(base());
  let name0, name1;
  edit(wb, 'Milestones', 'Milestone', (aoa, c) => {
    const rows = c.dataRows();
    name0 = aoa[rows[0].i][c.col('Milestone')];
    name1 = aoa[rows[1].i][c.col('Milestone')];
    aoa[rows[0].i][c.col('Forecast Date')] = 'next March';
    aoa[rows[1].i][c.col('Completed Date')] = '32/13/2026';
  });
  const data = K.parse(wb);
  const m = msgs(data, 'Milestones').filter((x) => /is not a valid date/.test(x));
  assert.equal(m.length, 2, 'one warning per unparseable milestone date');
  assert.ok(m.some((x) => /Forecast Date "next March" is not a valid date/.test(x) && x.includes(name0)), 'forecast warning names the milestone');
  assert.ok(m.some((x) => /Completed Date "32\/13\/2026" is not a valid date/.test(x) && x.includes(name1)), 'completed warning names the milestone');
  // the clean sample has blank forecast dates and stays silent about them
  assert.ok(!msgs(K.parse(freshen(base())), 'Milestones').some((x) => /Forecast Date/.test(x)));
});

test('quality: Bank_Holidays dates in column B are read (and never double-counted)', () => {
  const clean = K.parse(base());
  const wb = base();
  const aoa = XLSX.utils.sheet_to_json(wb.Sheets['Bank_Holidays'], { header: 1, raw: true, defval: null });
  aoa.forEach((r) => { const t = r[0]; r[0] = r[1]; r[1] = t; }); // dates move to column B, names to column A
  const firstDateRow = aoa.find((r) => r[1] instanceof Date);
  firstDateRow[0] = firstDateRow[1]; // the same date in both columns must still count once
  wb.Sheets['Bank_Holidays'] = XLSX.utils.aoa_to_sheet(aoa, { cellDates: true });
  const data = K.parse(wb);
  assert.deepEqual(data.holidays, clean.holidays);
  assert.ok(!has(msgs(data, 'Bank_Holidays'), /No bank holidays were read/));
});

test('quality: automated test cases above the total are flagged, like test-data setups already are', () => {
  const wb = freshen(base());
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
    const r = c.dataRows()[2].i;
    aoa[r][c.col('Automated Test Cases')] = 99999; // far beyond any plausible Automatable Test Cases total
  });
  const m = msgs(K.parse(wb), 'Weekly_Snapshot');
  assert.ok(has(m, /automated test cases exceed total test cases/), m.join(' | '));
});

test('quality: downtime beyond the planned test time is flagged (availability would go negative)', () => {
  const wb = freshen(base());
  edit(wb, 'Weekly_Snapshot', 'Week Ending', (aoa, c) => {
    const r = c.dataRows()[2];
    aoa[r.i][c.col('Planned Test Days')] = 1;
    aoa[r.i][c.col('Downtime Hours')] = 20; // 20h against 1 day x 8h of planned test time
  });
  const m = msgs(K.parse(wb), 'Weekly_Snapshot').filter((x) => /availability is shown as 0%/.test(x));
  assert.equal(m.length, 1, m.join(' | '));
  assert.match(m[0], /^W\/E /);
});

test('quality: a TSR with status Returned but no Returned Date is flagged — and still counts as open', () => {
  const wb = freshen(base());
  edit(wb, 'TSR_Log', 'TSR Ref', (aoa, c) => {
    c.append({ 'TSR Ref': 'RET-1', Description: 'returned on paper only', 'Received Date': '2026-09-01', Status: 'Returned', 'Returned Date': '' });
  });
  const data = K.parse(wb);
  assert.ok(has(msgs(data, 'TSR_Log'), /RET-1 has status Returned but no Returned Date/), msgs(data, 'TSR_Log').join(' | '));
  const tsr = K.computeAll(data, K.monthPeriod(K.months(data).slice(-1)[0]), { today: '2026-12-31' }).byKey.tsr;
  assert.ok(tsr.detail.items.some((x) => x.t.ref === 'RET-1' && x.open), 'warning-only: the TSR still counts as open');
});

test('quality: production defects with unrecognised priorities are reported as unbanded, naming the values', () => {
  const wb = base();
  edit(wb, 'Defect_Log', 'Defect ID', (aoa, c) => {
    c.append({ 'Defect ID': 'UNB-1', Summary: 'x', Priority: '', Severity: '1', 'Raised Date': '2026-09-01', Status: 'Open', 'Found In': 'Production' });
    c.append({ 'Defect ID': 'UNB-2', Summary: 'x', Priority: 'Sev1', Severity: '1', 'Raised Date': '2026-09-01', Status: 'Open', 'Found In': 'Production' });
    c.append({ 'Defect ID': 'OK-1', Summary: 'x', Priority: 'P1', Severity: '1', 'Raised Date': '2026-09-01', Status: 'Open', 'Found In': 'Production' });
    c.append({ 'Defect ID': 'TST-1', Summary: 'x', Priority: 'Sev1', Severity: '1', 'Raised Date': '2026-09-01', Status: 'Open', 'Found In': 'SIT' });
  });
  const w = msgs(K.parse(wb), 'Defect_Log').filter((m) => /unbanded/.test(m));
  assert.equal(w.length, 2, 'only the two production defects with unreadable priorities warn');
  assert.ok(w.some((m) => /UNB-1/.test(m) && /blank/.test(m)), 'the blank priority is named');
  assert.ok(w.some((m) => /UNB-2/.test(m) && /"Sev1"/.test(m)), 'the free-text priority is named');
  assert.ok(w.every((m) => /for the quarter it was raised in \(which cannot show Green while it is unbanded\)/.test(m)), 'the Green claim is scoped to the quarter the defect was raised in');
});
