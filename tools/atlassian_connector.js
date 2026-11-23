#!/usr/bin/env node
/* OPTIONAL local connector for when your Jira / Confluence admins cannot allow the dashboard's web address (CORS).
   It runs on YOUR computer, reads from Jira/Confluence with a token kept in environment variables, and lets the dashboard page call it.
   Read-only: GET /rest/api/* only. No dependencies.

   Windows PowerShell:
     $env:JIRA_BASE="https://jira.yourorg.com"; $env:JIRA_TOKEN="<personal access token>"
     $env:CONFLUENCE_BASE="https://confluence.yourorg.com"; $env:CONFLUENCE_TOKEN="<personal access token>"
     node tools/atlassian_connector.js
   macOS / Linux:  JIRA_BASE=... JIRA_TOKEN=... node tools/atlassian_connector.js
   Then in Settings: Jira "Connector URL" = http://localhost:8787/jira      Confluence "Connector URL" = http://localhost:8787/confluence
   (Leave the Personal Access Token boxes empty; the connector adds the token.)
   Optional: PORT (default 8787), ALLOW_ORIGIN (default: the page's own origin is echoed back). Binds to 127.0.0.1 only. */
"use strict";
const http = require("http"), https = require("https");
const port = +process.env.PORT || 8787;
const targets = {
  jira: { base: (process.env.JIRA_BASE || "").replace(/\/+$/, ""), token: process.env.JIRA_TOKEN || "" },
  confluence: { base: (process.env.CONFLUENCE_BASE || "").replace(/\/+$/, ""), token: process.env.CONFLUENCE_TOKEN || "" },
};
const server = http.createServer((req, res) => {
  const origin = process.env.ALLOW_ORIGIN || req.headers.origin || "*";
  const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept", "Access-Control-Allow-Methods": "GET, OPTIONS", "Vary": "Origin" };
  const fail = (code, msg) => { res.writeHead(code, Object.assign({ "Content-Type": "application/json" }, cors)); res.end(JSON.stringify({ message: msg })); };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  if (req.method !== "GET") return fail(405, "read-only connector");
  const m = req.url.match(/^\/(jira|confluence)(\/rest\/api\/.*)$/);
  if (!m) return fail(404, "use /jira/rest/api/... or /confluence/rest/api/...");
  const t = targets[m[1]];
  if (!t.base) return fail(503, `${m[1].toUpperCase()}_BASE is not set`);
  const u = new URL(t.base + m[2]);
  const headers = { Accept: "application/json" };
  if (t.token) headers.Authorization = "Bearer " + t.token; else if (req.headers.authorization) headers.Authorization = req.headers.authorization;
  const up = (u.protocol === "https:" ? https : http).request(u, { method: "GET", headers }, (r) => { res.writeHead(r.statusCode, Object.assign({ "Content-Type": r.headers["content-type"] || "application/json" }, cors)); r.pipe(res); });
  up.on("error", (e) => fail(502, "could not reach " + m[1] + ": " + e.code));
  up.end();
});
server.listen(port, "127.0.0.1", () => console.log(`Connector on http://localhost:${port}  Jira: ${targets.jira.base || "(not set)"}  Confluence: ${targets.confluence.base || "(not set)"}`));
