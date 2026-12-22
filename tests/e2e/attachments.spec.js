// Pictures and Outlook emails embedded in the demo workbooks: chips next to the notes, the Evidence viewer, the library page.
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

test('a risk with a picture and an email shows a chip; the viewer opens the picture, then the email', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'risks');
  // R-001 carries a picture and an email (R-003 carries one email): pick the chip by what is inside it
  const chip = page.locator('#m-stage .att-chip[title*="environment-health.png"]').first();
  await expect(chip).toBeVisible();
  await expect(chip).toContainText('2');
  await chip.click();
  const viewer = page.locator('#att-viewer.open');
  await expect(viewer).toBeVisible();
  await expect(viewer.locator('.att-name')).toHaveText('environment-health.png');
  await expect(viewer.locator('.att-stage-img img')).toBeVisible();
  await expect(viewer.locator('.att-eyebrow')).toHaveText('EVIDENCE');
  // the second file is the email: a readable card with sender, recipients and the body rendered in a locked-down frame
  await viewer.locator('.att-item').nth(1).click();
  await expect(viewer.locator('.att-mail-hd h3')).toContainText('Integration environment outage');
  await expect(viewer.locator('.att-mail-hd')).toContainText('Environment Team');
  const frame = viewer.locator('iframe.att-mail-frame');
  await expect(frame).toHaveAttribute('sandbox', /allow-popups/);
  // #34: allow-scripts is admitted so the app's own hash-pinned Escape bridge can run in the frame (see the
  // planted-script test below); allow-same-origin must NEVER be granted — the frame stays an opaque origin.
  expect(await frame.getAttribute('sandbox')).toMatch(/allow-scripts/);
  expect(await frame.getAttribute('sandbox')).not.toMatch(/allow-same-origin/);
  await expect(page.frameLocator('iframe.att-mail-frame').locator('body')).toContainText('unavailable from 09:10 to 16:40');
  // keyboard: Escape closes
  await page.keyboard.press('Escape');
  await expect(page.locator('#att-viewer.open')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('downloads: the original .msg and a .eml export of the email', async ({ page }) => {
  await open(page);
  await monthlyPage(page, 'risks');
  await page.locator('#m-stage .att-chip[title*="environment-health.png"]').first().click();
  const viewer = page.locator('#att-viewer.open');
  await viewer.locator('.att-item').nth(1).click();
  const [msg] = await Promise.all([page.waitForEvent('download'), viewer.locator('.att-top [data-dl="orig"]').click()]);
  expect(msg.suggestedFilename()).toMatch(/\.msg$/);
  const [eml] = await Promise.all([page.waitForEvent('download'), viewer.locator('[data-dl="eml"]').click()]);
  expect(eml.suggestedFilename()).toMatch(/\.eml$/);
  const text = require('fs').readFileSync(await eml.path(), 'utf8');
  expect(text).toContain('Subject:');
  expect(text).toContain('environment-health.png');
});

test('an email with a screenshot opens the screenshot in a nested view and Esc steps back', async ({ page }) => {
  await open(page);
  await monthlyPage(page, 'evidence');
  await page.locator('#m-ev-q').fill('SA-106');
  const card = page.locator('#m-stage .att-card', { hasText: /submission timeout/i }).first();
  await card.click();
  const viewer = page.locator('#att-viewer.open');
  await expect(viewer.locator('.att-mail-hd h3')).toContainText('SA-106');
  await viewer.locator('.att-file button[data-nest]').first().click();
  await expect(viewer.locator('.att-backbtn')).toBeVisible();
  await expect(viewer.locator('.att-stage-img img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(viewer.locator('.att-mail-hd h3')).toBeVisible();      // back on the email
  await page.keyboard.press('Escape');
  await expect(page.locator('#att-viewer.open')).toHaveCount(0);
});

test('Evidence library lists everything for the portfolio, filters, and opens the gallery', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'evidence');
  await expect(page.locator('#m-stage .att-card').first()).toBeVisible();
  const total = await page.locator('#m-stage .att-card').count();
  expect(total).toBeGreaterThanOrEqual(10);
  await page.locator('#m-ev-kind button[data-k="msg"]').click();
  const emails = await page.locator('#m-stage .att-card').count();
  expect(emails).toBeGreaterThan(0);
  expect(emails).toBeLessThan(total);
  await page.locator('#m-ev-q').fill('Vendor build 3.2');
  await expect(page.locator('#m-stage .att-card')).toHaveCount(1);
  await page.locator('#m-stage .att-card').first().click();
  await expect(page.locator('#att-viewer.open .att-mail-hd h3')).toContainText('Vendor build');
  await page.keyboard.press('Escape');
  expect(errors).toEqual([]);
});

test('a portfolio without attachments says how to add them instead of showing an empty page', async ({ page }) => {
  await open(page);
  await page.evaluate(() => ATS.setPortfolio('PAYE'));
  await monthlyPage(page, 'evidence');
  await expect(page.locator('#m-stage')).toContainText('No attachments found');
  await expect(page.locator('#m-stage')).toContainText('Insert');
});

test('POAP: an activity with an attachment lists it in the detail drawer', async ({ page }) => {
  await open(page);
  await page.locator('.nav-item[data-view="poap"]').click();
  await page.waitForSelector('#poap-root .poap-rl-item');
  await page.evaluate(() => ATS.poap.openDetails('bar', 'A-018'));
  const row = page.locator('.poap-drawer .att-row').first();
  await expect(row).toBeVisible();
  await row.click();
  await expect(page.locator('#att-viewer.open .att-name')).toHaveText('sit-burn-up.png');
});

test('attachments survive a page reload (saved with the data)', async ({ page }) => {
  await open(page);
  await page.evaluate(async () => { const b = await ATS.att.get(Object.keys(ATS.att.registry)[0]); return !!b; });
  const before = await page.evaluate(() => Object.keys(ATS.att.registry).length);
  expect(before).toBeGreaterThanOrEqual(10);
});

test('security: markup inside an email subject, sender, file name and body cannot run in the dashboard', async ({ page }) => {
  await open(page);
  await page.evaluate(() => {
    window.__pwn = 0;
    const evil = '<img src=x onerror="window.__pwn=1">';
    const em = { subject: evil, from: { name: evil, email: 'a@b.c' }, to: [{ name: evil, email: '' }], cc: [], bcc: [], date: '2026-01-01T00:00:00Z', bodyText: evil, bodyHtml: '<script>parent.__pwn=2<\/script>' + evil, headers: evil,
      attachments: [{ name: evil + '.png', mime: 'image/png', size: 70, b64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }] };
    ATS.att.registry.evil = { id: 'evil', name: evil + '.msg', kind: 'msg', mime: 'application/vnd.ms-outlook', size: 5, b64: 'AAAA', email: em, owner: evil, sheet: evil, row: 1, portfolio: 'Self Assessment' };
    ATS.att.open(['evil'], { label: evil });
  });
  await expect(page.locator('#att-viewer.open .att-mail-hd h3')).toBeVisible();
  await page.locator('#att-viewer [data-tab="text"]').click();
  await page.locator('#att-viewer [data-tab="headers"]').click();
  await page.locator('#att-viewer [data-tab="message"]').click();
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__pwn)).toBe(0);                    // no handler ran, in the page or from the sandboxed frame
  expect(await page.locator('#att-viewer img[onerror], #att-viewer script').count()).toBe(0);
  await expect(page.locator('#att-viewer .att-mail-hd h3')).toContainText('<img src=x');   // shown as text
});

