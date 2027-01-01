'use strict';
// Go to Green (feature PR on the VER 13 schema): the panel appears on an Amber/Red KPI page
// with the plan from the Commentary sheet and a worsened badge, is absent on a Green KPI page,
// shows "No Go to Green plan recorded" when the plan is missing, and the Data Quality page
// flags exactly the Amber/Red KPIs that have no plan. Data is a QA.variant of the Child Benefit
// sample: at W/E 2026-09-25 its DDE is Red (worsened from Amber), Leakage Amber, Demand Red.
const { test, expect } = require('@playwright/test');
const { useFolderInput } = require('../helpers/e2e.js');
const fs = require('fs');
const path = require('path');

const HARNESS = fs.readFileSync(path.join(__dirname, '..', '..', 'tools', 'qa_harness.js'), 'utf8');
const WE = '2026-09-25';

// load a single-portfolio variant whose Commentary sheet has a Go to Green column;
// withPlan=false leaves the DDE row's plan cell empty
async function loadVariant(page, withPlan) {
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console.error: ' + m.text()); });
  await useFolderInput(page);
  await page.goto('/index.html');
  await page.waitForSelector('.nav-item');
  await page.addScriptTag({ content: HARNESS });
  await page.evaluate(async ({ withPlan }) => {
    const file = await QA.variant('GtG Check', async (wb) => {
      QA.mutate(wb, 'Commentary', (a) => {
        const hdr = a.findIndex((r) => String(r[0]).trim() === 'Week Ending');
        const kpiCol = a[hdr].indexOf('KPI');
        a[hdr].push('Go to Green');
        const gtgCol = a[hdr].length - 1;
        const row = a.slice(hdr + 1).find((r) => r[kpiCol] === 'Overall');
        row[kpiCol] = 'Defect Detection Effectiveness';
        if (withPlan) row[gtgCol] = 'Close the escape-analysis gap\nAdd a DDE review to the weekly cycle';
      });
    }, 'samples/ATS_Program_SAMPLE/Child Benefit/ATS_Weekly_Data.xlsx');
    await ATS.loadFiles([file], 'variant');
  }, { withPlan });
  await page.waitForFunction(() => window.ATS && ATS.hasData());
  await page.evaluate((we) => {
    ATS.weekly.state.key = we; ATS.weekly.state.keys = [we];
    ATS.shell.go('weekly');
  }, WE);
  await expect(page.locator('#view-weekly')).toBeVisible();
  return errors;
}

const openKpi = async (page, pageId) => {
  await page.locator('#w-rail button[data-page="' + pageId + '"]').click();
  await expect(page.locator('#w-stage .sx-slide')).toBeVisible();
};

test('Go to Green panel shows the recorded plan and the worsened badge on a Red KPI page', async ({ page }) => {
  const errors = await loadVariant(page, true);
  await openKpi(page, 'dde');
  const panel = page.locator('#w-stage .sx-panel.gg');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('Go to Green');
  await expect(panel).toContainText('Close the escape-analysis gap');
  await expect(panel).toContainText('Add a DDE review to the weekly cycle');
  await expect(panel).toContainText('Worsened vs last period (Amber → Red)');
  await expect(panel).toContainText('From Excel');
  expect(errors).toEqual([]);
});

test('Go to Green panel is absent on a Green KPI page', async ({ page }) => {
  const errors = await loadVariant(page, true);
  await openKpi(page, 'coverage');
  await expect(page.locator('#w-stage .sx-panel.gg')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('Data Quality flags the Amber/Red KPIs with no plan, and not the one with a plan', async ({ page }) => {
  const errors = await loadVariant(page, true);
  await openKpi(page, 'checks');
  const checks = page.locator('#w-stage');
  await expect(checks).toContainText('Production Defect Leakage is Amber for this period and has no Go to Green plan');
  await expect(checks).toContainText('Demand Forecast is Red for this period and has no Go to Green plan');
  await expect(checks).not.toContainText('Defect Detection Effectiveness is Red for this period and has no Go to Green plan');
  expect(errors).toEqual([]);
});

test('Go to Green panel says no plan is recorded when the plan cell is empty', async ({ page }) => {
  const errors = await loadVariant(page, false);
  await openKpi(page, 'dde');
  const panel = page.locator('#w-stage .sx-panel.gg');
  await expect(panel).toBeVisible();
  await expect(panel).toContainText('No Go to Green plan recorded');
  await openKpi(page, 'checks');
  await expect(page.locator('#w-stage')).toContainText('Defect Detection Effectiveness is Red for this period and has no Go to Green plan');
  expect(errors).toEqual([]);
});

test('Programme Overview Go to Green register lists the plan for the portfolio', async ({ page }) => {
  const errors = await loadVariant(page, true);
  await page.locator('.nav-item[data-view="programme"]').click();
  await expect(page.locator('#view-programme')).toBeVisible();
  await page.locator('#pg-tabs button[data-t="registers"]').click();
  await page.locator('#pg-reg button[data-r="gtg"]').click();
  const body = page.locator('#pg-body');
  await expect(body).toContainText('Defect Detection Effectiveness');
  await expect(body).toContainText('Close the escape-analysis gap');
  await expect(body).toContainText('No plan recorded');
  expect(errors).toEqual([]);
});
