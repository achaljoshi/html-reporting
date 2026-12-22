'use strict';
// Settings, Jira/Confluence connectors (against a local pretend Jira), test-case normalising, counting, snapshot files and the KPI feed.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ATS, XLSX, kpiSamples, readWb } = require('../helpers/app');
const { createServer } = require('../../samples/jira-demo/mock_jira.js');

const S = ATS.settings, T = ATS.tests, A = ATS.atl, K = ATS.kpi;
const DEF = () => JSON.parse(JSON.stringify(S.DEFAULTS.tests));
const reset = () => { S.reset(); ATS.dash.reset(); T.boards = { all: { cases: [], pulledAt: null, source: null, jql: '', history: [] } }; T.use('all'); ATS.store.portfolios = {}; ATS.store.order = []; };
const issue = (key, f) => ({ key, fields: Object.assign({ summary: 's ' + key, status: { name: 'Passed' }, priority: { name: 'High' }, labels: [], components: [{ name: 'Claims' }], issuetype: { name: 'Test' }, project: { key: key.split('-')[0] } }, f) });

test('settings: defaults, set/get, tokens are never in the exported file, a wrong file is refused', () => {
  reset();
  assert.equal(S.get('jira.baseUrl'), '');
  S.set('jira.baseUrl', 'https://jira.example.com/'); S.setSecret('jira', 'sekret-123');
  assert.equal(S.get('jira.baseUrl'), 'https://jira.example.com/');
  assert.equal(S.cleanUrl(S.get('jira.baseUrl')), 'https://jira.example.com');
  assert.equal(S.secret('jira'), 'sekret-123');
  const file = JSON.stringify(S.exportObject());
  assert.ok(!file.includes('sekret-123'), 'token must not be exported');
  assert.ok(file.includes('jira.example.com'));
  reset();
  assert.throws(() => S.importObject({ app: 'something-else' }), /not an ATS settings file/);
  S.importObject(JSON.parse(file));
  assert.equal(S.get('jira.baseUrl'), 'https://jira.example.com', 'imported URLs are cleaned (trailing slash dropped)');
  assert.equal(S.secret('jira'), '', 'tokens are typed again on each machine');
  assert.deepEqual(S.list(' a, b;c\n d '), ['a', 'b', 'c', 'd']);
});

test('settings import: unknown and dangerous keys are dropped, wrong types fall back to defaults', () => {
  reset();
  const evil = JSON.parse('{"app":"ats-dashboard-settings","settings":{"jira":{"baseUrl":"https://jira.example.com/","authType":"oauth","remember":"yes","evil":1},"tests":{"statusBy":"banana","statusMap":{" Passed ":"passed","__proto__":{"x":1},"constructor":"passed"}},"__proto__":{"polluted":true},"extraTop":1}}');
  S.importObject(evil);
  assert.equal(S.get('jira.baseUrl'), 'https://jira.example.com');
  assert.equal(S.get('jira.authType'), 'bearer', 'an auth type the UI does not offer falls back to the default');
  assert.equal(S.get('jira.remember'), false, 'a non-boolean remember falls back to false');
  assert.equal(S.get('jira.evil'), undefined, 'unknown keys are dropped');
  assert.equal(S.get('tests.statusBy'), 'status');
  assert.deepEqual(S.get('tests.statusMap'), { passed: 'passed' }, 'status map keys are trimmed/lowercased and dangerous keys dropped');
  assert.equal({}.polluted, undefined, 'no prototype pollution');
  assert.equal(S.all().extraTop, undefined);
  reset();
});

