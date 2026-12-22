// End-to-end smoke tests: the real app in real Chromium, served by tools/serve.js (see playwright.config.js).
// Helpers in tools/qa_harness.js (QA.sweep, QA.variant, ...) are injected into the page; QA agents can reuse them.
const { test, expect } = require('@playwright/test');
const { useFolderInput, loadSample } = require('../helpers/e2e.js');
const fs = require('fs');
const path = require('path');

const HARNESS = fs.readFileSync(path.join(__dirname, '..', '..', 'tools', 'qa_harness.js'), 'utf8');
const PORTFOLIOS = ['Child Benefit', 'Customs Declaration Service', 'PAYE', 'Self Assessment', 'VAT'];

// Opens the app and collects every uncaught page error / console.error for the test to assert on.
async function openApp(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  await useFolderInput(page);
  await page.goto('/index.html');
  await page.waitForSelector('.nav-item');
  await loadSample(page);
  await page.waitForFunction(() => document.querySelector('#view-programme').innerText.length > 50);
  return errors;
}
const inject = (page) => page.addScriptTag({ content: HARNESS });
const go = async (page, view, title) => {
  await page.locator('.nav-item[data-view="' + view + '"]').click();
  await expect(page.locator('#view-title')).toHaveText(title);
  await expect(page.locator('#view-' + view)).toBeVisible();
};

test('app loads empty, then the sample folder loads the five sample portfolios, with no page errors', async ({ page }) => {
  const errors = await openApp(page);
  await expect(page).toHaveTitle(/ATS Program/);
  expect(await page.evaluate(() => ATS.portfolioNames())).toEqual(PORTFOLIOS);
  await expect(page.locator('#program-status')).toContainText('ATS_Program_SAMPLE');
  // the portfolio picker (visible on the single-portfolio sections) lists all five
  await go(page, 'monthly', 'Monthly Council');
  await expect(page.locator('#portfolio-select option')).toHaveText(PORTFOLIOS);
  expect(errors).toEqual([]);
});

test('QA sweep of every Monthly and Weekly page for one portfolio finds nothing', async ({ page }) => {
  test.setTimeout(150 * 1000);
  const errors = await openApp(page);
  await inject(page);
  const findings = await page.evaluate(() => QA.sweep('Self Assessment'));
  const checked = await page.evaluate(() => QA.checked);
  expect(checked, 'the sweep must actually have inspected pages').toBeGreaterThan(20);
  expect(findings).toEqual([]);
  expect(await page.evaluate(() => QA.errors)).toEqual([]);
  expect(errors).toEqual([]);
});

test('section navigation works with real clicks and keeps the portfolio picker in sync', async ({ page }) => {
  const errors = await openApp(page);
  await expect(page.locator('#view-title')).toHaveText('Programme Overview');
  await expect(page.locator('#portfolio-wrap')).toBeHidden();

  await go(page, 'monthly', 'Monthly Council');
  await expect(page.locator('#portfolio-wrap')).toBeVisible();
  await expect(page.locator('#view-monthly .sx-head h2')).toContainText(/\w+ 20\d\d/);
  await expect(page.locator('#view-monthly .sx-rail button, #view-monthly .sx-rail a').first()).toBeVisible();

  await go(page, 'weekly', 'Weekly Report');
  await expect(page.locator('#view-weekly .sx-head h2')).toContainText('Week ending');

  await page.selectOption('#portfolio-select', 'Self Assessment');
  await go(page, 'poap', 'POAP — Plan on a Page');
  await expect(page.locator('#poap-root')).toBeVisible();

  await go(page, 'programme', 'Programme Overview');
  await expect(page.locator('#view-programme')).toContainText('Self Assessment');
  expect(errors).toEqual([]);
});

test('the Monthly Council period can be stepped with the on-page controls', async ({ page }) => {
  const errors = await openApp(page);
  await go(page, 'monthly', 'Monthly Council');
  const head = page.locator('#view-monthly .sx-head h2');
  const before = await head.innerText();
  const prev = page.locator('#view-monthly .sx-controls button[title="Previous"]');
  await expect(prev).toBeEnabled();
  await prev.click();
  await expect(head).not.toHaveText(before);
  await page.locator('#view-monthly .sx-controls button[title="Next"]').click();
  await expect(head).toHaveText(before);
  expect(errors).toEqual([]);
});

test('Export PDF (Monthly Council) produces a PDF download', async ({ page }) => {
  test.setTimeout(150 * 1000);
  const errors = await openApp(page);
  await go(page, 'monthly', 'Monthly Council');
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120 * 1000 }), page.locator('#btn-pdf').click()]);
  expect(download.suggestedFilename()).toMatch(/^Monthly_Council_.*\.pdf$/);
  const file = await download.path();
  const head = fs.readFileSync(file).subarray(0, 5).toString('latin1');
  expect(head).toBe('%PDF-');
  expect(fs.statSync(file).size).toBeGreaterThan(20 * 1024);
  expect(errors).toEqual([]);
});

