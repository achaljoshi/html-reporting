// Settings (SharePoint / Jira / Confluence / mapping) and the Test Management page, against a local pretend Jira.
const { test, expect } = require('@playwright/test');
const { useFolderInput, loadSample } = require('../helpers/e2e.js');
const { createServer } = require('../../samples/jira-demo/mock_jira.js');

async function open(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource|ERR_FAILED|CORS/.test(m.text())) errors.push('console.error: ' + m.text()); });
  await useFolderInput(page);
  await page.goto('/index.html');
  await page.waitForSelector('.nav-item');
  return errors;
}
const nav = (page, view) => page.locator('.nav-item[data-view="' + view + '"]').click();
async function configureJira(page, base, token) {
  await nav(page, 'settings');
  await page.fill('[data-path="jira.baseUrl"]', base);
  await page.fill('[data-secret="jira"]', token);
  await page.fill('[data-path="jira.jql"]', 'project in (CB, CDS, PAYE, SA, VAT) AND issuetype = Test');
  await page.fill('[data-path="tests.portfolioMap"]', 'CB = Child Benefit\nCDS = Customs Declaration Service\nPAYE = PAYE\nSA = Self Assessment\nVAT = VAT');
}
let mock, base;
test.beforeAll(async () => { mock = createServer({ token: 'good-token' }); base = 'http://127.0.0.1:' + (await mock.listen(0)); });
test.afterAll(async () => { await mock.close(); });

test('sidebar offers Test Management and Settings; first visit is empty and points at Settings', async ({ page }) => {
  const errors = await open(page);
  await expect(page.locator('.nav-item[data-view="tests"]')).toBeVisible();
  await expect(page.locator('.nav-item[data-view="settings"]')).toBeVisible();
  await nav(page, 'tests');
  await expect(page.locator('#tm-body')).toContainText('No test cases yet');
  await page.locator('#tm-body [data-act="settings"]').click();
  await expect(page.locator('#view-title')).toHaveText('Settings');
  await expect(page.locator('#btn-pdf')).toBeHidden();
  await nav(page, 'monthly');
  await expect(page.locator('#btn-pdf')).toBeVisible();
  expect(errors).toEqual([]);
});

test('Settings: connection test, field discovery, Confluence test; the token is never written to local storage unless remembered', async ({ page }) => {
  const errors = await open(page);
  await configureJira(page, base, 'good-token');
  await page.fill('[data-path="confluence.baseUrl"]', base);
  await page.fill('[data-secret="confluence"]', 'good-token');
  await page.fill('[data-path="confluence.spaceKey"]', 'ATS');
  await page.locator('[data-act="jira-test"]').click();
  await expect(page.locator('#st-jira .st-res.ok')).toContainText('Signed in as Test User');
  await page.locator('[data-act="jira-fields"]').click();
  await expect(page.locator('#st-jira .st-res.ok')).toContainText('Found 3 fields');
  await page.locator('[data-act="conf-test"]').click();
  await expect(page.locator('#st-confluence .st-res.ok')).toContainText('ATS Test Space');
  const ls = await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)));
  expect(ls).toContain('127.0.0.1');
  expect(ls).not.toContain('good-token');
  // wrong token explains itself
  await page.fill('[data-secret="jira"]', 'bad');
  await page.locator('[data-act="jira-test"]').click();
  await expect(page.locator('#st-jira .st-res.bad')).toContainText('Token rejected');
  // settings survive a reload
  await page.reload(); await page.waitForSelector('.nav-item'); await nav(page, 'settings');
  await expect(page.locator('[data-path="jira.baseUrl"]')).toHaveValue(base);
  // remembering the token is opt-in
  await page.fill('[data-secret="jira"]', 'good-token');
  await page.locator('[data-path="jira.remember"]').check();
  expect(await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)))).toContain('good-token');
  await page.locator('[data-path="jira.remember"]').uncheck();
  expect(await page.evaluate(() => JSON.stringify(Object.assign({}, localStorage)))).not.toContain('good-token');
  expect(errors).toEqual([]);
});

