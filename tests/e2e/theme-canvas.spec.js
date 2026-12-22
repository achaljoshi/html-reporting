// #39 part 2 riders: the theme button is a three-state cycle (Auto -> Dark -> Light) so
// auto is reachable from the UI again, and chart canvases carry role="img", an accessible
// name and fallback text. Dark OS throughout: auto must resolve to dark.
const { test, expect } = require('@playwright/test');
const { useFolderInput, loadSample } = require('../helpers/e2e.js');

test.use({ colorScheme: 'dark' });

async function openEmpty(page) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  await useFolderInput(page);
  await page.goto('/index.html');
  await page.waitForSelector('.nav-item');
  return errors;
}

test('theme button cycles Auto -> Dark -> Light -> Auto, and auto follows the OS again', async ({ page }) => {
  const errors = await openEmpty(page);
  const btn = page.locator('#btn-theme');
  const state = () => page.evaluate(() => ({
    get: ATS.theme.get(), eff: ATS.theme.effective(),
    attr: document.documentElement.getAttribute('data-theme'),
    stored: localStorage.getItem('ats_theme'),
    label: document.querySelector('#theme-label').textContent,
    aria: document.querySelector('#btn-theme').getAttribute('aria-label'),
    pressed: document.querySelector('#btn-theme').getAttribute('aria-pressed'),
  }));

  // starts in auto: nothing stored, the dark OS decides, the button says so
  let s = await state();
  expect(s.get).toBe('');
  expect(s.eff).toBe('dark');
  expect(s.attr).toBe('dark');
  expect(s.stored).toBe(null);
  expect(s.label).toBe('Theme: Auto (dark)');
  expect(s.aria).toContain('Auto');
  expect(s.aria).toContain('Dark');       // names the next mode
  expect(s.pressed).toBe(null);           // a cycle button is not a toggle: no aria-pressed

  await btn.click();
  s = await state();
  expect(s.get).toBe('dark');
  expect(s.attr).toBe('dark');
  expect(s.stored).toBe('dark');
  expect(s.label).toBe('Dark mode');
  expect(s.aria).toContain('Light');

  await btn.click();
  s = await state();
  expect(s.get).toBe('light');
  expect(s.eff).toBe('light');
  expect(s.attr).toBe('light');
  expect(s.stored).toBe('light');
  expect(s.label).toBe('Light mode');
  expect(s.aria).toContain('Auto');

  // third click lands back on auto — the route the old two-state toggle stranded
  await btn.click();
  s = await state();
  expect(s.get).toBe('');
  expect(s.stored).toBe(null);
  expect(s.label).toBe('Theme: Auto (dark)');
  expect(s.attr).toBe('dark');

  // and auto is live again: flip the OS preference and the app follows
  await page.emulateMedia({ colorScheme: 'light' });
  await expect.poll(() => page.evaluate(() => ATS.theme.effective())).toBe('light');
  expect(await page.evaluate(() => document.documentElement.getAttribute('data-theme'))).toBe('light');
  expect(await page.locator('#theme-label').textContent()).toBe('Theme: Auto (light)');
  expect(errors).toEqual([]);
});

test('chart canvases expose role="img", an accessible name and fallback text', async ({ page }) => {
  const errors = await openEmpty(page);
  await loadSample(page);
  await page.waitForFunction(() => document.querySelector('#view-programme').innerText.length > 50);

  // the hand-rolled Programme compare chart
  await page.locator('#pg-tabs button[data-t="compare"]').click();
  const cmp = page.locator('#pg-cmp');
  await expect(cmp).toHaveAttribute('role', 'img');
  await expect(cmp).toHaveAttribute('aria-label', /chart/i);
  expect((await cmp.textContent()).trim().length).toBeGreaterThan(0);

  // a chartBox chart on a Weekly KPI page
  await page.locator('.nav-item[data-view="weekly"]').click();
  await page.locator('#view-weekly .sx-rail button', { hasText: 'Test Execution' }).first().click();
  await page.locator('#view-weekly .sx-panel').first().waitFor();
  const box = page.locator('#view-weekly canvas[role="img"]').first();
  await expect(box).toHaveCount(1);
  const aria = await box.getAttribute('aria-label');
  expect(aria && aria.trim().length).toBeGreaterThan(0);
  expect((await box.textContent()).trim().length).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});
