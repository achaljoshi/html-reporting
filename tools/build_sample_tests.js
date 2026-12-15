#!/usr/bin/env node
/* Writes the FICTIONAL sample test-management snapshot: samples/ATS_Program_SAMPLE/ATS_Test_Management.xlsx
   (the same file Test Management → Export snapshot makes; Load program folder picks it up).
   usage: node tools/build_sample_tests.js */
"use strict";
const path = require("path");
const root = path.resolve(__dirname, "..");
global.window = global;
global.XLSX = require(path.join(root, "assets/lib/xlsx.full.min.js"));
["core.js", "settings.js", "dashboards.js", "tests-data.js"].forEach((f) => require(path.join(root, "assets/js", f)));
const { buildIssues } = require("../samples/jira-demo/mock_jira.js");
const ATS = global.ATS, T = ATS.tests;
const cfg = Object.assign({}, ATS.settings.get("tests"), { portfolioMap: "CB = Child Benefit\nCDS = Customs Declaration Service\nPAYE = PAYE\nSA = Self Assessment\nVAT = VAT" });
const now = T.normalise(buildIssues(), cfg, "https://jira.example.com");
const h = (s) => { let x = 2166136261; for (const c of s) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0; return (x % 100) / 100; };
// earlier weeks: part of today's executed tests had not been run yet, and a little less was automated
const DATES = ["2026-09-04", "2026-09-11", "2026-09-18", "2026-09-25", "2026-10-02"];   // Fridays that exist in the sample weekly workbooks, so the Weekly Report shows the Jira counts
// three fictional dashboards: everything, plus two label-based views, so the multi-dashboard page has something to show
const D = ATS.dash;
D.importDefs([
  { id: "regression", name: "Regression pack", description: "Tests labelled regression.", color: "#6366f1", source: { mode: "builder", projects: "", issueTypes: "Test", labels: "regression", labelMode: "any" }, targets: { exec: 80, pass: 90 } },
  { id: "smoke-uat", name: "Smoke and UAT", description: "Tests labelled smoke or uat.", color: "#f5a524", source: { mode: "builder", projects: "", issueTypes: "Test", labels: "smoke, uat", labelMode: "any" }, targets: { exec: 90, pass: 95 } },
], "local");
const withLabel = (cases, wanted) => cases.filter((c) => String(c.labels).split(",").map((x) => x.trim().toLowerCase()).some((l) => wanted.includes(l)));
const JQL = "project in (CB, CDS, PAYE, SA, VAT) AND issuetype = Test";
DATES.forEach((d, i) => {
  const back = DATES.length - 1 - i;
  const cases = now.map((c) => {
    const x = Object.assign({}, c);
    if (back && ["passed", "failed", "blocked"].includes(c.bucket) && h(c.key) < back * 0.16) { x.bucket = "ready"; x.status = "Ready for Test"; }
    if (back && c.automation === "automated" && h(c.key + "a") < back * 0.07) x.automation = "candidate";
    return x;
  });
  const at = d + "T09:00:00.000Z";
  T.use("all"); T.setCases(cases, { source: "jira", pulledAt: at, jql: JQL });
  T.use("regression"); T.setCases(withLabel(cases, ["regression"]), { source: "jira", pulledAt: at, jql: D.buildJql(D.get("regression")) });
  T.use("smoke-uat"); T.setCases(withLabel(cases, ["smoke", "uat"]), { source: "jira", pulledAt: at, jql: D.buildJql(D.get("smoke-uat")) });
});
T.use("all");
const out = path.join(root, "samples", "ATS_Program_SAMPLE", "ATS_Test_Management.xlsx");
require("fs").writeFileSync(out, XLSX.write(T.toWorkbook(), { type: "buffer", bookType: "xlsx" }));
console.log("wrote", path.relative(root, out), "·", Object.keys(T.boards).map((k) => k + " " + T.boards[k].cases.length).join(", "), "·", T.state.history.length, "weekly snapshots");