test('Settings: changing the Jira address with a token saved asks first; cancelling reverts, accepting drops the token', async ({ page }) => {
  const errors = await open(page);
  await configureJira(page, base, 'good-token');
  await page.reload(); await page.waitForSelector('.nav-item'); await nav(page, 'settings'); // re-render so the token box shows the saved state
  const url = page.locator('[data-path="jira.baseUrl"]');
  const secret = page.locator('[data-secret="jira"]');
  await expect(secret).toHaveAttribute('placeholder', /saved for this session/);
  const answer = (accept) => Promise.race([new Promise((resolve) => page.once('dialog', async (d) => { const m = d.message(); if (accept) await d.accept(); else await d.dismiss(); resolve(m); })), page.waitForTimeout(5000).then(() => '')]);
  const commit = () => page.locator('[data-path="jira.jql"]').click(); // leaving the field commits it
  // cancel: the dialog names old -> new, the field reverts and the stored settings still hold the old address
  const dismissed = answer(false);
  await url.fill('https://elsewhere.example.com');
  await commit();
  const msg = await dismissed;
  expect(msg).toContain(base);
  expect(msg).toContain('https://elsewhere.example.com');
  await expect(url).toHaveValue(base);
  await expect(secret).toHaveAttribute('placeholder', /saved for this session/);
  expect(await page.evaluate(() => localStorage.getItem('ats_settings_v1'))).toContain('127.0.0.1');
  // accept: the new address is stored, the token is dropped and its box asks for a fresh paste
  const accepted = answer(true);
  await url.fill('https://elsewhere.example.com');
  await commit();
  await accepted;
  await expect(url).toHaveValue('https://elsewhere.example.com');
  await expect(secret).toHaveAttribute('placeholder', 'Paste token here');
  await expect(page.locator('#ats-toast')).toContainText('Re-enter your Jira token');
  // and it survives a reload, still with no token
  await page.reload(); await page.waitForSelector('.nav-item'); await nav(page, 'settings');
  await expect(page.locator('[data-path="jira.baseUrl"]')).toHaveValue('https://elsewhere.example.com');
  await expect(page.locator('[data-secret="jira"]')).toHaveAttribute('placeholder', 'Paste token here');
  expect(errors).toEqual([]);
});

test('a Jira that blocks the browser (no CORS) gets a plain-English explanation with the fix', async ({ page }) => {
  const blocked = createServer({ token: 'good-token', cors: false }), b = 'http://127.0.0.1:' + (await blocked.listen(0));
  try {
    await open(page);
    await configureJira(page, b, 'good-token');
    await page.locator('[data-act="jira-test"]').click();
    const res = page.locator('#st-jira .st-res.bad');
    await expect(res).toContainText('Could not reach the server');
    await expect(res).toContainText('CORS');
    await expect(res).toContainText('Connector URL');
  } finally { await blocked.close(); }
});

test('pull from Jira: tiles, drill-down count, chart click, mapping, snapshot export', async ({ page }) => {
  const errors = await open(page);
  await configureJira(page, base, 'good-token');
  await nav(page, 'tests');
  await page.locator('#tm-pull').click();
  await expect(page.locator('#tm-sub')).toContainText('420 test cases');
  await expect(page.locator('.tm-tile').first()).toContainText('420');
  const counts = await page.evaluate(() => { const n = ATS.tests.count(ATS.tests.state.cases); return { passed: n.passed, failed: n.failed, automated: n.automated }; });
  // a tile drills in
  await page.locator('.tm-tile[data-filter*="failed"]').click();
  await expect(page.locator('#tm-drill .tm-bignum b')).toHaveText(String(counts.failed));
  await expect(page.locator('#tm-drill .tm-chip')).toContainText('Failed');
  await page.locator('#tm-drill [data-act="clear"]').click();
  await expect(page.locator('#tm-drill')).toContainText('Click any tile');
  // a chart slice drills in: click the middle of the first doughnut slice (Passed)
  const pt = await page.evaluate(() => { const ch = Chart.getChart('tm-c-status'), el = ch.getDatasetMeta(0).data[0], r = ch.canvas.getBoundingClientRect(), p = el.tooltipPosition(); return { x: r.left + p.x, y: r.top + p.y }; });
  await page.mouse.click(pt.x, pt.y);
  await expect(page.locator('#tm-drill .tm-bignum b')).toHaveText(String(counts.passed));
  // a health-map tile drills into that topic (let the smooth scroll from the last click settle first)
  await page.locator('.tm-tile2').first().scrollIntoViewIfNeeded(); await page.waitForTimeout(800);
  const topic = await page.locator('.tm-tile2').first().locator('b').innerText();
  await page.locator('.tm-tile2').first().click();
  await expect(page.locator('#tm-drill .tm-chip').first()).toContainText(topic);
  // automation section and its candidates list
  await page.locator('[data-tab="automation"]').click();
  await expect(page.locator('.tm-tiles')).toContainText('Automation candidates');
  await expect(page.locator('#tm-body')).toContainText('Next to automate');
  await page.locator('.tm-tile[data-filter*="automated"]').click();
  await expect(page.locator('#tm-drill .tm-bignum b')).toHaveText(String(counts.automated));
  // execution heat-map cell
  await page.locator('[data-tab="execution"]').click();
  await page.locator('.tm-cell.on').first().click();
  await expect(page.locator('#tm-drill .tm-chip').first()).toBeVisible();
  // test cases tab: search + CSV
  await page.locator('[data-tab="cases"]').click();
  await page.fill('#tm-q', 'CDS-1');
  await expect(page.locator('.tm-count b')).not.toHaveText('420');
  const dl = page.waitForEvent('download');
  await page.locator('#tm-body [data-act="csv"]').click();
  expect((await dl).suggestedFilename()).toBe('ATS_test_cases.csv');
  // unknown workflow status is flagged in Settings and can be mapped; counts update at once
  await nav(page, 'settings');
  const row = page.locator('.st-map tr', { hasText: 'Awaiting Data' });
  await expect(row).toContainText('not mapped');
  const before = await page.evaluate(() => ATS.tests.count(ATS.tests.state.cases).blocked);
  await row.locator('select').selectOption('blocked');
  await expect(page.locator('.st-map tr', { hasText: 'Awaiting Data' })).not.toContainText('not mapped');
  expect(await page.evaluate(() => ATS.tests.count(ATS.tests.state.cases).blocked)).toBeGreaterThan(before);
  // export snapshot
  await nav(page, 'tests');
  const dl2 = page.waitForEvent('download');
  await page.locator('#tm-export').click();
  expect((await dl2).suggestedFilename()).toBe('ATS_Test_Management.xlsx');
  // data and history survive a reload
  await page.reload(); await page.waitForSelector('.nav-item'); await nav(page, 'tests');
  await expect(page.locator('#tm-sub')).toContainText('420 test cases');
  expect(errors).toEqual([]);
});

