// Keyboard & focus (#34): PR-34a — the help modal traps Tab, the viewer hears Escape from inside the email
// iframe, toasts and viewer changes are announced to screen readers, and a skip link is the first Tab stop.
// PR-34b — every drill-in is a real button operable from the keyboard, and focus is restored (not dropped
// to <body>) by present mode, period stepping and the dashboard editor.
const { test, expect } = require('@playwright/test');
const { useFolderInput, loadSample } = require('../helpers/e2e.js');

async function open(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  // the sandboxed email frame blocks scripts on purpose; Playwright's own injected helper script triggers this message, the page does not
  page.on('console', (m) => { if (m.type() === 'error' && !/Blocked script execution in 'about:srcdoc'/.test(m.text())) errors.push('console.error: ' + m.text()); });
  await useFolderInput(page);
  await page.goto('/index.html');
  await loadSample(page);
  await page.evaluate(() => ATS.setPortfolio('Self Assessment'));
  return errors;
}
const monthlyPage = async (page, id) => {
  await page.locator('.nav-item[data-view="monthly"]').click();
  await page.locator('#m-rail button[data-page="' + id + '"]').click();
};
const focusIn = (page, sel) => page.evaluate((s) => {
  const root = document.querySelector(s);
  return !!(root && document.activeElement && root.contains(document.activeElement));
}, sel);

test('skip link is the first Tab stop and lands focus on the main content', async ({ page }) => {
  await useFolderInput(page);
  await page.goto('/index.html');
  await page.keyboard.press('Tab');
  await expect(page.locator('.skip-link')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('#content')).toBeFocused();
});

test('help modal traps Tab inside the dialog and Escape returns focus to the help button', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="settings"]').click();
  const btn = page.locator('[data-help]').first();
  await expect(btn).toBeVisible();
  await btn.focus();
  await page.keyboard.press('Enter');
  const modal = page.locator('.help-modal-back.open .help-modal');
  await expect(modal).toBeVisible();
  await expect(page.locator('.help-close')).toBeFocused();                    // opening moves focus into the dialog
  for (let i = 0; i < 25; i++) {                                              // far more Tabs than the dialog has stops: focus must wrap, never escape
    await page.keyboard.press('Tab');
    expect(await focusIn(page, '.help-modal')).toBe(true);
  }
  // Shift+Tab from the first focusable wraps to the last
  const wrapped = await page.evaluate(() => {
    const m = document.querySelector('.help-modal');
    const f = Array.from(m.querySelectorAll('button, a[href], input, select, textarea, iframe, [tabindex]'))
      .filter((x) => !x.disabled && x.getAttribute('tabindex') !== '-1' && (x.offsetParent !== null || x.getClientRects().length));
    window.__helpLast = f[f.length - 1];
    f[0].focus();
    return document.activeElement === f[0];
  });
  expect(wrapped).toBe(true);
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => document.activeElement === window.__helpLast)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(page.locator('.help-modal-back.open')).toHaveCount(0);
  await expect(btn).toBeFocused();                                           // focus goes back to the button that opened it
  expect(errors).toEqual([]);
});

