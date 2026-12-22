// PDF / print polish (#38): no-data gate, light exports, POAP pagination + chrome,
// local filename dates, plain-language JSON errors, and the browser-print theme flip.
const { test, expect } = require('@playwright/test');
const { useFolderInput, loadSample } = require('../helpers/e2e.js');
const fs = require('fs');

async function openEmpty(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  await useFolderInput(page);
  await page.goto('/index.html');
  await page.waitForSelector('.nav-item');
  return errors;
}

async function openSample(page) {
  const errors = await openEmpty(page);
  await loadSample(page);
  await page.waitForFunction(() => document.querySelector('#view-programme').innerText.length > 50);
  return errors;
}

// [x0, y0, x1, y1] of every page in a jsPDF file (page dictionaries are written uncompressed)
function mediaBoxes(buf) {
  const text = buf.toString('latin1');
  return [...text.matchAll(/\/MediaBox\s*\[([^\]]+)\]/g)].map((m) => m[1].trim().split(/\s+/).map(Number));
}

test('PDF export with no data: the button is disabled and exportPdf refuses with a toast (#38)', async ({ page }) => {
  const errors = await openEmpty(page);
  expect(await page.evaluate(() => ATS.hasData())).toBe(false);
  await expect(page.locator('#btn-pdf')).toBeDisabled();
  let downloads = 0;
  page.on('download', () => { downloads += 1; });
  await page.evaluate(() => ATS.exportPdf());
  await expect(page.locator('#ats-toast')).toContainText('nothing to export yet');
  await page.waitForTimeout(1000);
  expect(downloads).toBe(0);
  expect(errors).toEqual([]);
});

test('dark mode: a PDF export is captured light and the app returns to dark afterwards (#38)', async ({ page }) => {
  test.setTimeout(150 * 1000);
  const errors = await openSample(page);
  await page.locator('#btn-theme').click();
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  // record the theme in force at the moment html2canvas captures the page
  await page.evaluate(() => {
    const orig = window.html2canvas;
    window.__capThemes = [];
    window.html2canvas = async function (...a) { window.__capThemes.push(document.documentElement.getAttribute('data-theme')); return orig.apply(this, a); };
  });
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 120 * 1000 }), page.locator('#btn-pdf').click()]);
  expect(download.suggestedFilename()).toMatch(/^Programme_Overview_.*\.pdf$/);
  const seen = await page.evaluate(() => window.__capThemes);
  expect(seen.length).toBeGreaterThan(0);
  expect(seen.every((t) => t === 'light')).toBe(true);
  // the app is dark again and the stored preference was never touched
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  expect(await page.evaluate(() => ATS.theme.get())).toBe('dark');
  expect(await page.evaluate(() => localStorage.getItem('ats_theme'))).toBe('dark');
  expect(errors).toEqual([]);
});

test('POAP PDF: A4 landscape pages, and the interactive chrome is hidden at capture time (#38)', async ({ page }) => {
  test.setTimeout(180 * 1000);
  const errors = await openSample(page);
  await page.evaluate(() => ATS.setPortfolio('Self Assessment'));
  await page.locator('.nav-item[data-view="poap"]').click();
  await expect(page.locator('#poap-root .poap-rl').first()).toBeVisible();
  // record the computed display of the interactive chrome at the moment of capture:
  // the export snapshot stylesheet must hide what @media print already hides
  await page.evaluate(() => {
    const orig = window.html2canvas;
    window.__chrome = null;
    window.html2canvas = async function (...a) {
      const q = (s) => { const el = document.querySelector(s); return el ? getComputedStyle(el).display : 'absent'; };
      window.__chrome = { vsw: q('.poap-vsw'), filters: q('.poap-filters'), mm: q('.poap-mm'), rmtb: q('.poap-rm-tb') };
      return orig.apply(this, a);
    };
  });
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 150 * 1000 }), page.locator('#btn-pdf').click()]);
  expect(download.suggestedFilename()).toMatch(/^POAP_Self_Assessment_\d{4}-\d{2}-\d{2}\.pdf$/);
  const chrome = await page.evaluate(() => window.__chrome);
  expect(chrome).not.toBeNull();
  for (const [name, display] of Object.entries(chrome)) {
    if (display !== 'absent') expect(display, name + ' must be hidden in the export capture').toBe('none');
  }
  expect(chrome.vsw).toBe('none');
  expect(chrome.filters).toBe('none');
  const boxes = mediaBoxes(fs.readFileSync(await download.path()));
  expect(boxes.length).toBeGreaterThan(1);
  for (const [x0, y0, x1, y1] of boxes) {
    expect(Math.abs((x1 - x0) - 841.89)).toBeLessThan(1.5);
    expect(Math.abs((y1 - y0) - 595.28)).toBeLessThan(1.5);
  }
  expect(errors).toEqual([]);
});