test('PDF export locks navigation, period stepping and re-entry until it finishes (#29)', async ({ page }) => {
  test.setTimeout(180 * 1000);
  const errors = await openApp(page);
  await go(page, 'monthly', 'Monthly Council');
  const downloads = [];
  page.on('download', (d) => downloads.push(d));
  const periodHead = page.locator('#view-monthly .sx-head h2');
  const periodBefore = await periodHead.innerText();

  // start the export (do not await the download yet — the pack takes a while to render).
  // The blocked attempts below use DOM clicks on purpose: the export loop re-renders the
  // section for every page, so a real mouse click cannot land mid-export (Playwright waits
  // for a stable element until the export is over). A DOM click fires the same onclick
  // handler a user's click would, synchronously, while the export is still running —
  // which is asserted immediately before each attempt.
  await page.locator('#btn-pdf').click();
  await expect(page.locator('#btn-pdf')).toBeDisabled({ timeout: 10 * 1000 });
  expect(await page.evaluate(() => ATS.pdfExporting())).toBe(true);

  // user navigation is refused while the export runs: the view must not change
  await page.evaluate(() => document.querySelector('.nav-item[data-view="weekly"]').click());
  expect(await page.evaluate(() => ATS.shell.currentView())).toBe('monthly');
  await expect(page.locator('#view-title')).toHaveText('Monthly Council');

  // period stepping is refused too (shift re-renders synchronously, so an immediate read is exact)
  expect(await page.evaluate(() => ATS.pdfExporting())).toBe(true);
  await page.evaluate(() => document.querySelector('#view-monthly .sx-controls button[title="Previous"]').click());
  expect(await periodHead.innerText()).toBe(periodBefore);

  // rail navigation is refused too: rail buttons call sec.go directly, so read the active
  // page synchronously around the click (the export loop cannot interleave inside one turn)
  expect(await page.evaluate(() => ATS.pdfExporting())).toBe(true);
  const rail = await page.evaluate(() => {
    const active = () => document.querySelector('#view-monthly .sx-rail button.active');
    const before = active().dataset.page;
    const target = Array.from(document.querySelectorAll('#view-monthly .sx-rail button[data-page]')).find((b) => b.dataset.page !== before);
    target.click();
    return { before, after: active().dataset.page };
  });
  expect(rail.after).toBe(rail.before);

  // the period picker is refused too: the "All" quick button flows through setKeys, which
  // must not change the selection mid-export (later pages would render a different period
  // under the original cover/filename). Heading read synchronously around the click.
  expect(await page.evaluate(() => ATS.pdfExporting())).toBe(true);
  const picker = await page.evaluate(() => {
    const head = () => document.querySelector('#view-monthly .sx-head h2').innerText;
    const before = head();
    document.querySelector('#view-monthly [data-q="all"]').click();
    return { before, after: head() };
  });
  expect(picker.after).toBe(picker.before);
  expect(picker.after).toBe(periodBefore);

  // Load/Refresh is refused too: shell.load is the choke point for the sidebar
  // Load/Refresh buttons, the council data-load buttons and the Settings load
  // action — replacing the data re-renders the stage mid-capture. ATS.resync is
  // stubbed so a pre-fix click cannot open the folder picker; the stub runs
  // synchronously inside shell.load, so the count read in the same turn is exact.
  expect(await page.evaluate(() => ATS.pdfExporting())).toBe(true);
  const refresh = await page.evaluate(() => {
    window.__resyncCalls = 0;
    ATS.resync = async () => { window.__resyncCalls += 1; return { cancelled: true }; };
    document.querySelector('#btn-refresh-program').click();
    return window.__resyncCalls;
  });
  expect(refresh).toBe(0);

  // the theme toggle is refused too: flipping data-theme calls shell.render(),
  // replacing the stage mid-capture and mixing themes across pages. Read
  // synchronously around the click, like the rail/picker checks above.
  expect(await page.evaluate(() => ATS.pdfExporting())).toBe(true);
  const theme = await page.evaluate(() => {
    const attr = () => document.documentElement.getAttribute('data-theme');
    const before = attr();
    document.querySelector('#btn-theme').click();
    return { before, after: attr() };
  });
  expect(theme.after).toBe(theme.before);

  // a second export attempt (double-click path) is refused by the busy flag
  await page.evaluate(() => ATS.exportPdf());

  // exactly one download arrives, and it is a real PDF
  await expect.poll(() => downloads.length, { timeout: 120 * 1000 }).toBe(1);
  const theDownload = downloads[0];
  expect(theDownload.suggestedFilename()).toMatch(/^Monthly_Council_.*\.pdf$/);
  const file = await theDownload.path();
  expect(fs.readFileSync(file).subarray(0, 5).toString('latin1')).toBe('%PDF-');

  // after the export: flag cleared, button restored, still on the same view and period
  await expect(page.locator('#btn-pdf')).toBeEnabled({ timeout: 10 * 1000 });
  expect(await page.evaluate(() => ATS.pdfExporting())).toBe(false);
  await expect(page.locator('#view-title')).toHaveText('Monthly Council');
  await expect(periodHead).toHaveText(periodBefore);
  expect(errors).toEqual([]);
});

// minimal zip reader: names of all entries from the central directory (no dependency needed)
function zipEntries(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 66000); i--) { if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; } }
  if (eocd < 0) throw new Error('not a zip file (no end-of-central-directory record)');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const names = [];
  for (let n = 0; n < count; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('corrupt central directory');
    const len = buf.readUInt16LE(p + 28), extra = buf.readUInt16LE(p + 30), comment = buf.readUInt16LE(p + 32);
    names.push(buf.toString('utf8', p + 46, p + 46 + len));
    p += 46 + len + extra + comment;
  }
  return names;
}

test('Export PowerPoint produces a valid .pptx (zip with slides)', async ({ page }) => {
  test.setTimeout(150 * 1000);
  const errors = await openApp(page);
  await go(page, 'monthly', 'Monthly Council');
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120 * 1000 }), page.getByRole('button', { name: 'Export PowerPoint' }).click()]);
  expect(download.suggestedFilename()).toMatch(/^Monthly_Council_.*\.pptx$/);
  const buf = fs.readFileSync(await download.path());
  expect(buf.subarray(0, 4).toString('latin1')).toBe('PK\x03\x04');
  const names = zipEntries(buf);
  expect(names).toContain('[Content_Types].xml');
  expect(names).toContain('ppt/presentation.xml');
  expect(names).toContain('ppt/slides/slide1.xml');
  expect(names.filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).length).toBeGreaterThan(3);
  expect(errors).toEqual([]);
});

