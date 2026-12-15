#!/usr/bin/env node
/* A pretend Jira Data Center + Confluence with FICTIONAL test cases, for trying the dashboard's Settings / Test Management pages and for tests.
   usage: node samples/jira-demo/mock_jira.js [port=8790] [--no-cors]      then in Settings use  Jira URL http://localhost:8790  token  test-token
   (CORS is on by default, like a Jira that allows the dashboard's origin; --no-cors reproduces the blocked-browser case.) */
"use strict";
const http = require("http");

const PROJECTS = {
  CB: { name: "Child Benefit", topics: ["Claims", "Payments", "Eligibility", "Reviews", "Customer Contact"], n: 84 },
  CDS: { name: "Customs Declaration Service", topics: ["Import Declarations", "Export Declarations", "Duty Calculation", "Notifications", "Inventory Linking", "Guarantees"], n: 96 },
  PAYE: { name: "PAYE", topics: ["RTI Submissions", "Tax Codes", "Real Time Adjustments", "Employer Reviews"], n: 78 },
  SA: { name: "Self Assessment", topics: ["Returns", "Payments on Account", "Penalties", "Agent Services", "Repayments"], n: 90 },
  VAT: { name: "VAT", topics: ["Registration", "Returns", "Refunds", "Flat Rate Scheme"], n: 72 },
};
const STATUSES = [["Passed", 30], ["Failed", 8], ["Blocked", 6], ["Ready for Test", 22], ["Draft", 12], ["In Review", 6], ["Retired", 4], ["Awaiting Data", 4]];   // "Awaiting Data" is deliberately unknown to the built-in guesses
const PRIORITIES = [["Highest", 8], ["High", 28], ["Medium", 44], ["Low", 20]];

function rng(seed) { let s = seed >>> 0; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); }
function pick(r, table) { let x = r() * table.reduce((a, t) => a + t[1], 0); for (const t of table) { x -= t[1]; if (x < 0) return t[0]; } return table[0][0]; }

function buildIssues() {
  const out = []; let seed = 7;
  Object.keys(PROJECTS).forEach((key) => {
    const p = PROJECTS[key];
    for (let i = 1; i <= p.n; i++) {
      const r = rng((seed += 13) * 977), topic = p.topics[Math.floor(r() * p.topics.length)], status = pick(r, STATUSES), a = r();
      const labels = []; if (a < 0.46) labels.push("automated"); else if (a < 0.66) labels.push("automation-candidate"); if (r() < 0.3) labels.push("regression");
      if (i % 7 === 0) labels.push("smoke"); if (i % 5 === 0) labels.push("uat");      // index based, so the random sequence (and every count) is unchanged
      const day = 1 + Math.floor(r() * 27);
      out.push({ id: String(10000 + out.length), key: `${key}-${100 + i}`, fields: {
        summary: `${topic}: verify ${["happy path", "boundary values", "error handling", "audit trail", "access rules", "data validation", "rounding", "timeouts"][Math.floor(r() * 8)]} (${key}-${100 + i})`,
        status: { name: status }, priority: { name: pick(r, PRIORITIES) }, labels, components: [{ name: topic }], fixVersions: [{ name: "R" + (1 + Math.floor(r() * 3)) }],
        assignee: { displayName: ["Alex Morgan", "Sam Patel", "Jo Hughes", "Riya Shah", "Chris Doyle"][Math.floor(r() * 5)] }, issuetype: { name: "Test" },
        project: { key, name: p.name }, created: `2026-0${6 + Math.floor(r() * 3)}-${String(day).padStart(2, "0")}T09:00:00.000+0000`, updated: `2026-11-${String(1 + Math.floor(r() * 20)).padStart(2, "0")}T14:30:00.000+0000`,
      } });
    }
  });
  return out;
}
const PAGES = [["Test Strategy v3", "2026-10-02T09:12:00.000Z", "Alex Morgan", 7], ["Test Plan - SIT", "2026-11-10T16:40:00.000Z", "Sam Patel", 12], ["Test Plan - UAT", "2026-11-18T11:05:00.000Z", "Jo Hughes", 4], ["Release Notes R2", "2026-11-12T10:00:00.000Z", "Riya Shah", 2], ["Team Retro", "2026-09-30T15:00:00.000Z", "Chris Doyle", 1]];


