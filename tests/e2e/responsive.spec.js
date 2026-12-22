// Responsive layout (#35): under 900px the sidebar leaves the flow and becomes an off-canvas
// drawer behind a hamburger, the topbar controls wrap instead of overflowing, and no page
// scrolls horizontally at 375px or 720px. Desktop layout above 900px is unchanged.
const { test, expect } = require('@playwright/test');
const { useFolderInput, loadSample, SAMPLE_DIR } = require('../helpers/e2e.js');

// Page-level overflow + a diagnostic list of the elements sticking out past the right edge
// (skipping anything clipped by a scroll/hidden ancestor, fixed chrome and invisible nodes),
// so a regression names its culprit instead of just a pixel count.
const overflowInfo = (page) => page.evaluate(() => {
  const W = window.innerWidth;
  const clipped = (el) => {
    for (let a = el.parentElement; a; a = a.parentElement) {
      const o = getComputedStyle(a).overflowX;
      if (o === 'auto' || o === 'scroll' || o === 'hidden') return true;
    }
    return false;
  };
  const bad = [];
  document.querySelectorAll('body *').forEach((el) => {
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.opacity === '0' || cs.position === 'fixed') return;
    const r = el.getBoundingClientRect();
    if (!r.width || r.left < 0 || r.right <= W + 1) return;
    if (clipped(el)) return;
    bad.push(el.tagName.toLowerCase() + '.' + String(el.className).split(' ')[0] + '@' + Math.round(r.right));
  });
  return { over: document.documentElement.scrollWidth - W, bad: bad.slice(0, 6) };
});
async function expectNoOverflow(page, where) {
  const i = await overflowInfo(page);
  expect(i.over, `${where}: page overflows by ${i.over}px; offenders: ${i.bad.join(', ') || 'none named'}`).toBeLessThanOrEqual(1);
}
const goView = (page, v) => page.evaluate((x) => ATS.shell.go(x), v);

test('375px: no overflow anywhere; the drawer opens, loads data, navigates and closes', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 });
  await useFolderInput(page);
  await page.goto('/index.html');
  await expectNoOverflow(page, '375 empty state');

  const burger = page.locator('#btn-nav');
  await expect(burger).toBeVisible();
  await expect(burger).toHaveAttribute('aria-expanded', 'false');
  await burger.click();
  await expect(burger).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('#sidebar')).toBeVisible();

  // the primary action lives in the drawer on a phone: load the sample through it
  const chooser = page.waitForEvent('filechooser');
  await page.locator('#btn-load-program').click();
  await (await chooser).setFiles(SAMPLE_DIR);
  await page.waitForFunction(() => window.ATS && ATS.hasData());
  await page.evaluate(() => ATS.setPortfolio('Self Assessment'));

  // Escape closes the drawer and hands focus back to the hamburger
  await page.keyboard.press('Escape');
  await expect(burger).toHaveAttribute('aria-expanded', 'false');
  await expect(burger).toBeFocused();
  // a closed drawer is out of the tab order entirely (visibility flips after the slide-out transition)
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector('#sidebar')).visibility)).toBe('hidden');

  // every view, reached through the drawer; choosing a view closes it behind you
  for (const v of ['monthly', 'weekly', 'poap', 'tests', 'settings', 'programme']) {
    await burger.click();
    await page.locator('.nav-item[data-view="' + v + '"]').click();
    await expect(burger).toHaveAttribute('aria-expanded', 'false');
    await expectNoOverflow(page, '375 ' + v);
  }

  // the acceptance wording, pinned: a wide Monthly table scrolls inside its wrap, not the page
  // (the default scorecard page has no data table; the Risks page's tables are wider than 375px)
  await goView(page, 'monthly');
  await page.locator('#m-rail button[data-page="risks"]').click();
  const wraps = await page.evaluate(() => Array.from(document.querySelectorAll('#view-monthly .table-wrap')).map((w) => ({ sw: w.scrollWidth, cw: w.clientWidth })));
  expect(wraps.some((w) => w.sw > w.cw), 'expected at least one Monthly table scrolling inside its .table-wrap').toBe(true);
  await expectNoOverflow(page, '375 monthly table page');
});