test('settings import: changing the host a stored token is sent to needs confirmation and drops the token', () => {
  reset();
  S.set('jira.baseUrl', 'https://jira.example.com'); S.setSecret('jira', 'tok-1');
  const file = { app: 'ats-dashboard-settings', settings: { jira: { baseUrl: 'https://evil.example.net' } } };
  assert.throws(() => S.importObject(file), (e) => Array.isArray(e.hostChanges) && e.hostChanges[0].svc === 'jira' && e.hostChanges[0].from === 'https://jira.example.com' && e.hostChanges[0].to === 'https://evil.example.net' && /evil\.example\.net/.test(e.message));
  assert.equal(S.get('jira.baseUrl'), 'https://jira.example.com', 'nothing is applied before confirmation');
  assert.equal(S.secret('jira'), 'tok-1');
  const r = S.importObject(file, { allowHostChange: true });
  assert.deepEqual(r.droppedSecrets, ['jira']);
  assert.equal(S.get('jira.baseUrl'), 'https://evil.example.net');
  assert.equal(S.secret('jira'), '', 'the token issued for the old host is removed');
  // same host, new path: the token would be sent somewhere new, so this needs confirmation too and drops the token
  S.setSecret('jira', 'tok-2');
  const pathFile = { app: 'ats-dashboard-settings', settings: { jira: { baseUrl: 'https://evil.example.net/jira' } } };
  assert.throws(() => S.importObject(pathFile), (e) => Array.isArray(e.hostChanges) && e.hostChanges[0].from === 'https://evil.example.net' && e.hostChanges[0].to === 'https://evil.example.net/jira');
  assert.equal(S.get('jira.baseUrl'), 'https://evil.example.net', 'a path change is not applied before confirmation either');
  assert.equal(S.secret('jira'), 'tok-2');
  const r2 = S.importObject(pathFile, { allowHostChange: true });
  assert.deepEqual(r2.droppedSecrets, ['jira']);
  assert.equal(S.get('jira.baseUrl'), 'https://evil.example.net/jira');
  assert.equal(S.secret('jira'), '', 'the token is dropped on a confirmed path change');
  // a scheme downgrade is a destination change too
  S.setSecret('jira', 'tok-3');
  assert.throws(() => S.importObject({ app: 'ats-dashboard-settings', settings: { jira: { baseUrl: 'http://evil.example.net/jira' } } }), (e) => Array.isArray(e.hostChanges) && e.hostChanges[0].from === 'https://evil.example.net/jira' && e.hostChanges[0].to === 'http://evil.example.net/jira');
  assert.equal(S.secret('jira'), 'tok-3');
  reset();
  // a file is third-party: importing a first URL for a service whose token was pasted before any URL still prompts
  S.setSecret('jira', 'tok-4');
  assert.throws(() => S.importObject({ app: 'ats-dashboard-settings', settings: { jira: { baseUrl: 'https://new.example.com' } } }), (e) => Array.isArray(e.hostChanges) && e.hostChanges[0].from === '' && e.hostChanges[0].to === 'https://new.example.com');
  assert.equal(S.secret('jira'), 'tok-4');
  reset();
});