test('viewer Escape closes the viewer from inside the email iframe', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'risks');
  await page.locator('#m-stage .att-chip[title*="environment-health.png"]').first().click();
  const viewer = page.locator('#att-viewer.open');
  await viewer.locator('.att-item').nth(1).click();                           // the email
  await expect(viewer.locator('.att-mail-hd h3')).toContainText('Integration environment outage');
  await page.frameLocator('iframe.att-mail-frame').locator('body').click();   // focus now belongs to the frame's document
  await page.keyboard.press('Escape');
  await expect(page.locator('#att-viewer.open')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('viewer Escape from a nested email iframe steps back to the parent email first', async ({ page }) => {
  const errors = await open(page);
  await page.evaluate(() => {
    const inner = { subject: 'Inner message', from: { name: 'B Sender', email: 'b@c.d' }, to: [], cc: [], date: '2026-01-02T00:00:00Z', bodyText: 'inner text', bodyHtml: '<p>inner body</p>', headers: '', attachments: [] };
    const outer = { subject: 'Outer message', from: { name: 'A Sender', email: 'a@b.c' }, to: [], cc: [], date: '2026-01-01T00:00:00Z', bodyText: 'outer text', bodyHtml: '<p>outer body</p>', headers: '',
      attachments: [{ name: 'inner.msg', mime: 'application/vnd.ms-outlook', size: 5, b64: 'AAAA', email: inner }] };
    ATS.att.registry.outer34 = { id: 'outer34', name: 'outer.msg', kind: 'msg', mime: 'application/vnd.ms-outlook', size: 5, b64: 'AAAA', email: outer, owner: 'Test note', sheet: 'Notes', row: 1, portfolio: 'Self Assessment' };
    ATS.att.open(['outer34'], { label: 'Test note' });
  });
  const viewer = page.locator('#att-viewer.open');
  await expect(viewer.locator('.att-mail-hd h3')).toContainText('Outer message');
  await viewer.locator('.att-file button[data-nest]').first().click();
  await expect(viewer.locator('.att-mail-hd h3')).toContainText('Inner message');
  await page.frameLocator('iframe.att-mail-frame').locator('body').click();
  await page.keyboard.press('Escape');
  await expect(viewer.locator('.att-mail-hd h3')).toContainText('Outer message');   // stepped back, not closed
  await page.keyboard.press('Escape');
  await expect(page.locator('#att-viewer.open')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('toasts are announced: errors assertive (role=alert), normal messages polite (role=status)', async ({ page }) => {
  await open(page);
  await page.evaluate(() => ATS.toast('Saved the thing', 'ok'));
  const toast = page.locator('#ats-toast');
  await expect(toast).toHaveAttribute('role', 'status');
  await expect(toast).toHaveAttribute('aria-live', 'polite');
  await expect(toast).toHaveText('Saved the thing');
  await page.evaluate(() => ATS.toast('It broke', 'err'));
  await expect(toast).toHaveAttribute('role', 'alert');
  await expect(toast).toHaveText('It broke');
});

test('viewer announces the current item in a live region as you step through items', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'risks');
  await page.locator('#m-stage .att-chip[title*="environment-health.png"]').first().click();
  const viewer = page.locator('#att-viewer.open');
  const live = viewer.locator('.att-live');
  await expect(live).toHaveAttribute('aria-live', 'polite');
  await expect(live).toHaveText('Item 1 of 2: environment-health.png');
  await page.keyboard.press('ArrowRight');
  await expect(live).toHaveText(/Item 2 of 2: RE: Integration environment outage/);
  await page.keyboard.press('ArrowLeft');
  await expect(live).toHaveText('Item 1 of 2: environment-health.png');
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ #57: sibling re-renders & drill-in landing focus (F6/F7/F9)

test('programme toolbar controls keep focus on their re-rendered equivalent (F6)', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="programme"]').click();
  const week = page.locator('#pg-mode button[data-m="week"]');
  await week.focus();
  await page.keyboard.press('Enter');
  await expect(week).toBeFocused();                                            // mode switch re-renders: focus back on the new Week button
  const month = page.locator('#pg-mode button[data-m="month"]');
  await month.focus();
  await page.keyboard.press('Enter');
  await expect(month).toBeFocused();
  const period = page.locator('#pg-period');
  const before = await period.inputValue();
  await period.focus();
  await page.keyboard.press('ArrowDown');                                      // keyboard-driven change of the period select
  await expect(period).toBeFocused();
  expect(await period.inputValue()).not.toBe(before);
  const cards = page.locator('#pg-tabs button[data-t="cards"]');
  await cards.focus();
  await page.keyboard.press('Enter');
  await expect(cards).toBeFocused();                                           // tab switch re-renders: focus back on the new tab button
  expect(errors).toEqual([]);
});

test('programme compare KPI select and register buttons keep focus (F6)', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="programme"]').click();
  await page.locator('#pg-tabs button[data-t="compare"]').click();
  const kpi = page.locator('#pg-kpi');
  const before = await kpi.inputValue();
  await kpi.focus();
  await page.keyboard.press('ArrowDown');
  await expect(kpi).toBeFocused();
  expect(await kpi.inputValue()).not.toBe(before);
  await page.locator('#pg-tabs button[data-t="registers"]').click();
  const reg = page.locator('#pg-reg button[data-r="defects"]');
  await reg.focus();
  await page.keyboard.press('Enter');
  await expect(reg).toBeFocused();
  expect(errors).toEqual([]);
});

test('council scorecard Tiles/Table toggle keeps focus on the re-rendered toggle (F6)', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'scorecard');
  const table = page.locator('#m-sc-mode button[data-m="table"]');
  await table.focus();
  await page.keyboard.press('Enter');
  await expect(table).toBeFocused();
  const tiles = page.locator('#m-sc-mode button[data-m="tiles"]');
  await tiles.focus();
  await page.keyboard.press('Enter');
  await expect(tiles).toBeFocused();
  expect(errors).toEqual([]);
});