test('a snapshot in the program folder loads with the portfolios; switching on the feed puts Jira counts into the Weekly KPI', async ({ page }) => {
  const errors = await open(page);
  await loadSample(page);
  expect(await page.evaluate(() => ATS.tests.state.cases.length)).toBe(420);
  expect(await page.evaluate(() => ATS.tests.state.source)).toBe('snapshot');
  const exec = () => page.evaluate(() => { const k = ATS.store.portfolios['PAYE'].kpi, r = ATS.kpi.computeAll(k, ATS.kpi.weekPeriod('2026-10-02'), { today: '2026-12-31' }).byKey.execution; return { pos: r.position, jira: r.highlights.some((h) => /come from Jira/.test(h)) }; });
  const before = await exec();
  expect(before.jira).toBe(false);
  await nav(page, 'settings');
  await page.locator('[data-path="tests.feedKpi"]').check();
  await expect(page.locator('#st-mapping')).toContainText('Will feed');
  const after = await exec();
  expect(after.jira).toBe(true);
  expect(after.pos).not.toBe(before.pos);
  // the Weekly Report page for that portfolio shows it too
  await page.evaluate(() => ATS.setPortfolio('PAYE'));
  await nav(page, 'weekly');
  await page.locator('#w-rail button[data-page="execution"]').click();
  await expect(page.locator('#view-weekly')).toContainText('come from Jira');
  await nav(page, 'settings');
  await page.locator('[data-path="tests.feedKpi"]').uncheck();
  expect((await exec()).jira).toBe(false);
  expect(errors).toEqual([]);
});