test('settings typed edits: changing the destination a stored token is sent to needs confirmation and drops the token', () => {
  reset();
  S.set('jira.baseUrl', 'https://jira.example.com'); S.setSecret('jira', 'tok-1');
  // a host change typed into the field: refused until confirmed, value and token untouched
  assert.throws(() => S.set('jira.baseUrl', 'https://evil.example.net'), (e) => Array.isArray(e.hostChanges) && e.hostChanges[0].svc === 'jira' && e.hostChanges[0].from === 'https://jira.example.com' && e.hostChanges[0].to === 'https://evil.example.net');
  assert.equal(S.get('jira.baseUrl'), 'https://jira.example.com', 'nothing is applied before confirmation');
  assert.equal(S.secret('jira'), 'tok-1');
  const r = S.set('jira.baseUrl', 'https://evil.example.net', { allowHostChange: true });
  assert.deepEqual(r.droppedSecrets, ['jira']);
  assert.equal(S.get('jira.baseUrl'), 'https://evil.example.net');
  assert.equal(S.secret('jira'), '', 'the token issued for the old destination is removed');
  // a same-host path change is a destination change
  S.setSecret('jira', 'tok-2');
  assert.throws(() => S.set('jira.baseUrl', 'https://evil.example.net/jira'), (e) => Array.isArray(e.hostChanges) && e.hostChanges[0].to === 'https://evil.example.net/jira');
  assert.equal(S.get('jira.baseUrl'), 'https://evil.example.net');
  assert.equal(S.secret('jira'), 'tok-2');
  // adding a connector URL redirects the token just as surely
  assert.throws(() => S.set('jira.connectorUrl', 'http://127.0.0.1:8787/jira'), (e) => Array.isArray(e.hostChanges) && e.hostChanges[0].from === 'https://evil.example.net' && e.hostChanges[0].to === 'http://127.0.0.1:8787/jira');
  assert.equal(S.get('jira.connectorUrl'), '');
  S.set('jira.connectorUrl', 'http://127.0.0.1:8787/jira', { allowHostChange: true });
  assert.equal(S.secret('jira'), '', 'the token is dropped when a connector URL takes over');
  // clearing the connector URL falls back to the base URL: a different destination again
  S.setSecret('jira', 'tok-3');
  assert.throws(() => S.set('jira.connectorUrl', ''), (e) => Array.isArray(e.hostChanges) && e.hostChanges[0].from === 'http://127.0.0.1:8787/jira' && e.hostChanges[0].to === 'https://evil.example.net');
  assert.equal(S.get('jira.connectorUrl'), 'http://127.0.0.1:8787/jira', 'the connector URL is untouched before confirmation');
  assert.equal(S.secret('jira'), 'tok-3');
  // confluence is guarded the same way
  S.set('confluence.baseUrl', 'https://conf.example.com'); S.setSecret('confluence', 'ctok');
  assert.throws(() => S.set('confluence.baseUrl', 'https://conf.example.com/wiki'), (e) => Array.isArray(e.hostChanges) && e.hostChanges[0].svc === 'confluence' && e.hostChanges[0].to === 'https://conf.example.com/wiki');
  assert.equal(S.secret('confluence'), 'ctok');
  reset();
});

test('settings typed edits: equivalent or harmless edits never prompt', () => {
  reset();
  S.set('jira.baseUrl', 'https://jira.example.com/jira'); S.setSecret('jira', 'tok');
  S.set('jira.baseUrl', 'https://jira.example.com/jira/'); // trailing slash
  S.set('jira.baseUrl', 'https://JIRA.EXAMPLE.COM/jira'); // host case
  S.set('jira.baseUrl', 'https://jira.example.com:443/jira'); // default port
  assert.equal(S.secret('jira'), 'tok', 'equivalent destinations keep the token');
  assert.equal(S.get('jira.baseUrl'), 'https://jira.example.com:443/jira', 'equivalent edits still save');
  reset();
  // no token stored: any destination can be typed freely
  S.set('jira.baseUrl', 'https://a.example.com'); S.set('jira.baseUrl', 'https://b.example.com');
  assert.equal(S.get('jira.baseUrl'), 'https://b.example.com');
  // a token pasted before any URL (a legitimate setup order): filling the URL in does not prompt
  S.set('jira.baseUrl', '');
  S.setSecret('jira', 'tok');
  S.set('jira.baseUrl', 'https://c.example.com');
  assert.equal(S.secret('jira'), 'tok');
  // clearing the URL sends the token nowhere: no prompt, token kept
  S.set('jira.baseUrl', '');
  assert.equal(S.secret('jira'), 'tok');
  reset();
  // editing the base URL while a connector URL carries the token does not move it…
  S.set('jira.connectorUrl', 'http://127.0.0.1:8787/jira'); S.set('jira.baseUrl', 'https://jira.example.com'); S.setSecret('jira', 'tok');
  S.set('jira.baseUrl', 'https://other.example.com');
  assert.equal(S.secret('jira'), 'tok');
  // …but clearing that connector then falls back to the edited base and does prompt
  assert.throws(() => S.set('jira.connectorUrl', ''), (e) => Array.isArray(e.hostChanges) && e.hostChanges[0].from === 'http://127.0.0.1:8787/jira' && e.hostChanges[0].to === 'https://other.example.com');
  reset();
});