test('council period multi-select keeps the popover open and focus on the re-created checkbox (F6)', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'scorecard');
  const btn = page.locator('#m-period');
  await btn.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-ms .ms-pop')).toBeVisible();
  const box = page.locator('#m-ms .ms-list input[type="checkbox"]:not(:checked)').first();
  const val = await box.getAttribute('value');
  await box.focus();
  await page.keyboard.press('Space');                                          // tick a second period: the popover rebuilds
  await expect(page.locator('#m-ms .ms-pop')).toBeVisible();                   // …but stays open
  await expect(page.locator('#m-ms .ms-list input[type="checkbox"][value="' + val + '"]')).toBeFocused();
  const quick = page.locator('#m-ms [data-q="last3"]');
  await quick.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-ms .ms-pop')).toBeVisible();
  await expect(quick).toBeFocused();                                           // quick buttons share the path: focus back on the re-created button
  expect(errors).toEqual([]);
});

test('council drill-ins land focus on the target page rail button (F7)', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'scorecard');
  const tile = page.locator('.sx-tile[data-kpi]').first();
  const kpiKey = await tile.getAttribute('data-kpi');
  await tile.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-rail button[data-page="' + kpiKey + '"]')).toBeFocused();
  await monthlyPage(page, 'history');
  const name = page.locator('#m-stage td.topic button[data-kpi]').first();
  const histKey = await name.getAttribute('data-kpi');
  await name.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-rail button[data-page="' + histKey + '"]')).toBeFocused();
  expect(errors).toEqual([]);
});

test('programme drill-ins land focus on the new section nav item (F7)', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="programme"]').click();
  const dot = page.locator('#pg-body button.sx-cellrag[data-open][data-page="execution"]').first();
  await dot.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.nav-item[data-view="monthly"]')).toBeFocused();  // not <body> in the new section
  await page.locator('.nav-item[data-view="programme"]').click();
  await page.locator('#pg-tabs button[data-t="cards"]').click();
  const card = page.locator('#pg-body .sx-pcard button.pc-name').first();
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.nav-item[data-view="monthly"]')).toBeFocused();
  await page.locator('.nav-item[data-view="programme"]').click();
  await page.locator('#pg-tabs button[data-t="compare"]').click();
  const cmp = page.locator('#pg-body table button[data-open]').first();
  await cmp.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.nav-item[data-view="monthly"]')).toBeFocused();
  expect(errors).toEqual([]);
});

test('tests page controls keep focus on their re-rendered equivalent (F9)', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="tests"]').click();
  await page.evaluate(() => {
    const mk = (key, priority, portfolio) => ({ key, summary: 'Case ' + key, status: 'Passed', bucket: 'passed', priority, topic: 'Topic A', portfolio, automation: 'manual', assignee: 'Tester', updated: '2026-01-01' });
    ATS.tests.setCases([mk('ZZ-1', 'High', 'Self Assessment'), mk('ZZ-2', 'Low', 'Self Assessment'), mk('ZZ-3', 'High', 'Other Portfolio')], { source: 'jira' });
  });
  await page.locator('[data-tab="overview"]').click();                         // re-render so the planted cases show
  const pf = page.locator('#tm-pf');
  await pf.focus();
  await page.keyboard.press('ArrowDown');                                      // All -> first portfolio
  await expect(pf).toBeFocused();
  expect(await pf.inputValue()).not.toBe('All');
  await page.keyboard.press('ArrowUp');                                        // back to All so every case is in scope again
  await expect(pf).toBeFocused();
  const cases = page.locator('[data-tab="cases"]');
  await cases.focus();
  await page.keyboard.press('Enter');
  await expect(cases).toBeFocused();                                           // view tab keeps focus after the re-render
  const prio = page.locator('select[data-f="priority"]');
  await prio.focus();
  await page.keyboard.press('ArrowDown');                                      // "" -> first priority
  await expect(prio).toBeFocused();
  expect(await prio.inputValue()).not.toBe('');
  const overview = page.locator('[data-tab="overview"]');
  await overview.focus();
  await page.keyboard.press('Enter');
  await expect(overview).toBeFocused();
  const mapby = page.locator('[data-mapby="pass"]');
  await mapby.focus();
  await page.keyboard.press('Enter');
  await expect(mapby).toBeFocused();                                           // map-by control keeps focus after the re-render
  expect(errors).toEqual([]);
});

