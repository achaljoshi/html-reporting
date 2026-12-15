'use strict';
// Dashboards: definitions, JQL builder, sharing rules, one board of test data per dashboard, readiness against targets.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ATS, XLSX } = require('../helpers/app');

const S = ATS.settings, T = ATS.tests, D = ATS.dash;
const blankBoard = () => ({ cases: [], pulledAt: null, source: null, jql: '', history: [] });
const reset = () => { S.reset(); D.reset(); T.boards = { all: blankBoard() }; T.use('all'); ATS.store.portfolios = {}; ATS.store.order = []; };
const issue = (key, f) => ({ key, fields: Object.assign({ summary: 's ' + key, status: { name: 'Passed' }, priority: { name: 'High' }, labels: [], components: [{ name: 'Claims' }], issuetype: { name: 'Test' }, project: { key: key.split('-')[0] } }, f) });
const def = (over) => D.clean(Object.assign({ id: 'pay', name: 'Payments', source: { mode: 'builder', projects: '', issueTypes: 'Test', labels: 'payments', labelMode: 'any' } }, over));

test('dashboards: starts with one "All tests" dashboard that uses the Settings JQL', () => {
  reset();
  assert.deepEqual(D.list().map((d) => d.id), ['all']);
  S.set('jira.jql', 'project = ABC AND issuetype = Test');
  assert.equal(D.jqlFor(D.get('all')), 'project = ABC AND issuetype = Test');
  S.reset();
  assert.match(D.problem(D.get('all')), /JQL/, 'the placeholder JQL is not usable');
});

test('JQL builder: projects, types, labels (any / all), components, extra JQL, quoting and ORDER BY', () => {
  const j = (s) => D.buildJql(def({ source: Object.assign({ mode: 'builder', projects: '', issueTypes: 'Test', labels: '', labelMode: 'any' }, s) }));
  assert.equal(j({ labels: 'payments' }), 'issuetype = "Test" AND labels = "payments"');
  assert.equal(j({ projects: 'CB, VAT', labels: 'a, b' }), 'project in ("CB", "VAT") AND issuetype = "Test" AND labels in ("a", "b")');
  assert.equal(j({ labels: 'a, b', labelMode: 'all' }), 'issuetype = "Test" AND labels = "a" AND labels = "b"');
  assert.equal(j({ components: 'Claims', extra: 'priority = High ORDER BY key' }), 'issuetype = "Test" AND component = "Claims" AND priority = High ORDER BY key');
  assert.equal(j({ extra: 'a = 1 OR b = 2' }), 'issuetype = "Test" AND (a = 1 OR b = 2)');
  assert.equal(j({ labels: 'he said "hi"\\' }), 'issuetype = "Test" AND labels = "he said \\"hi\\"\\\\"');
  assert.equal(D.problem(def({})), '', 'a builder dashboard is always pullable');
  assert.match(D.problem(def({ source: { mode: 'jql', jql: '' } })), /JQL/, 'own-JQL mode with nothing written and no default asks for JQL');
  assert.equal(D.jqlFor(def({ source: { mode: 'jql', jql: 'project = Z' } })), 'project = Z');
});

test('clean: files and shared pages are untrusted, so every field is rebuilt and checked', () => {
  const d = D.clean({ id: '../Evil Id!!', name: '<img src=x onerror=1>', color: 'red;background:url(x)', origin: 'whatever', targets: { pass: 500, exec: 'abc' }, group: { topicBy: 'sql', topicField: 'x' }, source: { mode: 'weird', labelMode: 'weird' }, extra: 'ignored' });
  assert.match(d.id, /^[a-z0-9-]+$/);
  assert.equal(d.color, D.COLORS[0]); assert.equal(d.origin, 'local');
  assert.deepEqual(d.targets, { pass: 85, exec: 80 });
  assert.equal(d.group.topicBy, ''); assert.equal(d.source.mode, 'builder'); assert.equal(d.source.labelMode, 'any');
  assert.equal(d.name, '<img src=x onerror=1>', 'text is kept as text; the UI escapes it');
});

test('save, duplicate, delete: ids stay unique, the last dashboard cannot be deleted, deleting drops its data', () => {
  reset();
  const a = D.save(def({ id: D.uniqueId('Payments'), name: 'Payments' })), b = D.save(def({ id: D.uniqueId('Payments'), name: 'Payments' }));
  assert.notEqual(a.id, b.id);
  T.use(a.id); T.setCases(T.normalise([issue('CB-1', { labels: ['payments'] })], S.get('tests'), ''), { pulledAt: '2026-11-20T09:00:00.000Z' });
  assert.equal(T.board(a.id).cases.length, 1);
  const c = D.duplicate(a.id);
  assert.match(c.name, /copy/); assert.equal(D.list().length, 4);
  D.remove(a.id);
  assert.equal(T.board(a.id), null, 'its test data is gone too');
  D.remove(b.id); D.remove(c.id);
  assert.equal(D.remove('all'), false, 'the last dashboard stays');
  reset();
});