test('connector: a token is never sent over plain http to a non-loopback host', async () => {
  reset();
  S.set('jira.baseUrl', 'http://jira.example.com'); S.setSecret('jira', 'tok');
  await assert.rejects(A.jiraTest(), (e) => e.kind === 'config' && /https/.test(e.message));
  assert.equal(A.host('jira'), 'jira.example.com');
  S.set('jira.baseUrl', 'ftp://jira.example.com', { allowHostChange: true }); // this test diagnoses connector errors, not the destination guard
  await assert.rejects(A.jiraTest(), (e) => e.kind === 'config');
  reset();
});

test('status buckets: your mapping wins, then sensible guesses, otherwise Not run flagged unmapped', () => {
  const cfg = DEF();
  const b = (n, c) => T.bucketFor(n, c || cfg);
  assert.equal(b('Passed').bucket, 'passed'); assert.equal(b('FAILED').bucket, 'failed'); assert.equal(b('Blocked').bucket, 'blocked');
  assert.equal(b('Ready for Test').bucket, 'ready'); assert.equal(b('Draft').bucket, 'draft'); assert.equal(b('Retired').bucket, 'skipped');
  assert.deepEqual(b('Awaiting Data'), { bucket: 'ready', mapped: false });
  assert.deepEqual(b('awaiting data', Object.assign(DEF(), { statusMap: { 'awaiting data': 'blocked' } })), { bucket: 'blocked', mapped: true });
  assert.equal(b('Passed', Object.assign(DEF(), { statusMap: { passed: 'draft' } })).bucket, 'draft', 'user mapping overrides the guess');
});

test('normalise: portfolio, topic, automation, status field and link come from your settings', () => {
  const cfg = Object.assign(DEF(), { portfolioBy: 'project', portfolioMap: 'CB = Child Benefit\nVAT=VAT', topicBy: 'component', autoBy: 'label' });
  const cs = T.normalise([
    issue('CB-1', { labels: ['Automated', 'x'] }), issue('CB-2', { labels: ['automation-candidate'] }), issue('ZZ-9', { components: [] }),
    issue('VAT-3', { status: { name: 'Failed' }, components: [{ name: 'Returns' }, { name: 'Refunds' }] }),
  ], cfg, 'https://jira.example.com/');
  assert.deepEqual(cs.map((c) => [c.portfolio, c.topic, c.automation, c.bucket]), [['Child Benefit', 'Claims', 'automated', 'passed'], ['Child Benefit', 'Claims', 'candidate', 'passed'], ['ZZ', 'Unassigned', 'manual', 'passed'], ['VAT', 'Returns', 'manual', 'failed']]);
  assert.equal(cs[0].url, 'https://jira.example.com/browse/CB-1');
  // status from a custom field, portfolio from a custom field, automation from a custom field
  const cfg2 = Object.assign(DEF(), { statusBy: 'field', statusField: 'customfield_1', portfolioBy: 'field', portfolioField: 'customfield_2', autoBy: 'field', autoField: 'customfield_3', topicBy: 'none' });
  const c2 = T.normalise([issue('A-1', { customfield_1: { value: 'Failed' }, customfield_2: 'PAYE', customfield_3: { value: 'Automated' } })], cfg2, '')[0];
  assert.deepEqual([c2.status, c2.bucket, c2.portfolio, c2.automation, c2.topic, c2.url], ['Failed', 'failed', 'PAYE', 'automated', 'General', '']);
  assert.ok(T.requestFields(cfg2).includes('customfield_1') && T.requestFields(cfg2).includes('customfield_3'));
  assert.ok(!T.requestFields(DEF()).some((f) => /customfield/.test(f)));
});

test('counts: planned excludes retired, designed excludes drafts, executed is passed + failed', () => {
  const mk = (bucket, automation) => ({ bucket, automation: automation || 'manual' });
  const n = T.count([mk('passed', 'automated'), mk('passed'), mk('failed', 'automated'), mk('blocked'), mk('ready', 'candidate'), mk('draft'), mk('skipped')]);
  assert.deepEqual([n.total, n.planned, n.designed, n.executed, n.passed, n.failed, n.blocked], [7, 6, 5, 3, 2, 1, 1]);
  assert.equal(n.execPct, 3 / 6); assert.equal(n.passRate, 2 / 3);
  assert.equal(n.automated, 2); assert.equal(n.candidates, 1); assert.equal(n.autoPassRate, 1 / 2); assert.equal(n.manPassRate, 1);
  const e = T.count([]);
  assert.deepEqual([e.total, e.execPct, e.passRate, e.autoPct], [0, null, null, null]);
});