test('720px: no overflow across all Monthly pages, Programme tabs and POAP views', async ({ page }) => {
  await useFolderInput(page);
  await page.goto('/index.html');
  await loadSample(page); // load at desktop width: under 900px the load button lives in the drawer
  await page.setViewportSize({ width: 720, height: 900 });
  await page.evaluate(() => ATS.setPortfolio('Self Assessment'));

  await goView(page, 'monthly');
  const pages = await page.evaluate(() => Array.from(document.querySelectorAll('#m-rail button[data-page]')).map((b) => b.getAttribute('data-page')));
  expect(pages.length).toBeGreaterThan(10);
  for (const id of pages) {
    await page.locator('#m-rail button[data-page="' + id + '"]').click();
    await expectNoOverflow(page, '720 monthly/' + id);
  }

  await goView(page, 'programme');
  for (const t of ['heatmap', 'cards', 'compare', 'registers']) {
    await page.locator('#pg-tabs button[data-t="' + t + '"]').click();
    await expectNoOverflow(page, '720 programme/' + t);
  }

  await goView(page, 'poap');
  for (const v of ['Roadmap', 'Plan on a Page', 'Integration Flows']) {
    await page.locator('.poap-vsw button', { hasText: v }).click();
    await expectNoOverflow(page, '720 poap/' + v);
  }

  for (const v of ['weekly', 'tests', 'settings']) {
    await goView(page, v);
    await expectNoOverflow(page, '720 ' + v);
  }
});

test('breakpoint boundary at 900/901px and present mode at 375px', async ({ page }) => {
  await useFolderInput(page);
  await page.goto('/index.html');
  await loadSample(page); // load at desktop width, then cross the breakpoint
  await page.setViewportSize({ width: 900, height: 800 });
  await page.evaluate(() => ATS.setPortfolio('Self Assessment'));
  await expect(page.locator('#btn-nav')).toBeVisible(); // 900px: drawer mode

  await page.setViewportSize({ width: 901, height: 800 });
  await expect(page.locator('#btn-nav')).toBeHidden(); // 901px: sidebar back in flow, unchanged
  const sb = await page.locator('#sidebar').boundingBox();
  expect(sb.x).toBe(0);
  expect(Math.round(sb.width)).toBe(236);

  // an open drawer does not survive a resize back across the breakpoint
  await page.setViewportSize({ width: 375, height: 800 });
  await page.locator('#btn-nav').click();
  await expect(page.locator('#btn-nav')).toHaveAttribute('aria-expanded', 'true');
  await page.setViewportSize({ width: 1200, height: 800 });
  // the shell clears nav-open from the matchMedia "change" listener, which the
  // browser dispatches with the next rendering update — not synchronously with
  // the resize — so poll for the end state instead of reading it once
  await expect.poll(() => page.evaluate(() => document.body.classList.contains('nav-open'))).toBe(false);
  await expect(page.locator('#btn-nav')).toHaveAttribute('aria-expanded', 'false');

  // present mode at 375px: no overflow, the portfolio picker really hides, Exit Present
  // is reachable and the #34 focus hand-off still works
  await page.setViewportSize({ width: 375, height: 800 });
  await goView(page, 'monthly');
  await page.locator('#btn-present').click();
  await expect(page.locator('#btn-present-exit')).toBeVisible();
  await expect(page.locator('#btn-present-exit')).toBeFocused();
  expect(await page.evaluate(() => getComputedStyle(document.querySelector('#portfolio-wrap')).display)).toBe('none');
  await expectNoOverflow(page, '375 present mode');
  await page.keyboard.press('Escape');
  await expect(page.locator('#btn-present')).toBeFocused();
});