test('tests page board switch keeps focus on the newly active board tab (F9)', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="tests"]').click();
  const boards = page.locator('.tm-board[data-board]');
  const before = await boards.count();
  await page.locator('[data-act="newboard"]').click();
  await page.fill('#ed-name', 'Focus board');
  await page.locator('[data-act="edsave"]').click();
  await expect(boards).toHaveCount(before + 1);
  const other = page.locator('.tm-board[data-board]:not(.active)').first();
  const otherId = await other.getAttribute('data-board');
  await other.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('.tm-board[data-board="' + otherId + '"]')).toBeFocused();
  await expect(page.locator('.tm-board[data-board="' + otherId + '"]')).toHaveClass(/active/);
  expect(errors).toEqual([]);
});

// ------------------------------------------------------------------ PR-34b: drill-ins & focus restore

test('RAG History KPI names are buttons: Enter opens that KPI page', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'history');
  const name = page.locator('#m-stage td.topic button[data-kpi]').first();
  const key = await name.getAttribute('data-kpi');
  await name.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-rail button[data-page="' + key + '"]')).toHaveClass(/active/);
  expect(errors).toEqual([]);
});

test('council rail buttons keep focus when activated with Enter', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'scorecard');
  const target = page.locator('#m-rail button[data-page="history"]');
  await target.focus();
  await page.keyboard.press('Enter');
  await expect(target).toHaveClass(/active/);
  await expect(target).toBeFocused();                                          // the re-render must not drop focus to <body>
  expect(errors).toEqual([]);
});

test('programme heat-map name and KPI dot are buttons: Enter drills into that portfolio KPI page', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="programme"]').click();
  const dot = page.locator('#pg-body button.sx-cellrag[data-open][data-page="execution"]').first();
  await expect(dot).toHaveAttribute('aria-label', await dot.getAttribute('title'));   // screen-reader name is the full "<portfolio> — <KPI>: <position>", not the single letter
  await dot.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-rail button[data-page="execution"]')).toHaveClass(/active/);
  // back to the programme view: the portfolio name in the heat-map is a keyboard control too
  await page.locator('.nav-item[data-view="programme"]').click();
  const name = page.locator('#pg-body td.topic button[data-open]').first();
  await name.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-rail button[data-page="scorecard"]')).toHaveClass(/active/);
  expect(errors).toEqual([]);
});

test('programme portfolio card name is a button: Enter drills in', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="programme"]').click();
  await page.locator('#pg-tabs button[data-t="cards"]').click();
  const name = page.locator('#pg-body .sx-pcard button.pc-name').first();
  await name.focus();
  await page.keyboard.press('Enter');
  await expect(page.locator('#m-rail button[data-page="scorecard"]')).toHaveClass(/active/);
  expect(errors).toEqual([]);
});

test('scorecard summary clamp is a button that toggles aria-expanded from the keyboard', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'scorecard');
  const clamp = page.locator('.sx-hero button.clamp');
  await expect(clamp).toHaveAttribute('aria-expanded', 'false');
  await clamp.focus();
  await page.keyboard.press('Enter');
  await expect(clamp).toHaveAttribute('aria-expanded', 'true');
  await expect(clamp).toHaveClass(/open/);
  await page.keyboard.press('Enter');
  await expect(clamp).toHaveAttribute('aria-expanded', 'false');
  await expect(clamp).not.toHaveClass(/open/);
  expect(errors).toEqual([]);
});

test('present mode keeps focus: entry focuses Exit, Escape returns focus to the Present button', async ({ page }) => {
  const errors = await open(page);
  await page.locator('#btn-present').click();
  await expect(page.locator('#btn-present-exit')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#btn-present')).toBeFocused();
  expect(errors).toEqual([]);
});

test('arrow-key stepping keeps focus on the rail button of the page you land on', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'scorecard');
  await page.locator('#m-rail button[data-page="scorecard"]').focus();
  await page.keyboard.press('ArrowRight');
  const landed = await page.evaluate(() => {
    const a = document.activeElement;
    return a && a.matches('#m-rail button.active') ? a.getAttribute('data-page') : null;
  });
  expect(landed).not.toBe(null);
  expect(landed).not.toBe('scorecard');
  expect(errors).toEqual([]);
});