test('sharing: a shared file adds dashboards but never overwrites one you edited; a manual import replaces', () => {
  reset();
  const file = { app: 'ats-dashboards', version: 1, dashboards: [{ id: 'reg', name: 'Regression', source: { mode: 'builder', labels: 'regression' } }, { id: 'all', name: 'Shared all' }] };
  assert.throws(() => D.importObject({ app: 'nope' }), /not an ATS dashboards file/);
  assert.deepEqual(D.importObject(file, 'shared'), { added: 1, updated: 0 });
  assert.equal(D.get('all').name, 'All tests', 'my own dashboard is untouched');
  assert.equal(D.get('reg').origin, 'shared');
  file.dashboards[0].name = 'Regression v2';
  assert.deepEqual(D.importObject(file, 'shared'), { added: 0, updated: 1 }, 'a shared dashboard follows the shared file');
  D.save(D.get('reg'));
  assert.equal(D.get('reg').origin, 'local', 'editing makes it my own copy');
  file.dashboards[0].name = 'Regression v3';
  D.importObject(file, 'shared');
  assert.equal(D.get('reg').name, 'Regression v2', 'my edit is kept');
  D.importObject(file);
  assert.equal(D.get('reg').name, 'Regression v3', 'a manual import replaces on purpose');
  const out = D.exportObject();
  assert.equal(out.app, 'ats-dashboards'); assert.ok(out.dashboards.every((x) => !('origin' in x)));
  reset();
});

test('topics by label prefer the labels of the dashboard itself', () => {
  reset();
  const d = D.save(def({ id: 'pay', group: { topicBy: 'label' }, source: { mode: 'builder', labels: 'payments, refunds', issueTypes: 'Test', labelMode: 'any' } }));
  const cfg = D.cfgFor(d);
  const cs = T.normalise([issue('CB-1', { labels: ['regression', 'refunds'] }), issue('CB-2', { labels: ['regression'] })], cfg, '');
  assert.deepEqual(cs.map((c) => c.topic), ['refunds', 'regression']);
  assert.equal(D.cfgFor(D.get('all')).topicBy, 'component', 'a dashboard without its own grouping follows Settings');
  reset();
});

test('health and readiness: targets decide on track / at risk / off track; nothing run is "not started"', () => {
  const mk = (b, n) => Array.from({ length: n }, () => ({ bucket: b, automation: 'manual', topic: 'T' }));
  const tg = { pass: 85, exec: 80 };
  const h = (parts) => T.health(T.count([].concat(...parts.map(([b, n]) => mk(b, n)))), tg);
  assert.equal(h([['passed', 90], ['failed', 5], ['ready', 5]]).level, 'ok');                 // 95% executed, 94.7% pass
  assert.equal(h([['passed', 60], ['failed', 20], ['ready', 20]]).level, 'near');             // 80% executed, 75% pass: 10 points short
  assert.equal(h([['passed', 40], ['failed', 40], ['ready', 20]]).level, 'far');              // pass 50%
  assert.equal(h([['ready', 10]]).level, 'none');
  assert.equal(h([]).level, 'none');
  const r = T.readiness([...mk('passed', 3), ...mk('failed', 5), ...mk('ready', 2)].map((c, i) => Object.assign(c, { topic: i < 4 ? 'A' : 'B' })), tg);
  assert.equal(r.level, 'far'); assert.equal(r.label, 'Off track');
  assert.equal(r.score, 3 / 10);
  assert.deepEqual(r.attention.map((t) => t.name).sort(), ['A', 'B']);
  assert.ok(r.reasons.some((x) => /Executed 80% of planned tests \(target 80%\)/.test(x)));
});