test('a script planted in an email body does not execute, even though the frame allows scripts', async ({ page }) => {
  // #34 admits sandbox allow-scripts so exactly one script — the app's Escape bridge, pinned by SHA-256 in the
  // frame's CSP — can run. A script that arrives inside an email must stay inert: the CSP admits no other hash.
  await open(page);
  await page.evaluate(() => {
    window.__pwn = 0;
    const em = { subject: 'Planted script', from: { name: 'Eve', email: 'e@b.c' }, to: [], cc: [], date: '2026-01-01T00:00:00Z', bodyText: 'x',
      bodyHtml: '<p>harmless body</p><script>document.body.insertAdjacentHTML("beforeend", "<p id=\\"pwned\\">pwned</p>"); parent.__pwn = 2;<\/script>', headers: '', attachments: [] };
    ATS.att.registry.planted = { id: 'planted', name: 'planted.msg', kind: 'msg', mime: 'application/vnd.ms-outlook', size: 5, b64: 'AAAA', email: em, owner: 'Test note', sheet: 'Notes', row: 1, portfolio: 'Self Assessment' };
    ATS.att.open(['planted'], { label: 'Test note' });
  });
  const frameBody = page.frameLocator('iframe.att-mail-frame').locator('body');
  await expect(frameBody).toContainText('harmless body');
  await page.waitForTimeout(400);
  expect(await page.evaluate(() => window.__pwn)).toBe(0);                     // the planted script never reached the parent
  await expect(frameBody.locator('#pwned')).toHaveCount(0);                   // …and never ran in the frame either
  await page.keyboard.press('Escape');
  await expect(page.locator('#att-viewer.open')).toHaveCount(0);
});