test('council period prev/next buttons keep focus after the re-render', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'scorecard');
  const prev = page.locator('#m-prev');
  await expect(prev).toBeEnabled();
  await prev.focus();
  await page.keyboard.press('Enter');
  await expect(prev).toBeFocused();
  expect(errors).toEqual([]);
});

test('programme period prev button keeps focus after the re-render', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="programme"]').click();
  const prev = page.locator('#pg-prev');
  await expect(prev).toBeEnabled();
  await prev.focus();
  await page.keyboard.press('Enter');
  await expect(prev).toBeFocused();
  expect(errors).toEqual([]);
});

test('test-case sort headers are buttons and the sorted column carries aria-sort', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="tests"]').click();
  await page.evaluate(() => {
    const mk = (key, priority) => ({ key, summary: 'Case ' + key, status: 'Passed', bucket: 'passed', priority, topic: 'Topic A', portfolio: 'Self Assessment', automation: 'manual', assignee: 'Tester', updated: '2026-01-01' });
    ATS.tests.setCases([mk('ZZ-2', 'Low'), mk('ZZ-1', 'High'), mk('ZZ-3', 'Medium')], { source: 'jira' });
  });
  await page.locator('[data-tab="cases"]').click();
  const firstKey = () => page.locator('.tm-table tbody tr').first().locator('td').first().innerText();
  expect(await firstKey()).toContain('ZZ-1');                                   // default sort: key ascending
  const prio = page.locator('button.tm-sort[data-sort="priority"]');
  await prio.focus();
  await page.keyboard.press('Enter');
  expect(await firstKey()).toContain('ZZ-1');                                   // High < Low < Medium
  await expect(page.locator('.tm-table th[aria-sort="ascending"] button.tm-sort[data-sort="priority"]')).toHaveCount(1);
  await expect(prio).toBeFocused();                                             // the sort re-render hands focus back to the new sort button
  await page.keyboard.press('Enter');
  expect(await firstKey()).toContain('ZZ-3');                                   // descending: Medium first
  await expect(page.locator('.tm-table th[aria-sort="descending"] button.tm-sort[data-sort="priority"]')).toHaveCount(1);
  expect(errors).toEqual([]);
});

test('programme period stepping at the boundary moves focus to the other step button, not <body>', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="programme"]').click();
  const prev = page.locator('#pg-prev');
  await expect(prev).toBeEnabled();
  await prev.focus();
  for (let i = 0; i < 60 && (await prev.isEnabled()); i++) {                    // step back to the first period; focus must never fall to <body>
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(false);
  }
  await expect(prev).toBeDisabled();
  await expect(page.locator('#pg-next')).toBeFocused();                         // the button just used is disabled: focus lands on the opposite step button
  expect(errors).toEqual([]);
});

test('dashboard editor cancel and save return focus to the Edit dashboard button', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="tests"]').click();
  const editBtn = page.locator('#tm-boards [data-act="editboard"]');
  await editBtn.click();
  await expect(page.locator('.tm-editor')).toBeVisible();
  await expect(page.locator('#ed-name')).toBeFocused();                         // opening the editor moves focus into it, like New dashboard does
  await page.locator('[data-act="edcancel"]').click();
  await expect(page.locator('.tm-editor')).toHaveCount(0);
  await expect(editBtn).toBeFocused();
  await editBtn.click();
  await expect(page.locator('.tm-editor')).toBeVisible();
  await page.locator('[data-act="edsave"]').click();
  await expect(page.locator('.tm-editor')).toHaveCount(0);
  await expect(editBtn).toBeFocused();
  expect(errors).toEqual([]);
});

test('dashboard editor delete returns focus to the remaining board tab', async ({ page }) => {
  const errors = await open(page);
  await page.locator('.nav-item[data-view="tests"]').click();
  const boards = page.locator('.tm-board[data-board]');
  const before = await boards.count();
  await page.locator('[data-act="newboard"]').click();
  await page.fill('#ed-name', 'Keyboard board');
  await page.locator('[data-act="edsave"]').click();
  await expect(boards).toHaveCount(before + 1);
  page.on('dialog', (d) => d.accept());
  await page.locator('#tm-boards [data-act="editboard"]').click();
  await expect(page.locator('.tm-editor')).toBeVisible();
  await page.locator('[data-act="eddel"]').click();
  await expect(page.locator('.tm-editor')).toHaveCount(0);
  await expect(boards).toHaveCount(before);
  await expect(page.locator('.tm-board[data-board].active')).toBeFocused();
  expect(errors).toEqual([]);
});
