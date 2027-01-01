"use strict";
/* Date slippage (schema release PR 3): KPI Milestones show the first-planned date struck
   through beside the current one with a +Nd badge when a milestone has slipped; the stat
   strip counts slipped milestones; the POAP roadmap badges a slipped start and draws a
   hollow ghost diamond at a milestone's baseline date. */
const { test, expect } = require("@playwright/test");
const { useFolderInput } = require("../helpers/e2e.js");
const fs = require("fs");
const path = require("path");

const HARNESS = fs.readFileSync(path.join(__dirname, "..", "..", "tools", "qa_harness.js"), "utf8");
const CB = "samples/ATS_Program_SAMPLE/Child Benefit/ATS_Weekly_Data.xlsx";

async function openApp(page) {
  const errors = [];
  page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push("console.error: " + m.text()); });
  await useFolderInput(page);
  await page.goto("/index.html");
  await page.waitForSelector(".nav-item");
  await page.addScriptTag({ content: HARNESS });
  return errors;
}

async function goMilestones(page) {
  await page.evaluate(() => {
    ATS.weekly.state.key = "2026-09-25";
    ATS.weekly.state.keys = ["2026-09-25"];
    ATS.shell.go("weekly");
  });
  await page.locator('#w-rail button[data-page="milestones"]').click();
  await expect(page.locator("#w-stage")).toContainText("Milestone timeline");
}

test("a slipped milestone shows struck-through first-planned date, current date and a red +21d badge", async ({ page }) => {
  const errors = await openApp(page);
  await page.evaluate(async (cb) => {
    const file = await QA.variant("Child Benefit", (wb) => {
      QA.mutate(wb, "Milestones", (a) => {
        const hi = a.findIndex((r) => r[0] === "Milestone");
        const fc = a[hi].findIndex((h) => String(h || "").trim() === "Forecast Date");
        const ri = a.findIndex((r, i) => i > hi && r[0] === "Test Completion Report");
        a[ri][fc] = new Date(2027, 0, 1); // due 11 Dec 2026 -> forecast 1 Jan 2027 = +21d
      });
    }, cb);
    await ATS.loadFiles([file], "variant");
  }, CB);
  await goMilestones(page);
  const stage = page.locator("#w-stage");
  const struck = stage.locator("s.sx-was", { hasText: "11 Dec" });
  await expect(struck).toHaveCount(1);
  await expect(stage).toContainText("→ 1 Jan");
  const badge = stage.locator(".sx-slip.red", { hasText: "+21d" });
  await expect(badge).toHaveCount(1);
  await expect(stage).toContainText("Slipped vs first planning");
  await expect(stage).toContainText("1 · worst +21d");
  await expect(stage.locator(".sx-md.ghost")).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("with a Baseline Due Date column the struck-through date is the baseline, not the Due Date", async ({ page }) => {
  const errors = await openApp(page);
  await page.evaluate(async (cb) => {
    const file = await QA.variant("Child Benefit", (wb) => {
      QA.mutate(wb, "Milestones", (a) => {
        const hi = a.findIndex((r) => r[0] === "Milestone");
        const fc = a[hi].findIndex((h) => String(h || "").trim() === "Forecast Date");
        const ri = a.findIndex((r, i) => i > hi && r[0] === "Test Completion Report");
        a[ri][fc] = new Date(2027, 0, 1);
        a[hi].push("Baseline Due Date");
        a[ri][a[hi].length - 1] = "2026-12-04";
      });
    }, cb);
    await ATS.loadFiles([file], "variant");
  }, CB);
  await goMilestones(page);
  const stage = page.locator("#w-stage");
  await expect(stage.locator("s.sx-was", { hasText: "4 Dec" })).toHaveCount(1);
  await expect(stage.locator(".sx-slip.red", { hasText: "+28d" })).toHaveCount(1);
  expect(errors).toEqual([]);
});

test("no slippage in the plain sample: no strikethrough, no badges, slipped count zero", async ({ page }) => {
  const errors = await openApp(page);
  await page.evaluate(async (cb) => {
    const file = await QA.variant("Child Benefit", () => {}, cb);
    await ATS.loadFiles([file], "variant");
  }, CB);
  await goMilestones(page);
  const stage = page.locator("#w-stage");
  await expect(stage.locator("s.sx-was")).toHaveCount(0);
  await expect(stage.locator(".sx-slip")).toHaveCount(0);
  await expect(stage.locator(".sx-md.ghost")).toHaveCount(0);
  await expect(stage).toContainText("Slipped vs first planning");
  expect(errors).toEqual([]);
});

test("POAP: a slipped start gets its own badge and a milestone baseline draws a ghost diamond", async ({ page }) => {
  const errors = await openApp(page);
  await page.evaluate(async () => {
    const kpiWb = await QA.getWB("samples/ATS_Program_SAMPLE/Child Benefit/ATS_Weekly_Data.xlsx");
    const kpiFile = QA.toFile(kpiWb, "ATS_Weekly_Data.xlsx", "Slip Check");
    const poapWb = await QA.getWB("samples/ATS_Program_SAMPLE/Self Assessment/ATS_POAP.xlsx");
    QA.mutate(poapWb, "POAP_Plan", (a) => {
      const hi = a.findIndex((r) => r.some((c) => String(c || "").trim() === "Baseline Start"));
      const col = (name) => a[hi].findIndex((h) => String(h || "").trim() === name);
      const ri = a.findIndex((r, i) => i > hi && r[col("ID")] === "A-001");
      a[ri][col("Start")] = new Date(2026, 5, 29); // baseline start 15 Jun 2026 -> +14d, end untouched
    });
    QA.mutate(poapWb, "POAP_Milestones", (a) => {
      const hi = a.findIndex((r) => r.some((c) => String(c || "").trim() === "Milestone"));
      const idc = a[hi].findIndex((h) => String(h || "").trim() === "ID");
      const ri = a.findIndex((r, i) => i > hi && r[idc] === "M-01");
      a[hi].push("Baseline Date");
      a[ri][a[hi].length - 1] = "2026-08-01"; // M-01 date is 13 Aug 2026
    });
    const poapFile = QA.toFile(poapWb, "ATS_POAP.xlsx", "Slip Check");
    await ATS.loadFiles([kpiFile, poapFile], "variant");
  });
  await page.locator('.nav-item[data-view="poap"]').click();
  await expect(page.locator("#poap-root .poap-bar").first()).toBeVisible();
  // the roadmap renders only the scrolled window: focus scrolls each item into view
  await page.evaluate(() => ATS.poap.focus("A-001"));
  const bar = page.locator('#poap-root .poap-bar[data-id="A-001"]');
  await expect(bar.locator(".poap-bar-slip.is-start", { hasText: "+14d start" })).toHaveCount(1);
  await page.evaluate(() => ATS.poap.focus("M-01"));
  const ghost = page.locator("#poap-root .poap-ms-ghost");
  await expect(ghost).toHaveCount(1);
  await expect(ghost).toHaveAttribute("title", /Baseline 01 Aug 2026/);
  expect(errors).toEqual([]);
});