test('filter and status summary', () => {
  const cases = T.normalise([issue('CB-1', {}), issue('CB-2', { status: { name: 'Failed' } }), issue('VAT-1', { status: { name: 'Mystery' } })], DEF(), '');
  assert.equal(T.filter(cases, { bucket: 'failed' }).length, 1);
  assert.equal(T.filter(cases, { portfolio: 'VAT' }).length, 1);
  assert.equal(T.filter(cases, { q: 'cb-2' }).length, 1);
  assert.equal(T.filter(cases, { portfolio: 'All', bucket: undefined }).length, 3);
  const st = T.statuses(cases);
  assert.equal(st.length, 3); assert.equal(st.find((s) => s.name === 'Mystery').mapped, false);
});

test('Jira CSV export: quoted commas/newlines, repeated Labels and Component columns, helpful error', () => {
  const csv = 'Summary,Issue key,Status,Priority,Labels,Labels,Component/s,Component/s,Assignee,Custom Auto\r\n"Login, with ""quotes""",CB-1,Passed,High,automated,smoke,Claims,Payments,Alex,Yes\r\n"two\nlines",CB-2,Failed,Low,,,Claims,,,No\r\n';
  assert.deepEqual(T.parseCsv(csv)[1][0], 'Login, with "quotes"');
  const is = T.issuesFromCsv(csv);
  assert.equal(is.length, 2);
  assert.deepEqual(is[0].fields.labels, ['automated', 'smoke']);
  assert.deepEqual(is[0].fields.components.map((c) => c.name), ['Claims', 'Payments']);
  assert.equal(is[1].fields.summary, 'two\nlines');
  const cs = T.normalise(is, Object.assign(DEF(), { autoBy: 'field', autoField: 'Custom Auto', autoValues: 'yes' }), '');
  assert.deepEqual(cs.map((c) => [c.key, c.automation, c.bucket]), [['CB-1', 'automated', 'passed'], ['CB-2', 'manual', 'failed']]);
  assert.throws(() => T.issuesFromCsv('a,b\n1,2'), /Issue key/);
  assert.throws(() => T.issuesFromJson({ nope: 1 }), /no issues/);
  assert.equal(T.issuesFromJson({ issues: [issue('A-1', {})] }).length, 1);
});

test('snapshot workbook: export, then a client reads the same numbers back', () => {
  reset();
  const cases = T.normalise([issue('CB-1', { labels: ['automated'] }), issue('CB-2', { status: { name: 'Failed' } }), issue('VAT-1', { status: { name: 'Draft' } })], DEF(), 'https://j.example.com');
  T.setCases(cases, { source: 'jira', pulledAt: '2026-11-13T09:00:00.000Z', jql: 'project = X' });
  T.setCases(cases.map((c) => Object.assign({}, c, { bucket: c.bucket === 'failed' ? 'ready' : c.bucket })), { source: 'jira', pulledAt: '2026-11-20T09:00:00.000Z', jql: 'project = X' });
  const buf = XLSX.write(T.toWorkbook(), { type: 'buffer', bookType: 'xlsx' });
  const wb = XLSX.read(buf, { type: 'buffer', cellDates: true });
  assert.ok(T.detect(wb));
  const other = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(other, XLSX.utils.aoa_to_sheet([['a']]), 'Sheet1');
  assert.ok(!T.detect(XLSX.read(XLSX.write(other, { type: 'buffer', bookType: 'xlsx' }), { type: 'buffer' })), 'an unrelated workbook is not a snapshot');
  const p = T.parse(wb);
  assert.equal(p.cases.length, 3);
  assert.deepEqual(p.cases.map((c) => c.bucket).sort(), ['draft', 'passed', 'ready'], 'the file holds the latest pull');
  assert.equal(p.cases.find((c) => c.key === 'CB-1').automation, 'automated');
  assert.equal(p.cases.find((c) => c.key === 'CB-1').url, 'https://j.example.com/browse/CB-1');
  assert.equal(p.jql, 'project = X');
  assert.deepEqual(p.history.map((h) => h.date), ['2026-11-13', '2026-11-20']);
  reset();
  T.adoptSnapshot(p);
  assert.equal(T.state.cases.length, 3); assert.equal(T.state.source, 'snapshot');
  assert.deepEqual(T.state.history.map((h) => h.date), ['2026-11-13', '2026-11-20']);
});

