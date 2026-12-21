// Keyboard & focus (#34, PR-34a — dialogs & announcements): the help modal traps Tab, the viewer hears Escape
// from inside the email iframe, toasts and viewer changes are announced to screen readers, and a skip link
// is the first Tab stop. (Drill-ins and focus restore are PR-34b.)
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