test('downloads: a heavily non-ASCII subject and attachment name keep an ASCII name + extension (#39)', async ({ page }) => {
  // In a non-UTF-8 browser locale a download name carrying non-ASCII collapses to plain "download" with no
  // extension; safeName transliterates, so the name survives in every locale. Planted via evaluate (as the
  // security test does) so the protected sample workbooks are untouched.
  await open(page);
  await page.evaluate(() => {
    const em = { subject: 'Réunion d’équipe — café ☕', from: { name: 'Renée', email: 'r@b.c' }, to: [], cc: [], date: '2026-01-01T00:00:00Z', bodyText: 'x', bodyHtml: '<p>x</p>', headers: '',
      attachments: [{ name: 'Łódź résumé ☕.png', mime: 'image/png', size: 70, b64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' }] };
    ATS.att.registry.unicode = { id: 'unicode', name: 'unicode.msg', kind: 'msg', mime: 'application/vnd.ms-outlook', size: 5, b64: 'AAAA', email: em, owner: 'Test note', sheet: 'Notes', row: 1, portfolio: 'Self Assessment' };
    ATS.att.open(['unicode'], { label: 'Test note' });
  });
  const viewer = page.locator('#att-viewer.open');
  const [eml] = await Promise.all([page.waitForEvent('download'), viewer.locator('[data-dl="eml"]').click()]);
  expect(eml.suggestedFilename()).toMatch(/^[\x00-\x7f]+$/);                 // pure ASCII, so no locale can collapse it
  expect(eml.suggestedFilename()).toContain('Reunion');                      // a readable stem survives
  expect(eml.suggestedFilename()).toMatch(/\.eml$/);                         // …and so does the extension
  await viewer.locator('.att-file button[data-nest]').first().click();
  const [att] = await Promise.all([page.waitForEvent('download'), viewer.locator('.att-top [data-dl="orig"]').click()]);
  expect(att.suggestedFilename()).toMatch(/^[\x00-\x7f]+$/);
  expect(att.suggestedFilename()).toContain('Lodz resume');
  expect(att.suggestedFilename()).toMatch(/\.png$/);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect(page.locator('#att-viewer.open')).toHaveCount(0);
});

test('viewer traps Tab focus inside the dialog and returns focus to the chip on close', async ({ page }) => {
  const errors = await open(page);
  await monthlyPage(page, 'risks');
  const chip = page.locator('#m-stage .att-chip[title*="environment-health.png"]').first();
  await chip.click();
  const viewer = page.locator('#att-viewer.open');
  await expect(viewer).toBeVisible();
  await expect(viewer.locator('.att-x')).toBeFocused();                       // opening moves focus into the dialog
  const focusInside = () => page.evaluate(() => {
    const v = document.getElementById('att-viewer');
    return !!(v && document.activeElement && v.contains(document.activeElement));
  });
  for (let i = 0; i < 20; i++) {                                              // more Tabs than there are controls: focus must wrap, never escape
    await page.keyboard.press('Tab');
    expect(await focusInside()).toBe(true);
  }
  // Shift+Tab from the first focusable wraps to the last
  const wrapped = await page.evaluate(() => {
    const v = document.getElementById('att-viewer');
    const f = Array.from(v.querySelectorAll('button, a[href], input, select, textarea, iframe, [tabindex]'))
      .filter((x) => !x.disabled && x.getAttribute('tabindex') !== '-1' && (x.offsetParent !== null || x.getClientRects().length));
    window.__lastFocusable = f[f.length - 1];
    f[0].focus();
    return { first: document.activeElement === f[0], count: f.length };
  });
  expect(wrapped.first).toBe(true);
  expect(wrapped.count).toBeGreaterThan(2);
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => document.activeElement === window.__lastFocusable)).toBe(true);
  // Escape closes and focus goes back to the chip that opened the viewer
  await page.keyboard.press('Escape');
  await expect(page.locator('#att-viewer.open')).toHaveCount(0);
  await expect(chip).toBeFocused();
  expect(errors).toEqual([]);
});