test('POAP roadmap shows activity rows and bars for a portfolio that has a plan', async ({ page }) => {
  const errors = await openApp(page);
  await go(page, 'monthly', 'Monthly Council');
  await page.selectOption('#portfolio-select', 'Self Assessment');
  await go(page, 'poap', 'POAP — Plan on a Page');
  const rows = page.locator('#poap-root .poap-rl');
  await expect(rows.first()).toBeVisible();
  expect(await rows.count()).toBeGreaterThan(5);
  expect(await page.locator('#poap-root .poap-bar').count()).toBeGreaterThan(10);
  expect(errors).toEqual([]);
});

test('a portfolio without a POAP says so instead of breaking', async ({ page }) => {
  const errors = await openApp(page);
  await go(page, 'monthly', 'Monthly Council');
  await page.selectOption('#portfolio-select', 'VAT');
  await go(page, 'poap', 'POAP — Plan on a Page');
  await expect(page.locator('#view-poap')).toContainText('No POAP for VAT');
  expect(errors).toEqual([]);
});

test('first visit shows no data, no demo button, and offers the sample zip; stale demo data from an older version is dropped', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/index.html');
  await page.waitForSelector('.nav-item');
  expect(await page.evaluate(() => ATS.hasData())).toBe(false);
  expect(await page.evaluate(() => typeof window.ATS_SAMPLE)).toBe('undefined');
  await expect(page.locator('#view-programme')).toContainText('Load your program data');
  await expect(page.locator('[data-load="sample"]')).toHaveCount(0);
  await expect(page.locator('a[href="samples/ATS_Program_SAMPLE.zip"]')).toBeVisible();
  // first-time viewers get a short "how to open your data" note, collapsed by default, that expands with the steps
  const help = page.locator('.sx-viewer-help');
  await expect(help.locator('summary')).toContainText('For viewers: how to open your data');
  expect(await help.evaluate((e) => e.open)).toBe(false);                        // collapsed by default
  await help.locator('summary').click();
  expect(await help.evaluate((e) => e.open)).toBe(true);
  await expect(help).toContainText('Chrome');
  await expect(help).toContainText('nothing is uploaded');
  await expect(help.locator('a[href="docs/FOR_VIEWERS.md"]')).toHaveCount(1);
  // an older version saved demo data in the browser: it must not come back
  await page.evaluate(async () => {
    await ATS.loadPersisted();
    const db = await new Promise((res, rej) => { const r = indexedDB.open('ats-handles', 2); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    await new Promise((res) => { const t = db.transaction('data', 'readwrite'); t.objectStore('data').put({ ver: ATS.VER, portfolios: { Demo: {} }, order: ['Demo'], current: 'Demo', meta: { source: 'sample' } }, 'program'); t.oncomplete = res; });
  });
  await page.reload();
  await page.waitForSelector('.nav-item');
  expect(await page.evaluate(() => ATS.hasData())).toBe(false);
  await expect(page.locator('#view-programme')).toContainText('Load your program data');
  expect(errors).toEqual([]);
});

test('Resource Position lists every role: a roster longer than 14 is not cut off', async ({ page }) => {
  const errors = await openApp(page);
  const r = await page.evaluate(() => {
    const name = ATS.portfolioNames()[0], data = ATS.store.portfolios[name].kpi;
    const extra = Array.from({ length: 12 }, (_, i) => ({ role: 'Extra tester ' + (i + 1), name: 'Person ' + (i + 1), org: 'Org', alloc: 1, status: 'Active', start: null, end: null }));
    data.resourcing = data.resourcing.concat(extra);
    const we = data.snapshots[data.snapshots.length - 1].weekEnding;
    const res = ATS.kpi.computeAll(data, ATS.kpi.weekPeriod(we), { today: '2099-01-01' }).byKey.resource;
    const html = ATS.kpiPages.resource(res, { prefix: 't-' }).left;
    const rows = (html.match(/<tbody>[\s\S]*<\/tbody>/) || [''])[0].split('<tr>').length - 1;
    return { rows, expected: res.detail.roster.length + res.detail.planned.length };
  });
  expect(r.expected).toBeGreaterThan(14);
  expect(r.rows).toBe(r.expected);
  expect(errors).toEqual([]);
});

test('Resource Position filters: search, organisation (several at once), status, role, allocation, timing; clear restores all', async ({ page }) => {
  const errors = await openApp(page);
  await page.evaluate(() => {
    const name = ATS.portfolioNames()[0]; ATS.setPortfolio(name);
    const data = ATS.store.portfolios[name].kpi, we = data.snapshots[data.snapshots.length - 1].weekEnding;
    data.resourcing = [
      { role: 'Test Lead', name: 'Ann Lee', org: 'Alpha Ltd', alloc: 1, status: 'Active', start: '2020-01-01', end: null },
      { role: 'Tester', name: 'Bob Ray', org: 'Alpha Ltd', alloc: 0.5, status: 'Active', start: '2020-01-01', end: ATS.date.add(we, 30) },
      { role: 'Tester', name: 'Cy Dunn', org: 'Beta Corp', alloc: 1, status: 'Active', start: ATS.date.add(we, -20), end: null },
      { role: 'Analyst', name: 'Di Poe', org: 'Gamma Inc', alloc: null, status: 'Active', start: '2020-01-01', end: null },
      { role: 'Tester', name: 'Ed Fox', org: 'Beta Corp', alloc: 1, status: 'Planned', start: ATS.date.add(we, 40), end: null },
    ];
  });
  await page.locator('.nav-item[data-view="monthly"]').click();
  await page.evaluate(() => ATS.emit('data'));
  await page.locator('.sx-rail button, .sx-rail a, .sx-rail li', { hasText: 'Resource Position' }).first().click();
  const rows = page.locator('[id$="rs-tbl"] tbody tr'), count = page.locator('[id$="rs-count"]');
  await expect(rows).toHaveCount(5);
  await expect(count).toContainText('Showing 5 of 5');
  await page.locator('[data-rs="org"][data-v="Alpha Ltd"]').click();
  await expect(rows).toHaveCount(2);
  await page.locator('[data-rs="org"][data-v="Beta Corp"]').click();                // several organisations at once
  await expect(rows).toHaveCount(4);
  await page.locator('[data-rs="status"][data-v="Planned"]').click();
  await expect(rows).toHaveCount(1); await expect(rows.first()).toContainText('Ed Fox');
  await page.locator('[data-rs-clear]').click();
  await expect(rows).toHaveCount(5);
  await page.selectOption('[data-rs-sel="role"]', 'Tester'); await expect(rows).toHaveCount(3);
  await page.selectOption('[data-rs-sel="alloc"]', 'part'); await expect(rows).toHaveCount(1); await expect(rows.first()).toContainText('Bob Ray');
  await page.locator('[data-rs-clear]').click();
  await page.selectOption('[data-rs-sel="alloc"]', 'none'); await expect(rows).toHaveCount(1); await expect(rows.first()).toContainText('Di Poe');
  await page.locator('[data-rs-clear]').click();
  await page.selectOption('[data-rs-sel="timing"]', 'joined'); await expect(rows).toHaveCount(1); await expect(rows.first()).toContainText('Cy Dunn');
  await page.selectOption('[data-rs-sel="timing"]', 'ending'); await expect(rows).toHaveCount(1); await expect(rows.first()).toContainText('Bob Ray');
  await page.selectOption('[data-rs-sel="timing"]', 'starting'); await expect(rows).toHaveCount(1); await expect(rows.first()).toContainText('Ed Fox');
  await page.locator('[data-rs-clear]').click();
  await page.fill('[data-rs-q]', 'gamma'); await expect(rows).toHaveCount(1); await expect(rows.first()).toContainText('Di Poe');
  await page.fill('[data-rs-q]', 'nobody'); await expect(rows.first()).toContainText('No data'); await expect(count).toContainText('Showing 0 of 5');
  await page.locator('[data-rs-clear]').click();
  await expect(rows).toHaveCount(5);
  expect(errors).toEqual([]);
});

test('Readiness page: the Notes column has its own line per topic and Excel line breaks are kept', async ({ page }) => {
  const errors = await openApp(page);
  await page.evaluate(() => {
    const name = ATS.portfolioNames()[0]; ATS.setPortfolio(name);
    ATS.store.portfolios[name].kpi.readiness.forEach((last) => {                       // every row, so the one shown for the period is covered
      last.notes = 'Note line one\nNote line two <b>not bold</b>';
      last.areas.resources.note = 'Resource line one\nResource line two';
      last.roadToGreen = 'Step 1\nStep 2';
    });
  });
  await page.locator('.nav-item[data-view="monthly"]').click();
  await page.evaluate(() => ATS.emit('data'));
  await page.locator('.sx-rail button, .sx-rail a, .sx-rail li', { hasText: 'SIT Readiness' }).first().click();
  const notes = page.locator('.rd-notes').first();
  await expect(notes).toContainText('Notes');
  await expect(notes.locator('br')).toHaveCount(1);
  await expect(notes).toContainText('<b>not bold</b>');                               // shown as text, not interpreted
  await expect(page.locator('.rd-line', { hasText: 'Resources' }).first().locator('br')).toHaveCount(1);
  await expect(page.locator('.rd-green').first().locator('br')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('line breaks typed in an Excel cell are kept in every table, not just Readiness (RAID, lessons, commentary)', async ({ page }) => {
  const errors = await openApp(page);
  await page.evaluate(() => {
    const name = ATS.portfolioNames().find((n) => ATS.store.portfolios[n].raid && ATS.store.portfolios[n].raid.risks.length); ATS.setPortfolio(name);
    const p = ATS.store.portfolios[name];
    p.raid.risks.forEach((r) => { r.title = 'Risk line one\nRisk line two'; r.mitigation = 'Mitigate A\nMitigate B'; });
    p.kpi.lessons.forEach((l) => { l.lesson = 'Lesson one\nLesson two'; l.action = 'Do this\nthen that'; });
  });
  await page.locator('.nav-item[data-view="monthly"]').click();
  await page.evaluate(() => ATS.emit('data'));
  await page.locator('.sx-rail button, .sx-rail a, .sx-rail li', { hasText: 'Risks' }).first().click();
  expect(await page.locator('.sx-stage td.sx-wrap br, #view-monthly td.sx-wrap br').count()).toBeGreaterThan(1);
  await page.locator('.sx-rail button, .sx-rail a, .sx-rail li', { hasText: 'Lessons Learned' }).first().click();
  expect(await page.locator('#view-monthly td.sx-wrap br').count()).toBeGreaterThan(1);
  expect(errors).toEqual([]);
});

for (const [view, noun, many] of [['weekly', 'week', 'Weeks'], ['monthly', 'month', 'month']]) {
  test(`${view} report: tick several ${noun}s in the dropdown and the page shows them combined`, async ({ page }) => {
    const errors = await openApp(page);
    await page.locator(`.nav-item[data-view="${view}"]`).click();
    const root = page.locator(`#view-${view}`), btn = root.locator('.ms-btn'), boxes = root.locator('.ms-list input[type="checkbox"]');
    await expect(btn).not.toContainText('selected');
    const heading = root.locator('.sx-head h2');
    const single = await heading.innerText();
    await btn.click();
    await expect(root.locator('.ms-pop')).toBeVisible();
    expect(await boxes.count()).toBeGreaterThan(2);
    await expect(root.locator('.ms-list input:checked')).toHaveCount(1);                // one pick by default
    const first = boxes.first();
    await root.locator('.ms-quick button[data-q="latest"]').click();                   // start from the newest
    await expect(first).toBeChecked();
    await boxes.nth(1).check();                                                         // tick the one before it
    await expect(btn).toContainText('2 ' + noun + 's selected');
    await expect(root.locator('.ms-pop')).toBeVisible();                                // the list stays open while ticking
    await expect(heading).not.toHaveText(single);
    await expect(root.locator('.sx-sub')).toContainText('combined data');
    await expect(boxes.nth(1)).toBeChecked();
    // the page really is the combined period
    // never an empty selection: unticking the last pick puts the tick back
    await root.locator('.ms-quick button[data-q="latest"]').click();
    await expect(btn).not.toContainText('selected');
    await boxes.first().click();
    await expect(boxes.first()).toBeChecked();
    // quick picks
    await root.locator('.ms-quick button[data-q="last3"]').click();
    await expect(btn).toContainText('3 ' + noun + 's selected');
    // closing: click outside
    await heading.click();
    await expect(root.locator('.ms-pop')).toBeHidden();
    // previous moves the whole selection one step back
    const before = await heading.innerText();
    await root.locator('.sx-controls button[title^="Previous"]').click();
    await expect(heading).not.toHaveText(before);
    await expect(btn).toContainText('3 ' + noun + 's selected');
    expect(errors).toEqual([]);
  });
}

test('Test Execution Progress: Execution % column replaces Designed, and the Updates section lists the Updates sheet', async ({ page }) => {
  const errors = await openApp(page);
  const we = await page.evaluate(() => {
    const name = ATS.portfolioNames()[0]; ATS.setPortfolio(name);
    const data = ATS.store.portfolios[name].kpi, weeks = ATS.kpi.weeks(data), a = weeks[weeks.length - 2], b = weeks[weeks.length - 1];
    data.updates = [
      { row: 6, weekEnding: a, kpi: 'Test Execution Progress', text: 'Earlier point\nwith a second line', owner: 'Alex' },
      { row: 7, weekEnding: b, kpi: 'Test Execution Progress', text: 'Latest point <b>x</b>', owner: '' },
      { row: 8, weekEnding: b, kpi: 'Defect Aging', text: 'Belongs to another KPI', owner: '' },
    ];
    return [a, b];
  });
  await page.locator('.nav-item[data-view="weekly"]').click();
  await page.evaluate(() => ATS.emit('data'));
  await page.locator('#view-weekly .sx-rail button', { hasText: 'Test Execution' }).first().click();
  const stage = page.locator('#view-weekly .sx-stage');
  const heads = await stage.locator('table.data-table thead th').allInnerTexts();
  expect(heads.map((h) => h.trim().toLowerCase())).toContain('execution %');
  expect(heads.map((h) => h.trim().toLowerCase())).not.toContain('designed');
  expect(heads.map((h) => h.trim().toLowerCase())).not.toContain('% executed');
  const up = stage.locator('.sx-panel.up');
  await expect(up).toContainText('Updates'); await expect(up).toContainText('From Excel');
  await expect(up.locator('li')).toHaveCount(1);                                        // newest week selected: only its point
  await expect(up).toContainText('Latest point <b>x</b>');                              // text, not markup
  await expect(up).not.toContainText('Belongs to another KPI');
  // tick the week before: both points, oldest first, with its line break kept
  await page.locator('#view-weekly .ms-btn').click();
  await page.locator('#view-weekly .ms-list input[type="checkbox"]').nth(1).check();
  await expect(up.locator('li')).toHaveCount(2);
  await expect(up.locator('li').first()).toContainText('Earlier point');
  await expect(up.locator('li').first().locator('br')).toHaveCount(1);
  await expect(up.locator('li').first()).toContainText('Alex');
  // another KPI without updates shows no Updates panel; this one with none says how to add them
  await page.evaluate(() => { const n = ATS.portfolioNames()[0]; ATS.store.portfolios[n].kpi.updates = []; ATS.emit('data'); });
  await page.locator('#view-weekly .sx-rail button', { hasText: 'Test Execution' }).first().click();
  await expect(page.locator('#view-weekly .sx-panel.up')).toContainText('Add rows to the Updates sheet');
  expect(we.length).toBe(2);
  expect(errors).toEqual([]);
});

test('POAP: every filter (activity type, topic, pillar, status, RAG and the flow filters) is a multi-select checkbox list that combines', async ({ page }) => {
  const errors = await openApp(page);
  await page.evaluate(() => ATS.setPortfolio('Self Assessment'));
  await page.locator('.nav-item[data-view="poap"]').click();
  const info = page.locator('.poap-finfo'), filters = page.locator('.poap-filters');
  await expect(info).toContainText('activities');
  const count = async () => +(await info.locator('b').innerText());
  const total = await count();
  const pick = (label) => filters.locator('.poap-f', { hasText: label }).locator('.ms');
  const type = pick('Activity type'), topic = pick('Topic');
  await expect(type.locator('.ms-btn')).toContainText('All types'); await expect(topic.locator('.ms-btn')).toContainText('All topics');
  // one type
  await type.locator('.ms-btn').click();
  await expect(type.locator('.ms-pop')).toBeVisible();
  const boxes = type.locator('.ms-list input');
  expect(await boxes.count()).toBeGreaterThan(2);
  // the open list is on top of the roadmap and its sticky headers: every point of it is hit by the list, nothing is painted over it
  await page.evaluate(() => window.scrollTo(0, 260));
  const covered = await page.evaluate(() => { const r = document.querySelector('.poap-f .ms-pop:not([hidden])').getBoundingClientRect(), bad = []; for (let y = r.top + 6; y < Math.min(r.bottom - 4, innerHeight - 2); y += 12) { const e = document.elementFromPoint(r.left + r.width / 2, y); if (!e || !e.closest('.ms-pop')) bad.push(Math.round(y)); } return bad; });
  expect(covered).toEqual([]);
  await boxes.nth(0).check(); const a = await count();
  await expect(type.locator('.ms-btn')).not.toContainText('All types');
  expect(a).toBeGreaterThan(0); expect(a).toBeLessThan(total);
  // a second type: the two add up
  await boxes.nth(1).check(); const ab = await count();
  await boxes.nth(0).uncheck(); const b = await count();
  expect(ab).toBe(a + b);
  await expect(type.locator('.ms-btn')).toContainText(await boxes.nth(1).evaluate((e) => e.value));
  await boxes.nth(0).check();
  await expect(type.locator('.ms-btn')).toContainText('2 selected');
  // topics: pick one (the list stays open while ticking); filters combine with the type
  await topic.locator('.ms-btn').click();
  await expect(type.locator('.ms-pop')).toBeHidden();                                   // opening another list closes this one
  const tb = topic.locator('.ms-list input');
  expect(await tb.count()).toBeGreaterThan(2);
  await tb.nth(0).check(); const t1 = await count();
  expect(t1).toBeLessThanOrEqual(ab);
  await tb.nth(1).check(); const t12 = await count();
  expect(t12).toBeGreaterThanOrEqual(t1);
  await expect(topic.locator('.ms-btn')).toContainText('2 selected');
  // Clear inside the list, then Reset for everything
  await topic.locator('.ms-quick button', { hasText: 'Clear' }).click();
  expect(await count()).toBe(ab);
  await page.locator('.poap-top').click();                                              // click outside closes the list
  await expect(topic.locator('.ms-pop')).toBeHidden();
  await filters.locator('button', { hasText: 'Reset' }).click();
  expect(await count()).toBe(total);
  await expect(type.locator('.ms-btn')).toContainText('All types');
  expect(await page.evaluate(() => JSON.stringify(ATS.poap.getFilters().filters))).toBe('{"pillar":[],"type":[],"topics":[],"status":[],"rag":[],"q":""}');
  // the other filters are the same kind of list: pillar, status and RAG add up too
  for (const label of ['Pillar', 'Status', 'RAG']) {
    const ctl = pick(label);
    await ctl.locator('.ms-btn').click();
    await expect(ctl.locator('.ms-pop')).toBeVisible();
    const cbs = ctl.locator('.ms-list input'), n = await cbs.count();
    if (n < 2) { await page.locator('.poap-top').click(); continue; }
    await cbs.nth(0).check(); const c0 = await count();
    await cbs.nth(0).uncheck(); await cbs.nth(1).check(); const c1 = await count();
    await cbs.nth(0).check(); const both = await count();
    expect(both).toBeGreaterThanOrEqual(Math.max(c0, c1)); expect(both).toBeLessThanOrEqual(total);
    await expect(ctl.locator('.ms-btn')).toContainText('2 selected');
    await ctl.locator('.ms-quick button', { hasText: 'Clear' }).click();
    expect(await count()).toBe(total);
    await page.locator('.poap-top').click();
    await expect(ctl.locator('.ms-pop')).toBeHidden();
  }
  // the status chips at the top toggle that status in and out of the same list
  const done = page.locator('.poap-kpi.k-done');
  await done.click(); expect(await page.evaluate(() => ATS.poap.getFilters().filters.status)).toEqual(['Complete']);
  await page.locator('.poap-kpi.k-prog').click(); expect((await page.evaluate(() => ATS.poap.getFilters().filters.status)).sort()).toEqual(['Complete', 'In Progress']);
  await page.locator('.poap-kpi.k-done').click(); expect(await page.evaluate(() => ATS.poap.getFilters().filters.status)).toEqual(['In Progress']);
  await filters.locator('button', { hasText: 'Reset' }).click();
  // the API takes one name or a list, and the legend under the roadmap toggles types in and out of the same selection
  const names = await type.locator('.ms-list input').evaluateAll((els) => els.map((e) => e.value));
  const getType = () => page.evaluate(() => ATS.poap.getFilters().filters.type);
  await page.evaluate((n) => ATS.poap.setFilter({ type: [n[0], n[1]] }), names); expect(await getType()).toEqual([names[0], names[1]]);
  await page.evaluate((n) => ATS.poap.setFilter({ type: n[2] }), names); expect(await getType()).toEqual([names[2]]);
  await page.evaluate(() => ATS.poap.setFilter({ type: '' })); expect(await getType()).toEqual([]);
  await page.locator('.poap-vsw button', { hasText: 'Roadmap' }).click();
  const leg = page.locator('.poap-leg-i[data-type]');
  if (await leg.count() > 1) {
    const n0 = await leg.nth(0).getAttribute('data-type'), n1 = await leg.nth(1).getAttribute('data-type');
    await leg.nth(0).click(); expect(await getType()).toEqual([n0]);
    await page.locator('.poap-leg-i[data-type]').nth(1).click(); expect((await getType()).sort()).toEqual([n0, n1].sort());
    await page.locator('.poap-leg-i[data-type]').nth(0).click(); expect(await getType()).toEqual([n1]);
  }
  // Integration Flows has its own lists (topic, status, result) of the same kind
  await page.locator('.poap-vsw button', { hasText: 'Integration Flows' }).click();
  const fcount = async () => +(await info.locator('b').innerText());
  await expect(info).toContainText('flows');
  const ftotal = await fcount();
  const fpick = (label) => page.locator('.poap-pp-tb .poap-f', { hasText: label });
  for (const label of ['Topic', 'Status']) {
    const ctl = fpick(label);
    await ctl.locator('.ms-btn').click();
    await expect(ctl.locator('.ms-pop')).toBeVisible();
    const cbs = ctl.locator('.ms-list input');
    if (await cbs.count() < 2) { await page.locator('.poap-top').click(); continue; }
    await cbs.nth(0).check(); const f0 = await fcount();
    await cbs.nth(0).uncheck(); await cbs.nth(1).check(); const f1 = await fcount();
    await cbs.nth(0).check(); const fb = await fcount();
    expect(fb).toBe(f0 + f1);                                                           // flows have one topic / one status each, so two picks add up
    expect(fb).toBeLessThanOrEqual(ftotal);
    await page.locator('.poap-top').click();
  }
  await page.locator('.poap-pp-tb button', { hasText: 'Clear flow filters' }).click();
  expect(await fcount()).toBe(ftotal);
  expect(await page.evaluate(() => JSON.stringify(ATS.poap.getFilters().p2p))).toBe('{"topic":[],"status":[],"result":[],"sys":[]}');
  expect(errors).toEqual([]);
});

test('theme: the dark / light toggle flips the whole app, persists across reloads, and charts still render', async ({ page }) => {
  const errors = await openApp(page);
  // WCAG contrast of sampled text against the effective background behind it (alpha composited up the ancestor chain)
  const contrastSamples = () => page.evaluate(() => {
    const parse = (s) => { const m = String(s).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map((x) => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const over = (fg, bg) => ({ r: fg.a * fg.r + (1 - fg.a) * bg.r, g: fg.a * fg.g + (1 - fg.a) * bg.g, b: fg.a * fg.b + (1 - fg.a) * bg.b, a: 1 });
    const effBg = (el) => { let bg = parse(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 }; const chain = []; for (let n = el; n; n = n.parentElement) chain.unshift(n); for (const n of chain) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) bg = over(c, bg); } return bg; };
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const ratio = (el) => { const fg = parse(getComputedStyle(el).color); if (!fg) return null; const l1 = lum(fg), l2 = lum(effBg(el)); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    const out = {};
    const grab = (name, sel) => { const el = document.querySelector(sel); if (el) out[name] = ratio(el); };
    grab('topbar title', '#topbar h1');
    grab('topbar crumb', '#topbar .crumb');
    grab('portfolio select', '#portfolio-select');
    grab('toggle active', '.toggle-pill button.active');
    ['hi', 'co', 'ac', 'ex', 'up'].forEach((k) => { grab('panel ' + k + ' heading', '#view-weekly .sx-panel.' + k + ' h5'); grab('panel ' + k + ' text', '#view-weekly .sx-panel.' + k + ' p, #view-weekly .sx-panel.' + k + ' li'); });
    return out;
  });
  const expectContrast = (samples, label) => {
    expect(samples['topbar title'], label + ': topbar title must be sampled').toBeGreaterThanOrEqual(4.5);
    expect(Object.keys(samples).filter((k) => k.startsWith('panel ')).length, label + ': at least one KPI panel must be sampled').toBeGreaterThan(0);
    for (const [name, r] of Object.entries(samples)) expect(r, label + ': ' + name + ' contrast').toBeGreaterThanOrEqual(4.5);
  };
  // headless Chromium defaults to light; no explicit theme yet
  expect(await page.evaluate(() => ATS.theme.effective())).toBe('light');
  const bgLight = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  // a KPI page with narrative panels, sampled in light first
  await page.locator('.nav-item[data-view="weekly"]').click();
  await page.locator('#view-weekly .sx-rail button', { hasText: 'Test Execution' }).first().click();
  await page.locator('#view-weekly .sx-panel').first().waitFor();
  expectContrast(await contrastSamples(), 'light');
  // toggle to dark from the sidebar
  await page.locator('#btn-theme').click();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  await expect(page.locator('#theme-label')).toHaveText('Dark mode');   // #39: the label names the current mode (was the target, pre-cycle)
  const bgDark = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(bgDark).not.toBe(bgLight);
  // a card surface is dark, not white
  const card = await page.evaluate(() => { const el = document.querySelector('.card, .sx-slide'); return el ? getComputedStyle(el).backgroundColor : ''; });
  expect(card).not.toBe('rgb(255, 255, 255)');
  // the same surfaces meet WCAG AA contrast in dark, and charts still draw
  expectContrast(await contrastSamples(), 'dark');
  expect(await page.locator('#view-weekly canvas').count()).toBeGreaterThan(0);
  // persists across a reload (applied before first paint)
  await page.reload();
  await page.waitForSelector('.nav-item');
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  // toggle back to light
  await page.locator('#btn-theme').click();
  expect(await page.evaluate(() => ATS.theme.effective())).toBe('light');
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('light');
  expect(errors).toEqual([]);
});

test('theme: contrast sampling covers POAP, the Test Management health map, RAG letters, table headers and small text in both themes', async ({ page }) => {
  test.setTimeout(240 * 1000);
  const errors = await openApp(page);
  // Same WCAG sampler as the theme test above, extended: every match of a selector is sampled and the
  // worst (lowest) ratio wins; a CSS gradient behind the text is sampled stop by stop.
  const sampleAll = (sel) => page.evaluate((s) => {
    const parse = (str) => { const m = String(str).match(/rgba?\(([^)]+)\)/); if (!m) return null; const p = m[1].split(',').map((x) => parseFloat(x)); return { r: p[0], g: p[1], b: p[2], a: p.length > 3 ? p[3] : 1 }; };
    const over = (fg, bg) => ({ r: fg.a * fg.r + (1 - fg.a) * bg.r, g: fg.a * fg.g + (1 - fg.a) * bg.g, b: fg.a * fg.b + (1 - fg.a) * bg.b, a: 1 });
    const effBg = (el) => { let bg = parse(getComputedStyle(document.body).backgroundColor) || { r: 255, g: 255, b: 255, a: 1 }; const chain = []; for (let n = el; n; n = n.parentElement) chain.unshift(n); for (const n of chain) { const c = parse(getComputedStyle(n).backgroundColor); if (c && c.a > 0) bg = over(c, bg); } return bg; };
    const lum = (c) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
    const vs = (fg, bg) => { const l1 = lum(fg), l2 = lum(bg); return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05); };
    const ratio = (el) => {
      const cs = getComputedStyle(el), fg = parse(cs.color); if (!fg) return null;
      const stops = (cs.backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(parse).filter((c) => c && c.a > 0);
      if (stops.length) return Math.min(...stops.map((c) => vs(fg, c)));
      // an ancestor's gradient (e.g. the navy scorecard hero) is the real backdrop for text inside it
      for (let n = el.parentElement; n; n = n.parentElement) {
        const g = (getComputedStyle(n).backgroundImage.match(/rgba?\([^)]+\)/g) || []).map(parse).filter((c) => c && c.a > 0);
        if (g.length) return Math.min(...g.map((c) => vs(fg, c)));
      }
      return vs(fg, effBg(el));
    };
    const out = [];
    document.querySelectorAll(s).forEach((el) => { const r = ratio(el); if (r != null) out.push(r); });
    return out;
  }, sel);
  const collect = async () => {
    const out = {};
    const grab = async (name, sel) => { const r = await sampleAll(sel); if (r.length) out[name] = Math.min(...r); };
    await go(page, 'programme', 'Programme Overview');
    await grab('RAG letters (programme heat map)', '#view-programme .sx-cellrag');
    await grab('primary button', '#pg-pptx');
    await go(page, 'monthly', 'Monthly Council');
    await grab('section eyebrow', '#view-monthly .sx-eyebrow');
    await grab('rail heading', '#view-monthly .sx-rail h6');
    await grab('rail counter', '#view-monthly .sx-rail .sx-n');
    await page.locator('#view-monthly .sx-rail button', { hasText: 'Test Milestone Delivery' }).first().click();
    await page.locator('#view-monthly table.data-table thead th').first().waitFor();
    await grab('data-table header', '#view-monthly table.data-table thead th');
    await grab('RAG badge', '#view-monthly .sx-rag-badge .big');
    await page.evaluate(() => ATS.setPortfolio('Self Assessment'));
    await go(page, 'poap', 'POAP — Plan on a Page');
    await grab('POAP programme title', '.poap-prog');
    await grab('POAP KPI numbers', '.poap-kpi b');
    await grab('POAP KPI labels', '.poap-kpi > span');
    await page.locator('.poap-kpi.k-done').click();
    await grab('POAP selected KPI number', '.poap-kpi.on b');
    await grab('POAP selected KPI label', '.poap-kpi.on > span');
    await go(page, 'tests', 'Test Management');
    await page.locator('.tm-tile2').first().waitFor();
    await grab('health-map tile names', '.tm-tile2 b');
    await grab('health-map tile stats', '.tm-tile2 span');
    return out;
  };
  const required = ['RAG letters (programme heat map)', 'POAP programme title', 'POAP KPI numbers', 'health-map tile names', 'health-map tile stats'];
  const expectAll = (samples, label) => {
    for (const k of required) expect(samples[k], label + ': ' + k + ' must be sampled').toBeGreaterThanOrEqual(4.5);
    for (const [name, r] of Object.entries(samples)) expect(r, label + ': ' + name + ' contrast').toBeGreaterThanOrEqual(4.5);
  };
  expect(await page.evaluate(() => ATS.theme.effective())).toBe('light');
  expectAll(await collect(), 'light');
  await page.locator('#btn-theme').click();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  expectAll(await collect(), 'dark');
  expect(errors).toEqual([]);
});

test('dev server refuses dotfiles but still serves the app', async ({ request }) => {
  expect((await request.get('/.git/config')).status()).toBe(404);
  expect((await request.get('/assets/.hidden')).status()).toBe(404);
  expect((await request.get('/index.html')).status()).toBe(200);
});

test('Programme Overview: portfolios with defects but no weekly rows show the load prompt instead of crashing', async ({ page }) => {
  const errors = await openApp(page);
  await page.evaluate(() => ATS.portfolioNames().forEach((n) => { ATS.store.portfolios[n].kpi.snapshots = []; }));
  await go(page, 'monthly', 'Monthly Council');
  await go(page, 'programme', 'Programme Overview');
  await expect(page.locator('#view-programme')).toContainText('Load your program data');
  expect(errors).toEqual([]);
});

test('immediate reload right after loading keeps the dataset (the save is durable before the Loaded toast)', async ({ page }) => {
  test.setTimeout(240 * 1000); // two full sample loads (folder + restore) — generous cap for contended runners
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  await useFolderInput(page);
  await page.goto('/index.html');
  await page.waitForSelector('.nav-item');
  await loadSample(page);
  // the load-complete signal: only once this toast is up may a reload be safe
  await expect(page.locator('#ats-toast')).toContainText('Loaded 5 portfolios');
  await page.reload(); // no sleep: the write must already be durable
  await page.waitForSelector('.nav-item');
  await page.waitForFunction(() => window.ATS && ATS.hasData());
  expect(await page.evaluate(() => ATS.portfolioNames())).toEqual(PORTFOLIOS);
  await expect(page.locator('#program-status')).toContainText('ATS_Program_SAMPLE');
  expect(errors).toEqual([]);
});

test('a corrupt persisted shape is cleared with a recovery message, not a blank page', async ({ page }) => {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  await page.goto('/index.html');
  await page.waitForSelector('.nav-item');
  expect(await page.evaluate(() => ATS.hasData())).toBe(false);
  // seed a record whose shape no longer matches what the app writes (order as a string)
  await page.evaluate(async () => {
    const db = await new Promise((res, rej) => { const r = indexedDB.open('ats-handles', 2); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
    await new Promise((res) => { const t = db.transaction('data', 'readwrite'); t.objectStore('data').put({ ver: ATS.VER, portfolios: {}, order: 'x', current: null, meta: { source: 'folder', label: 'Old', files: [] } }, 'program'); t.oncomplete = res; });
  });
  await page.reload();
  await page.waitForSelector('.nav-item');
  expect(await page.evaluate(() => ATS.hasData())).toBe(false);
  await expect(page.locator('#view-programme')).toContainText('Load your program data');
  await expect(page.locator('#program-status')).toContainText('Saved data was damaged and has been cleared');
  // the record is gone, so the next reload is a clean first visit too
  await page.reload();
  await page.waitForSelector('.nav-item');
  expect(await page.evaluate(() => ATS.hasData())).toBe(false);
  await expect(page.locator('#view-programme')).toContainText('Load your program data');
  expect(errors).toEqual([]);
});