test('snapshot workbook carries every dashboard: data, history and the definitions (shared with whoever loads it)', () => {
  reset();
  const reg = D.save(def({ id: 'reg', name: 'Regression', color: '#6366f1', source: { mode: 'builder', labels: 'regression', issueTypes: 'Test', labelMode: 'any' }, targets: { pass: 90, exec: 70 } }));
  const cases = (keys, st) => T.normalise(keys.map((k) => issue(k, { status: { name: st }, labels: ['regression'] })), S.get('tests'), '');
  T.use('all'); T.setCases(cases(['CB-1', 'CB-2', 'CB-3'], 'Passed'), { source: 'jira', pulledAt: '2026-11-13T09:00:00.000Z', jql: 'project = X' });
  T.use('reg'); T.setCases(cases(['CB-1', 'CB-2'], 'Failed'), { source: 'jira', pulledAt: '2026-11-13T09:00:00.000Z', jql: D.buildJql(reg) });
  T.setCases(cases(['CB-1', 'CB-2'], 'Passed'), { source: 'jira', pulledAt: '2026-11-20T09:00:00.000Z', jql: D.buildJql(reg) });
  const wb = XLSX.read(XLSX.write(T.toWorkbook(), { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer', cellDates: true });
  const p = T.parse(wb);
  assert.deepEqual(p.boards.map((b) => [b.id, b.cases.length]).sort(), [['all', 3], ['reg', 2]]);
  assert.equal(p.total, 5);
  assert.deepEqual(p.boards.find((b) => b.id === 'reg').history.map((h) => h.date), ['2026-11-13', '2026-11-20']);
  // a client with an empty browser loads the file: the dashboards appear, with their targets, as shared ones
  reset();
  assert.equal(D.get('reg'), null);
  T.adoptSnapshot(p);
  assert.equal(T.board('reg').cases.length, 2); assert.equal(T.board('all').cases.length, 3);
  assert.deepEqual([D.get('reg').name, D.get('reg').origin, D.get('reg').targets.pass, D.get('reg').color], ['Regression', 'shared', 90, '#6366f1']);
  assert.equal(T.board('reg').jql, D.buildJql(D.get('reg')));
  reset();
});

test('an older snapshot (no Dashboard column) loads into "All tests"', () => {
  reset();
  const X = XLSX, wb = X.utils.book_new();
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Key', 'Summary', 'Status', 'Bucket', 'Priority', 'Portfolio', 'Topic', 'Automation'], ['CB-1', 's', 'Passed', 'passed', 'High', 'CB', 'Claims', 'manual']]), 'Test_Cases');
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Date', 'Portfolio', 'Topic', 'TCs Planned', 'TCs Designed', 'Passed', 'Failed', 'Blocked', 'Automated'], ['2026-11-20', 'CB', 'Claims', 1, 1, 1, 0, 0, 0]]), 'Test_History');
  X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet([['Field', 'Value'], ['Pulled at', '2026-11-20T09:00:00.000Z'], ['JQL', 'project = CB']]), 'Test_Info');
  const p = T.parse(X.read(X.write(wb, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer', cellDates: true }));
  T.adoptSnapshot(p);
  assert.equal(T.board('all').cases.length, 1); assert.equal(T.board('all').jql, 'project = CB');
  reset();
});

test('the Weekly Report feed comes from the dashboard you choose (the first by default)', () => {
  reset();
  D.save(def({ id: 'reg', name: 'Regression' }));
  T.use('all'); T.setCases(T.normalise([issue('CB-1', {}), issue('CB-2', {})], S.get('tests'), ''), { pulledAt: '2026-11-20T09:00:00.000Z' });
  T.use('reg'); T.setCases(T.normalise([issue('CB-9', {})], S.get('tests'), ''), { pulledAt: '2026-11-20T09:00:00.000Z' });
  assert.equal(T.feedBoard().cases.length, 2, 'first dashboard by default');
  S.set('tests.feedDashboard', 'reg');
  assert.equal(T.feedBoard().cases.length, 1);
  assert.equal(T.feedRows().reduce((n, r) => n + r.planned, 0), 1);
  S.set('tests.feedDashboard', 'gone');
  assert.equal(T.feedBoard().cases.length, 2, 'an unknown choice falls back to the first');
  reset();
});

test('health map colouring: by both targets, by pass rate only, by execution only', () => {
  const mk = (b, n) => Array.from({ length: n }, () => ({ bucket: b, automation: 'manual' }));
  const tg = { pass: 85, exec: 80 }, n = T.count([...mk('passed', 6), ...mk('ready', 14)]);      // 100% pass, 30% run
  assert.equal(T.tileLevel(n, tg, 'target'), 'early', 'passing but barely run is not shown as failing');
  assert.equal(T.tileLevel(n, tg, 'pass'), 'ok');
  assert.equal(T.tileLevel(n, tg, 'run'), 'far');
  const bad = T.count([...mk('passed', 2), ...mk('failed', 8)]);
  assert.deepEqual(['target', 'pass', 'run'].map((m) => T.tileLevel(bad, tg, m)), ['far', 'far', 'ok']);
  assert.equal(T.tileLevel(T.count(mk('ready', 5)), tg, 'pass'), 'none');
  assert.equal(T.tileLevel(T.count([]), tg, 'target'), 'none');
});

test('samples/dashboards.sample.json is a valid dashboards file', () => {
  reset();
  const file = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '../../samples/dashboards.sample.json'), 'utf8'));
  const r = D.importObject(file);
  assert.deepEqual(r, { added: 2, updated: 1 });
  assert.equal(D.get('regression').source.labels, 'regression'); assert.equal(D.get('smoke-uat').targets.pass, 95);
  reset();
});