// ---------------------------------------------------------------- KPI feed
const loadPortfolio = (folder) => {
  const s = kpiSamples().find((x) => x.folder === folder), data = K.parse(readWb(s.file));
  ATS.store.portfolios = { [folder]: { name: folder, kpi: data } }; ATS.store.order = [folder];
  return data;
};
test('feed: Jira counts replace Excel rows for the same topic and week, only when switched on, and never change the Excel rows', () => {
  reset();
  const data = loadPortfolio('PAYE'), excelRows = data.topicProgress.length, lastTopic = data.topicProgress[data.topicProgress.length - 1].topic;
  const cases = [];
  for (let i = 0; i < 10; i++) cases.push(...T.normalise([issue('PAYE-' + i, { status: { name: i < 6 ? 'Passed' : i < 8 ? 'Failed' : 'Blocked' }, components: [{ name: lastTopic }] })], Object.assign(DEF(), { portfolioBy: 'none', portfolioMap: '' }), '').map((c) => Object.assign(c, { portfolio: 'PAYE' })));
  cases.push(Object.assign({}, cases[0], { key: 'X-1', portfolio: 'Unrelated Portfolio' }));
  T.setCases(cases, { source: 'jira', pulledAt: '2026-11-20T09:00:00.000Z' });
  assert.equal(data.topicProgress.length, excelRows, 'feed is off by default');
  S.set('tests.feedKpi', true); T.applyFeed();
  const jira = data.topicProgress.filter((r) => r.source === 'jira');
  assert.equal(jira.length, 1);
  assert.deepEqual([jira[0].topic, jira[0].weekEnding, jira[0].planned, jira[0].designed, jira[0].passed, jira[0].failed, jira[0].blocked], [lastTopic, '2026-11-20', 10, 10, 6, 2, 2]);
  assert.equal(data.topicProgress.filter((r) => r.source !== 'jira').length, excelRows, 'Excel rows untouched');
  const res = K.computeAll(data, K.weekPeriod('2026-11-20'), { today: '2026-12-31' }).byKey.execution;
  assert.ok(res.highlights.some((h) => /come from Jira/.test(h)), 'the KPI says where the numbers came from');
  const t = res.detail.rows.find((r) => r.topic === lastTopic);
  assert.deepEqual([t.planned, t.passed, t.failed, t.blocked], [10, 6, 2, 2]);
  // pulling again in the same week replaces, never duplicates
  T.setCases(cases, { source: 'jira', pulledAt: '2026-11-19T09:00:00.000Z' }); T.applyFeed();
  assert.equal(data.topicProgress.filter((r) => r.source === 'jira').length, 1);
  assert.deepEqual(T.feedSummary(), { matched: ['PAYE'], unmatched: ['Unrelated Portfolio'] });
  // switching off removes the Jira rows again
  S.set('tests.feedKpi', false); T.applyFeed();
  assert.equal(data.topicProgress.filter((r) => r.source === 'jira').length, 0);
  assert.equal(data.topicProgress.length, excelRows);
  reset();
});