test('Import file: a Jira CSV export loads; hostile text in a summary is shown as text and cannot run', async ({ page }) => {
  const errors = await open(page);
  await nav(page, 'tests');
  const csv = 'Summary,Issue key,Status,Priority,Labels,Component/s,Assignee\n"<img src=x onerror=window.__pwn=1>",ABC-1,Passed,High,automated,"<b>Claims</b>",Alex\nNormal test,ABC-2,Failed,Low,,Claims,Sam\n';
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#tm-import').click();
  await (await chooser).setFiles({ name: 'jira_export.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.locator('#tm-sub')).toContainText('2 test cases');
  await page.locator('[data-tab="cases"]').click();
  await expect(page.locator('#tm-body')).toContainText('<img src=x onerror=window.__pwn=1>');
  expect(await page.evaluate(() => window.__pwn)).toBeUndefined();
  expect(await page.locator('#tm-body img').count()).toBe(0);
  // wrong kind of file explains itself
  const chooser2 = page.waitForEvent('filechooser');
  await page.locator('#tm-import').click();
  await (await chooser2).setFiles({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('a,b\n1,2\n') });
  await expect(page.locator('#tm-alert')).toContainText('Issue key');
  expect(errors).toEqual([]);
});

test('Import file: a successful CSV import reports success in its toast (issue #47)', async ({ page }) => {
  const errors = await open(page);
  await nav(page, 'tests');
  const csv = 'Summary,Issue key,Status,Priority,Labels,Component/s,Assignee\nNormal test,ABC-2,Failed,Low,,Claims,Sam\nAnother test,ABC-3,Passed,High,automated,Claims,Alex\n';
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#tm-import').click();
  await (await chooser).setFiles({ name: 'jira_export.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.locator('#ats-toast')).toContainText('Imported 2 test cases from jira_export.csv');
  await expect(page.locator('#tm-sub')).toContainText('2 test cases');
  expect(errors).toEqual([]);
});

test('Confluence documents are listed on the Documentation tab', async ({ page }) => {
  const errors = await open(page);
  await nav(page, 'settings');
  await page.fill('[data-path="confluence.baseUrl"]', base);
  await page.fill('[data-secret="confluence"]', 'good-token');
  await page.fill('[data-path="confluence.spaceKey"]', 'ATS');
  await nav(page, 'tests');
  await page.locator('[data-tab="docs"]').click();
  await page.locator('#tm-body [data-act="docs"]').click();
  await expect(page.locator('#tm-body')).toContainText('Test Plan - UAT');
  await expect(page.locator('#tm-body')).toContainText('Test Strategy v3');
  await expect(page.locator('#tm-body')).not.toContainText('Team Retro');
  expect(errors).toEqual([]);
});

test('Overview leads with a verdict, the topics that need attention and a clickable health map', async ({ page }) => {
  const errors = await open(page);
  await configureJira(page, base, 'good-token');
  await nav(page, 'tests'); await page.locator('#tm-pull').click();
  await expect(page.locator('.tm-hero .tm-verdict h3')).toBeVisible();
  await expect(page.locator('.tm-hero')).toContainText('Targets for All tests: executed ≥ 80%, pass rate ≥ 85%');
  const lvl = await page.evaluate(() => ATS.tests.readiness(ATS.tests.state.cases, ATS.dash.active().targets).label);
  await expect(page.locator('.tm-hero .tm-lvpill')).toContainText(lvl);
  expect(await page.locator('.tm-att').count()).toBeGreaterThan(0);
  expect(await page.locator('.tm-tile2').count()).toBeGreaterThan(5);
  await page.locator('[data-mapby="pass"]').click();                               // colour by pass rate only: the legend changes with it
  await expect(page.locator('.tm-legend')).toContainText('Nothing executed');
  await page.locator('[data-mapby="target"]').click();
  await expect(page.locator('.tm-legend')).toContainText('Passing, not fully run yet');
  await page.locator('.tm-att').first().click();                                    // needs-attention card drills into its topic
  await expect(page.locator('#tm-drill .tm-chip').first()).toBeVisible();
  // lowering the targets changes the verdict
  await page.locator('.tm-hero [data-act="editboard"]').click();
  await page.fill('#ed-t-exec', '10'); await page.fill('#ed-t-pass', '10');
  await page.locator('[data-act="edsave"]').click();
  await expect(page.locator('.tm-hero .tm-lvpill')).toContainText('On track');
  expect(errors).toEqual([]);
});

test('dashboards: build one from labels, pull only those tests, switch, keep it after a reload, export and import', async ({ page }) => {
  const errors = await open(page);
  await configureJira(page, base, 'good-token');
  await nav(page, 'tests');
  await page.locator('#tm-pull').click();
  await expect(page.locator('#tm-sub')).toContainText('420 test cases');
  const reg = await page.evaluate(() => ATS.tests.state.cases.filter((c) => c.labels.split(', ').includes('regression')).length);
  // new dashboard from the regression label
  await page.locator('[data-act="newboard"]').click();
  await page.fill('#ed-name', 'Regression pack'); await page.fill('#ed-labels', 'regression');
  await expect(page.locator('#ed-prev')).toHaveText('issuetype = "Test" AND labels = "regression"');
  await page.locator('[data-act="edsavepull"]').click();
  await expect(page.locator('#tm-sub')).toContainText(reg + ' test cases');
  await expect(page.locator('.tm-board.active')).toContainText('Regression pack');
  // the label finder asks Jira, and a suggestion fills the field
  await page.locator('button[data-act="editboard"]').click();
  await page.fill('#ed-lq', 'smo'); await page.locator('[data-act="findlabels"]').click();
  await page.locator('.tm-lchip', { hasText: 'smoke' }).click();
  await expect(page.locator('#ed-labels')).toHaveValue('regression, smoke');
  await page.locator('[data-act="edcancel"]').click();
  // switching dashboards swaps the numbers; each keeps its own data
  await page.locator('.tm-board', { hasText: 'All tests' }).click();
  await expect(page.locator('#tm-sub')).toContainText('420 test cases');
  await page.locator('.tm-board', { hasText: 'Regression pack' }).click();
  await expect(page.locator('#tm-sub')).toContainText(reg + ' test cases');
  // reload: dashboards and their data come back
  await page.reload(); await page.waitForSelector('.nav-item'); await nav(page, 'tests');
  await expect(page.locator('.tm-board')).toHaveCount(3);                           // All tests, Regression pack, + New
  await expect(page.locator('.tm-board.active')).toContainText('Regression pack');
  await expect(page.locator('#tm-sub')).toContainText(reg + ' test cases');
  // export dashboards, delete the dashboard, import the file again
  await page.locator('button[data-act="editboard"]').click();
  const dl = page.waitForEvent('download'); await page.locator('[data-act="expdash"]').click();
  const file = await dl; expect(file.suggestedFilename()).toBe('dashboards.json');
  const path = await file.path();
  page.once('dialog', (d) => d.accept()); await page.locator('[data-act="eddel"]').click();
  await expect(page.locator('.tm-board')).toHaveCount(2);
  await page.locator('button[data-act="editboard"]').click();
  await page.setInputFiles('#ed-file', path);
  await expect(page.locator('.tm-board')).toHaveCount(3);
  // pull all dashboards in one go; a snapshot carries both
  await page.locator('#tm-pullall').click();
  await expect(page.locator('.tm-board', { hasText: 'Regression pack' }).locator('em')).toHaveText(String(reg));
  const dl2 = page.waitForEvent('download'); await page.locator('#tm-export').click(); await dl2;
  expect(errors).toEqual([]);
});

test('dashboard definitions in a snapshot reach a client who only loads the folder', async ({ page }) => {
  const errors = await open(page);
  await loadSample(page);
  await nav(page, 'tests');
  await expect(page.locator('.tm-board')).toHaveCount(4);                           // All tests, Regression pack, Smoke and UAT, + New
  await expect(page.locator('.tm-board', { hasText: 'Regression pack' })).toBeVisible();
  await page.locator('.tm-board', { hasText: 'Smoke and UAT' }).click();
  await expect(page.locator('.tm-hero')).toContainText('Targets for Smoke and UAT: executed ≥ 90%, pass rate ≥ 95%');
  expect(await page.locator('.tm-tile2').count()).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('Setup help: instruction buttons open an in-app guide (token location, JQL cookbook, mapping) on Settings and Test Management', async ({ page }) => {
  const errors = await open(page);
  await nav(page, 'settings');
  // every item has a help button
  await expect(page.locator('[data-help="jira-token"]').first()).toBeVisible();
  await expect(page.locator('[data-help="jira-jql"]').first()).toBeVisible();
  await expect(page.locator('[data-help="jira-url"]').first()).toBeVisible();
  // clicking the token "?" opens the modal scrolled to the token steps
  await page.locator('[data-help="jira-token"]').first().click();
  const modal = page.locator('.help-modal-back.open');
  await expect(modal).toBeVisible();
  await expect(modal.locator('.help-toc a.on')).toHaveText('Where to find your Jira token');
  await expect(modal.locator('#help-jira-token')).toContainText('Personal Access Tokens');
  await expect(modal.locator('#help-jira-token')).toContainText('Create token');
  // the JQL cookbook is present with real examples
  await modal.locator('.help-toc a[data-goto="queries"]').click();
  await expect(modal.locator('.help-toc a.on')).toHaveText('Query cookbook (JQL examples)');
  await expect(modal.locator('#help-queries .help-code').first()).toContainText('issuetype = Test');
  await expect(modal.locator('#help-queries')).toContainText('fixVersion = "Release 3"');
  // the CORS / connector topic is there too
  await expect(modal.locator('#help-jira-cors')).toContainText('Could not reach the server');
  // Escape closes it
  await page.keyboard.press('Escape');
  await expect(page.locator('.help-modal-back.open')).toHaveCount(0);
  // Test Management has a Setup help button that opens the overview
  await nav(page, 'tests');
  await page.locator('[data-help="overview"]').first().click();
  await expect(page.locator('.help-modal-back.open')).toBeVisible();
  await expect(page.locator('#help-overview')).toContainText('reads your test cases from Jira');
  await page.locator('.help-close').click();
  await expect(page.locator('.help-modal-back.open')).toHaveCount(0);
  expect(errors).toEqual([]);
});