test('POAP filename uses the local date, not UTC, in the small hours (#38)', async ({ browser }) => {
  test.setTimeout(180 * 1000);
  const ctx = await browser.newContext({ timezoneId: 'Asia/Kolkata' });
  const page = await ctx.newPage();
  const errors = await openSample(page);
  await page.evaluate(() => ATS.setPortfolio('Self Assessment'));
  await page.locator('.nav-item[data-view="poap"]').click();
  await expect(page.locator('#poap-root .poap-rl').first()).toBeVisible();
  // 03:44 IST on 20 Dec 2026 is still 19 Dec in UTC: the two calendars disagree
  await page.evaluate(() => {
    const Real = Date, fixed = new Real('2026-12-19T22:14:00.000Z').getTime();
    class FakeDate extends Real {
      constructor(...a) { super(...(a.length ? a : [fixed])); }
      static now() { return fixed; }
    }
    window.Date = FakeDate;
  });
  expect(await page.evaluate(() => ATS.date.todayIso())).toBe('2026-12-20');
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 150 * 1000 }), page.locator('#btn-pdf').click()]);
  expect(download.suggestedFilename()).toBe('POAP_Self_Assessment_2026-12-20.pdf');
  expect(errors).toEqual([]);
  await ctx.close();
});

test('malformed Jira JSON gets the plain-language diagnosis, not the raw parser error (#38)', async ({ page }) => {
  const errors = await openEmpty(page);
  await page.route('https://jira.example.com/**', async (route) => {
    const req = route.request();
    if (req.method() === 'OPTIONS') {
      await route.fulfill({ status: 204, headers: { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, accept', 'Access-Control-Allow-Methods': 'GET, OPTIONS' } });
    } else {
      await route.fulfill({ status: 200, contentType: 'application/json', headers: { 'Access-Control-Allow-Origin': '*' }, body: '{not json!!' });
    }
  });
  await page.evaluate(() => { ATS.settings.set('jira.baseUrl', 'https://jira.example.com'); ATS.settings.setSecret('jira', 'tok-for-test'); });
  await page.locator('.nav-item[data-view="settings"]').click();
  await page.locator('[data-act="jira-test"]').click();
  const res = page.locator('.st-res.bad');
  await expect(res).toContainText('Unreadable reply');
  await expect(res).not.toContainText('Expected property name');
  await expect(res).not.toContainText('Failed');
  expect(errors).toEqual([]);
});

test('browser print flips a dark app to light for the print and back afterwards (#38)', async ({ page }) => {
  await page.addInitScript(() => { try { localStorage.setItem('ats_theme', 'dark'); } catch (e) {} });
  const errors = await openEmpty(page);
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  await page.evaluate(() => window.dispatchEvent(new Event('beforeprint')));
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('light');
  await page.evaluate(() => window.dispatchEvent(new Event('afterprint')));
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('dark');
  expect(await page.evaluate(() => localStorage.getItem('ats_theme'))).toBe('dark');
  expect(errors).toEqual([]);
});