test('feed: each weekly pull is kept, so the execution trend builds up', () => {
  reset();
  const data = loadPortfolio('PAYE'); S.set('tests.feedKpi', true);
  const mk = (bucket) => T.normalise([issue('P-1', { status: { name: bucket }, components: [{ name: 'Tax Codes' }] })], Object.assign(DEF(), { portfolioBy: 'none' }), '').map((c) => Object.assign(c, { portfolio: 'PAYE' }));
  T.setCases(mk('Ready for Test'), { pulledAt: '2026-11-06T09:00:00.000Z' });
  T.setCases(mk('Failed'), { pulledAt: '2026-11-13T09:00:00.000Z' });
  T.setCases(mk('Passed'), { pulledAt: '2026-11-20T09:00:00.000Z' });
  const weeks = data.topicProgress.filter((r) => r.source === 'jira').map((r) => [r.weekEnding, r.passed, r.failed]);
  assert.deepEqual(weeks, [['2026-11-06', 0, 0], ['2026-11-13', 0, 1], ['2026-11-20', 1, 0]]);
  reset();
});

// ---------------------------------------------------------------- Jira / Confluence against the pretend server
test('Jira connector: test, search all pages, errors explained', async () => {
  reset();
  const mock = createServer({ token: 'tok' }), port = await mock.listen(0), base = 'http://127.0.0.1:' + port;
  try {
    S.set('jira.baseUrl', base + '/'); S.setSecret('jira', 'tok');
    const me = await A.jiraTest();
    assert.equal(me.user, 'Test User'); assert.match(me.server, /Mock Jira 9\.12/);
    assert.ok((await A.jiraFields()).some((f) => f.id === 'customfield_10500' && f.custom));
    const r = await A.jiraSearch('project in (CB, CDS, PAYE, SA, VAT) AND issuetype = Test', T.requestFields(DEF()));
    assert.equal(r.issues.length, 420); assert.equal(r.truncated, false);
    assert.equal(mock.hits.search, 5, '100 per request');
    assert.equal(mock.hits.requests.find((q) => q.path === '/rest/api/2/search').auth, 'Bearer tok');
    const one = await A.jiraSearch('project = VAT', T.requestFields(DEF()));
    assert.equal(one.issues.length, 72);
    const cases = T.normalise(r.issues, Object.assign(DEF(), { portfolioMap: 'CB = Child Benefit\nSA = Self Assessment' }), base);
    assert.equal(cases.length, 420);
    assert.ok(cases.some((c) => c.portfolio === 'Child Benefit') && cases.some((c) => c.portfolio === 'CDS'));
    assert.ok(T.statuses(cases).some((s) => s.name === 'Awaiting Data' && !s.mapped), 'an unknown workflow status is surfaced for mapping');
    // wrong token
    S.setSecret('jira', 'nope');
    await assert.rejects(A.jiraTest(), (e) => e.kind === 'auth' && /Personal Access Token/.test(A.diagnose(e).steps.join(' ')));
    // bad JQL -> server error
    S.setSecret('jira', 'tok');
    await assert.rejects(A.jiraSearch('BROKEN', ['summary']), (e) => e.kind === 'http' && e.status === 400);
    // missing config
    S.set('jira.baseUrl', ''); S.setSecret('jira', '');
    await assert.rejects(A.jiraTest(), (e) => e.kind === 'config');
    // basic auth header
    S.set('jira.baseUrl', base); S.set('jira.authType', 'basic'); S.set('jira.username', 'bob'); S.setSecret('jira', 'pw');
    assert.equal(A.headers('jira').Authorization, 'Basic ' + Buffer.from('bob:pw').toString('base64'));
  } finally { await mock.close(); }
  // server gone -> network error with the CORS / VPN advice
  S.set('jira.authType', 'bearer'); S.setSecret('jira', 'tok');
  await assert.rejects(A.jiraTest(), (e) => { const d = A.diagnose(e); return e.kind === 'network' && /CORS/.test(d.steps.join(' ')) && /Import file/.test(d.steps.join(' ')); });
  S.set('jira.baseUrl', 'http://jira.example.com', { allowHostChange: true }); // not reachable but shows the https advice only when the page is https
  reset();
});