// just enough JQL for what the dashboard builds: AND-joined  project / issuetype / labels / component  clauses (= or in (...)), order by ignored
function matches(jql) {
  const body = jql.replace(/\border\s+by[\s\S]*$/i, ""), tests = [];
  const clause = /\b(project|issuetype|labels|component)\s*(?:=\s*("(?:[^"\\]|\\.)*"|[A-Za-z0-9_-]+)|in\s*\(([^)]*)\))/gi;
  let m;
  while ((m = clause.exec(body))) {
    const field = m[1].toLowerCase(), raw = m[2] != null ? [m[2]] : m[3].split(","), vals = raw.map((v) => v.trim().replace(/^"|"$/g, "").replace(/\\(.)/g, "$1").toLowerCase()).filter(Boolean);
    tests.push((i) => {
      const f = i.fields, have = field === "project" ? [f.project.key] : field === "issuetype" ? [f.issuetype.name] : field === "labels" ? f.labels : f.components.map((c) => c.name);
      return have.some((h) => vals.includes(String(h).toLowerCase()));
    });
  }
  return (i) => tests.every((t) => t(i));
}
function createServer(opts) {
  opts = opts || {};
  const token = opts.token || "test-token", cors = opts.cors !== false, issues = buildIssues();
  const hits = { search: 0, requests: [] };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, "http://x"), p = u.pathname;
    hits.requests.push({ method: req.method, path: p, auth: req.headers.authorization || "" });
    const send = (code, obj) => { if (cors) { res.setHeader("Access-Control-Allow-Origin", "*"); res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type, Accept"); res.setHeader("Access-Control-Allow-Methods", "GET, OPTIONS"); } res.writeHead(code, { "Content-Type": "application/json" }); res.end(JSON.stringify(obj)); };
    if (req.method === "OPTIONS") { if (!cors) { res.writeHead(403); return res.end(); } return send(204, {}); }
    if (req.headers.authorization !== "Bearer " + token) return send(401, { message: "Unauthorized" });
    if (p === "/rest/api/2/myself") return send(200, { name: "tester", displayName: "Test User", emailAddress: "tester@example.com" });
    if (p === "/rest/api/2/serverInfo") return send(200, { serverTitle: "Mock Jira", version: "9.12.0", deploymentType: "Server" });
    if (p === "/rest/api/2/field") return send(200, [{ id: "summary", name: "Summary", custom: false }, { id: "customfield_10500", name: "Automation Status", custom: true }, { id: "customfield_10501", name: "Test Level", custom: true }]);
    if (p === "/rest/api/2/project") return send(200, Object.keys(PROJECTS).map((k) => ({ key: k, name: PROJECTS[k].name })));
    if (p === "/rest/api/2/search") {
      hits.search++;
      const jql = u.searchParams.get("jql") || "";
      if (/BROKEN/i.test(jql)) return send(400, { errorMessages: ["bad jql"] });
      const all = issues.filter(matches(jql)), start = +u.searchParams.get("startAt") || 0, max = Math.min(+u.searchParams.get("maxResults") || 50, 100);
      return send(200, { startAt: start, maxResults: max, total: all.length, issues: all.slice(start, start + max) });
    }
    if (p === "/rest/api/2/jql/autocompletedata/suggestions") {
      const t = (u.searchParams.get("fieldValue") || "").toLowerCase(), set = new Set();
      issues.forEach((i) => i.fields.labels.forEach((l) => { if (l.toLowerCase().includes(t)) set.add(l); }));
      return send(200, { results: Array.from(set).sort().map((v) => ({ value: v, displayName: v.replace(t, "<b>" + t + "</b>") })) });
    }
    if (/^\/rest\/api\/space\/[A-Z]+$/.test(p)) return send(200, { key: p.split("/").pop(), name: "ATS Test Space" });
    if (p === "/rest/api/space") return send(200, { results: [{ key: "ATS" }], size: 1 });
    if (p === "/rest/api/content") return send(200, { results: PAGES.map(([title, when, by, v], i) => ({ id: String(500 + i), title, _links: { webui: "/display/ATS/" + encodeURIComponent(title) }, version: { when, number: v, by: { displayName: by } } })), size: PAGES.length });
    send(404, { message: "not found" });
  });
  return { server, hits, issues, listen: (port) => new Promise((r) => server.listen(port || 0, "127.0.0.1", () => r(server.address().port))), close: () => new Promise((r) => server.close(r)) };
}
module.exports = { createServer, buildIssues, PROJECTS };

if (require.main === module) {
  const port = +(process.argv.slice(2).find((a) => /^\d+$/.test(a)) || 8790), m = createServer({ cors: !process.argv.includes("--no-cors") });
  m.listen(port).then((p) => console.log(`Mock Jira + Confluence on http://localhost:${p}  (token: test-token, CORS ${process.argv.includes("--no-cors") ? "OFF" : "on"}, ${m.issues.length} fictional test cases)`));
}