test('Confluence connector: space check and filtered page list, newest first', async () => {
  reset();
  const mock = createServer({ token: 'ctok' }), port = await mock.listen(0), base = 'http://127.0.0.1:' + port;
  try {
    S.set('confluence.baseUrl', base); S.setSecret('confluence', 'ctok'); S.set('confluence.spaceKey', 'ATS');
    assert.deepEqual(await A.confluenceTest(), { space: 'ATS Test Space', key: 'ATS' });
    S.set('confluence.pageFilter', 'Test Strategy, Test Plan');
    const pages = await A.confluencePages();
    assert.deepEqual(pages.map((p) => p.title), ['Test Plan - UAT', 'Test Plan - SIT', 'Test Strategy v3']);
    assert.ok(pages[0].url.startsWith(base + '/display/ATS/'));
    S.set('confluence.pageFilter', '');
    assert.equal((await A.confluencePages()).length, 5);
    S.set('confluence.spaceKey', '');
    await assert.rejects(A.confluencePages(), (e) => e.kind === 'config');
  } finally { await mock.close(); }
  reset();
});

// ---------------------------------------------------------------- issue #47: the CSV/JSON import path must be able to
// observe the save its setCases started, so it can stop claiming success when the save failed.
// The seam is the same promise adoptSnapshot already awaits: T.lastSave().
function makeFakeIdb() {
  const stores = new Map();
  const fake = {
    stores, failNext: false,
    open() {
      const req = {};
      const db = {
        objectStoreNames: { contains: (s) => stores.has(s) },
        createObjectStore: (s) => { if (!stores.has(s)) stores.set(s, new Map()); },
        transaction(storeName) {
          const tx = { error: null, oncomplete: null, onerror: null, onabort: null };
          const ops = [];
          tx.objectStore = () => ({
            put: (v, k) => { const r = {}; ops.push({ r, apply: () => stores.get(storeName).set(k, v) }); return r; },
            get: (k) => { const r = {}; ops.push({ r, apply: () => { r.result = stores.get(storeName).get(k); } }); return r; },
            delete: (k) => { const r = {}; ops.push({ r, apply: () => stores.get(storeName).delete(k) }); return r; },
          });
          queueMicrotask(() => {
            if (fake.failNext) {
              fake.failNext = false;
              tx.error = new Error('fake transaction failure');
              ops.forEach(({ r }) => { if (r.onerror) r.onerror(); });
              if (tx.onerror) tx.onerror();
              if (tx.onabort) tx.onabort();
            } else {
              ops.forEach(({ r, apply }) => { apply(); if (r.onsuccess) r.onsuccess(); });
              if (tx.oncomplete) tx.oncomplete();
            }
          });
          return tx;
        },
      };
      queueMicrotask(() => { req.result = db; if (req.onupgradeneeded) req.onupgradeneeded(); if (req.onsuccess) req.onsuccess(); });
      return req;
    },
  };
  return fake;
}
const tick47 = () => new Promise((r) => setImmediate(r));

test('test-data saves are observable through T.lastSave: resolves on success, rejects on failure (issue #47)', async () => {
  reset();
  const fake = makeFakeIdb();
  global.indexedDB = fake;
  try {
    assert.equal(typeof T.lastSave, 'function', 'ATS.tests.lastSave is exposed so an importer can await the save it started');
    const cases = T.normalise([issue('CB-1', {})], DEF(), '');
    const before = T.lastSave();
    T.setCases(cases, { source: 'file:probe.csv' });
    assert.notEqual(T.lastSave(), before, 'setCases starts a new save');
    await T.lastSave();
    assert.equal(fake.stores.get('s').get('boards').all.cases.length, 1, 'the save landed in the store');
    assert.equal(T.savePending(), false);

    fake.failNext = true;
    T.setCases(cases, { source: 'file:probe.csv' });
    await assert.rejects(T.lastSave(), /fake transaction failure/, 'a failed save rejects to the awaiting importer instead of being swallowed');
    assert.equal(T.savePending(), false, 'pending flag clears after a failure too');

    // fire-and-forget callers (Jira pull, setDocs) stay safe: an un-awaited failed save is
    // handled by persist's side branch — no unhandled rejection, no throw
    fake.failNext = true;
    T.setCases(cases, { source: 'jira' });
    await tick47(); await tick47();
    assert.equal(T.savePending(), false);
  } finally {
    delete global.indexedDB;
    reset();
  }
});
