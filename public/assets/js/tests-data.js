/* ============================================================
   Test management data: Jira issues -> test cases, status buckets, automation flag, counts, history, import/export, and the
   feed of test counts into the Weekly Report / Monthly Council "Test Execution Progress" KPI.
   ATS.tests.state = { cases, pulledAt, source, jql, history }
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const S = ATS.settings, D = ATS.date;
  const T = (ATS.tests = {});

  T.BUCKETS = [
    { id: "passed", label: "Passed", color: "#22c55e" },
    { id: "failed", label: "Failed", color: "#ef4444" },
    { id: "blocked", label: "Blocked", color: "#f5a524" },
    { id: "ready", label: "Not run", color: "#38bdf8" },
    { id: "draft", label: "Draft", color: "#a5b4fc" },
    { id: "skipped", label: "Skipped / retired", color: "#cbd5e1" },
  ];
  const BUCKET_IDS = T.BUCKETS.map((b) => b.id);
  T.bucketLabel = (id) => (T.BUCKETS.find((b) => b.id === id) || {}).label || id;
  T.bucketColor = (id) => (T.BUCKETS.find((b) => b.id === id) || {}).color || "#94a3b8";

  const HEUR = [
    ["passed", /^(pass(ed)?|success(ful)?|ok|verified|done|closed|resolved|complete(d)?)$/i],
    ["failed", /^(fail(ed|ure)?|rejected|defect found)$/i],
    ["blocked", /^(blocked|on hold|impeded|waiting|paused)$/i],
    ["skipped", /^(skipped|n\/a|not applicable|obsolete|retired|cancel(l)?ed|deprecated|won'?t do)$/i],
    ["draft", /^(draft|open|to do|todo|backlog|new|created|in design|designing|being written|in review|review|reopened)$/i],
    ["ready", /^(ready|ready for test(ing)?|ready to run|not run|not executed|unexecuted|approved|selected for development|in test(ing)?|executing|in progress|scheduled)$/i],
  ];
  // { bucket, mapped } for a Jira status name: the user's mapping wins, then a built-in guess, otherwise "Not run" flagged unmapped
  T.bucketFor = function (name, cfg) {
    const k = String(name || "").trim().toLowerCase();
    const map = (cfg && cfg.statusMap) || {};
    if (map[k] && BUCKET_IDS.includes(map[k])) return { bucket: map[k], mapped: true };
    const h = HEUR.find(([, re]) => re.test(k));
    return h ? { bucket: h[0], mapped: true, guessed: true } : { bucket: "ready", mapped: false };
  };

  // ------------------------------------------------------------ normalising Jira issues
  const val = (v) => (v == null ? "" : Array.isArray(v) ? v.map(val).filter(Boolean).join(", ") : typeof v === "object" ? v.name || v.value || v.displayName || v.key || "" : String(v));
  const vals = (v) => (Array.isArray(v) ? v.map(val).filter(Boolean) : val(v) ? [val(v)] : []);
  const lc = (a) => a.map((x) => String(x).toLowerCase());

  T.requestFields = function (cfg) {
    cfg = cfg || S.get("tests");
    const f = ["summary", "status", "priority", "labels", "components", "assignee", "issuetype", "created", "updated", "fixVersions", "project"];
    [cfg.statusBy === "field" && cfg.statusField, cfg.portfolioBy === "field" && cfg.portfolioField, cfg.topicBy === "field" && cfg.topicField, cfg.autoBy === "field" && cfg.autoField].forEach((x) => { if (x && !f.includes(x)) f.push(x); });
    return f;
  };
  const mapLines = (txt) => { const m = {}; String(txt || "").split(/\n/).forEach((l) => { const i = l.indexOf("="); if (i > 0) m[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim(); }); return m; };

  T.normalise = function (issues, cfg, jiraBase) {
    cfg = cfg || S.get("tests");
    const pmap = mapLines(cfg.portfolioMap), autoV = lc(S.list(cfg.autoValues)), candV = lc(S.list(cfg.candidateValues));
    const base = S.cleanUrl(jiraBase == null ? S.get("jira.baseUrl") : jiraBase);
    return issues.map((is) => {
      const f = is.fields || {};
      const statusName = cfg.statusBy === "field" && cfg.statusField ? val(f[cfg.statusField]) : val(f.status);
      const b = T.bucketFor(statusName, cfg);
      const proj = val(f.project && (f.project.key || f.project.name)) || String(is.key || "").split("-")[0];
      let pf;
      if (cfg.portfolioBy === "project") pf = proj;
      else if (cfg.portfolioBy === "component") pf = vals(f.components)[0];
      else if (cfg.portfolioBy === "label") pf = vals(f.labels).find((l) => pmap[l.toLowerCase()]) || "";
      else if (cfg.portfolioBy === "field") pf = val(f[cfg.portfolioField]);
      else pf = "All tests";
      pf = pmap[String(pf || "").toLowerCase()] || pf || "Unassigned";
      let topic;
      if (cfg.topicBy === "component") topic = vals(f.components)[0];
      else if (cfg.topicBy === "label") topic = vals(f.labels)[0];
      else if (cfg.topicBy === "fixVersion") topic = vals(f.fixVersions)[0];
      else if (cfg.topicBy === "field") topic = val(f[cfg.topicField]);
      else topic = "General";
      let src;
      if (cfg.autoBy === "label") src = vals(f.labels);
      else if (cfg.autoBy === "component") src = vals(f.components);
      else if (cfg.autoBy === "issuetype") src = vals(f.issuetype);
      else if (cfg.autoBy === "field") src = vals(f[cfg.autoField]).concat(String(val(f[cfg.autoField])).split(/[,;]/).map((x) => x.trim()));
      else src = [];
      src = lc(src);
      const auto = src.some((x) => autoV.includes(x)) ? "automated" : src.some((x) => candV.includes(x)) ? "candidate" : "manual";
      const toIso = (s) => { if (!s) return ""; const t = Date.parse(s); return isNaN(t) ? String(s) : new Date(t).toISOString().slice(0, 10); };
      return {
        key: String(is.key || ""), summary: val(f.summary), status: statusName || "(none)", bucket: b.bucket, mapped: b.mapped,
        priority: val(f.priority) || "None", portfolio: pf, topic: topic || "Unassigned", automation: auto, type: val(f.issuetype),
        assignee: val(f.assignee) || "Unassigned", labels: vals(f.labels).join(", "), components: vals(f.components).join(", "),
        created: toIso(f.created), updated: toIso(f.updated), url: base && is.key ? base + "/browse/" + is.key : "",
      };
    });
  };

  // ------------------------------------------------------------ counting
  T.count = function (cases) {
    const b = {}; BUCKET_IDS.forEach((id) => (b[id] = 0));
    let auto = 0, cand = 0, autoExec = 0, autoPass = 0, manExec = 0, manPass = 0;
    cases.forEach((c) => {
      b[c.bucket]++;
      const ex = c.bucket === "passed" || c.bucket === "failed";
      if (c.automation === "automated") { auto++; if (ex) { autoExec++; if (c.bucket === "passed") autoPass++; } } else { if (c.automation === "candidate") cand++; if (ex) { manExec++; if (c.bucket === "passed") manPass++; } }
    });
    const total = cases.length, planned = total - b.skipped, designed = planned - b.draft, executed = b.passed + b.failed;
    return {
      total, planned, designed, executed, b, passed: b.passed, failed: b.failed, blocked: b.blocked, ready: b.ready, draft: b.draft, skipped: b.skipped,
      execPct: planned ? executed / planned : null, passRate: executed ? b.passed / executed : null,
      automated: auto, candidates: cand, manual: total - auto, autoPct: planned ? auto / total : null,
      autoPassRate: autoExec ? autoPass / autoExec : null, manPassRate: manExec ? manPass / manExec : null,
    };
  };
  T.group = function (cases, fn) { const m = new Map(); cases.forEach((c) => { const k = fn(c); if (!m.has(k)) m.set(k, []); m.get(k).push(c); }); return m; };
  T.filter = function (cases, f) {
    f = f || {};
    const q = (f.q || "").toLowerCase();
    return cases.filter((c) =>
      (!f.portfolio || f.portfolio === "All" || c.portfolio === f.portfolio) && (!f.bucket || c.bucket === f.bucket) && (!f.topic || c.topic === f.topic) &&
      (!f.priority || c.priority === f.priority) && (!f.automation || c.automation === f.automation) && (!f.status || c.status === f.status) &&
      (!q || (c.key + " " + c.summary + " " + c.topic + " " + c.assignee + " " + c.labels).toLowerCase().includes(q)));
  };
  T.statuses = function (cases) {
    const m = new Map();
    cases.forEach((c) => { const s = m.get(c.status) || { name: c.status, count: 0, bucket: c.bucket, mapped: c.mapped }; s.count++; m.set(c.status, s); });
    return Array.from(m.values()).sort((a, b) => b.count - a.count);
  };

  // ------------------------------------------------------------ state, persistence, history
  T.state = { cases: [], pulledAt: null, source: null, jql: "", history: [] };
  T.has = () => T.state.cases.length > 0;

  const DB = "ats-tests";
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore("s"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  const persist = () => { if (typeof indexedDB === "undefined") return Promise.resolve(); return idb().then((db) => { db.transaction("s", "readwrite").objectStore("s").put(T.state, "tests"); }).catch((e) => console.warn("Could not save test data", e)); };
  T.restore = async function () {
    try {
      const db = await idb();
      const s = await new Promise((res) => { const q = db.transaction("s").objectStore("s").get("tests"); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
      if (s && Array.isArray(s.cases)) T.state = Object.assign({ cases: [], pulledAt: null, source: null, jql: "", history: [] }, s);
    } catch (e) { /* no stored test data */ }
    T.applyFeed();
    return T.has();
  };
  // Confluence page list shown on the Test Management > Documentation tab
  T.setDocs = function (pages) { T.state.docs = { pages, fetchedAt: new Date().toISOString() }; persist(); ATS.emit("tests"); ATS.emit("data"); };
  // after the status mapping changes: recompute every test case's bucket from its Jira status (keeps the pull time)
  T.remapStatuses = function () {
    const cfg = S.get("tests");
    T.state.cases.forEach((c) => { const b = T.bucketFor(c.status, cfg); c.bucket = b.bucket; c.mapped = b.mapped; });
    T.setCases(T.state.cases, { source: T.state.source, pulledAt: T.state.pulledAt, jql: T.state.jql });
  };
  T.clear = async function () { T.state = { cases: [], pulledAt: null, source: null, jql: "", history: [] }; await persist(); T.applyFeed(); ATS.emit("tests"); ATS.emit("data"); };

  const histRows = (cases) => {
    const rows = [];
    T.group(cases, (c) => c.portfolio + "\u0001" + c.topic).forEach((arr, k) => { const [pf, topic] = k.split("\u0001"), n = T.count(arr); rows.push([pf, topic, n.planned, n.designed, n.passed, n.failed, n.blocked, n.automated]); });
    return rows;
  };
  // replace the test data (live pull, imported file or snapshot) and remember today's counts for the trend and the KPI feed
  T.setCases = function (cases, meta) {
    meta = meta || {};
    const when = meta.pulledAt || new Date().toISOString();
    T.state.cases = cases; T.state.pulledAt = when; T.state.source = meta.source || "jira"; T.state.jql = meta.jql || "";
    if (meta.history) T.state.history = meta.history.slice(-400);
    const day = when.slice(0, 10), rows = histRows(cases);
    T.state.history = T.state.history.filter((h) => h.date !== day).concat([{ date: day, rows }]).sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-400);
    persist();
    T.applyFeed();
    ATS.emit("tests");
    ATS.emit("data");
    return cases.length;
  };

  // ------------------------------------------------------------ the KPI feed
  // One row per (portfolio, topic, week): the latest saved counts for that week. Same shape as a Topic_Progress row.
  T.feedRows = function () {
    const byWeek = new Map();
    T.state.history.forEach((h) => byWeek.set(D.weekEnding(h.date), h));    // later dates in a week replace earlier ones
    const out = [];
    byWeek.forEach((h, we) => h.rows.forEach((r) => out.push({ row: null, weekEnding: we, topic: r[1], phase: "Jira", planned: r[2], designed: r[3], passed: r[4], failed: r[5], blocked: r[6], comments: "From Jira", source: "jira", _pf: r[0] })));
    return out;
  };
  // Replaces Jira-sourced rows in each loaded portfolio's Topic_Progress (Excel rows are never touched). Silent: callers emit.
  T.applyFeed = function () {
    const on = S.get("tests.feedKpi") && T.has(), rows = on ? T.feedRows() : [];
    Object.keys(ATS.store.portfolios || {}).forEach((name) => {
      const p = ATS.store.portfolios[name], k = p && p.kpi;
      if (!k || !k.topicProgress) return;
      const base = k.topicProgress.filter((r) => r.source !== "jira");
      const mine = rows.filter((r) => r._pf.toLowerCase() === name.toLowerCase()).map((r) => { const c = Object.assign({}, r); delete c._pf; return c; });
      k.topicProgress = mine.length ? base.concat(mine).sort((a, b) => (a.weekEnding < b.weekEnding ? -1 : a.weekEnding > b.weekEnding ? 1 : 0)) : base;
    });
  };
  T.feedSummary = function () {
    const names = new Set(ATS.portfolioNames().map((n) => n.toLowerCase()));
    const pfs = Array.from(new Set(T.state.cases.map((c) => c.portfolio)));
    return { matched: pfs.filter((p) => names.has(p.toLowerCase())), unmatched: pfs.filter((p) => !names.has(p.toLowerCase())) };
  };
  ATS.on("data", () => T.applyFeed());     // a freshly loaded folder replaces the portfolios: put the Jira rows back

  // ------------------------------------------------------------ import: Jira REST JSON, Jira CSV export, snapshot workbook
  T.parseCsv = function (text) {
    const rows = []; let row = [], cur = "", q = false;
    text = String(text).replace(/^﻿/, "");
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"') { if (text[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += ch; }
      else if (ch === '"') q = true;
      else if (ch === ",") { row.push(cur); cur = ""; }
      else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some((x) => x !== "")) rows.push(row); row = []; }
      else cur += ch;
    }
    if (cur !== "" || row.length) { row.push(cur); if (row.some((x) => x !== "")) rows.push(row); }
    return rows;
  };
  // Jira "Export → CSV (all fields)" -> issue-like objects. Repeated columns (Labels, Component/s) are joined; any other column is available by its header name.
  T.issuesFromCsv = function (text) {
    const rows = T.parseCsv(text);
    if (rows.length < 2) throw new Error("The CSV has no data rows.");
    const head = rows[0].map((h) => h.trim()), idx = (...names) => head.map((h, i) => (names.includes(h.toLowerCase()) ? i : -1)).filter((i) => i >= 0);
    const col = (r, ...names) => idx(...names).map((i) => (r[i] || "").trim()).filter(Boolean);
    if (!idx("issue key", "key").length) throw new Error('The CSV has no "Issue key" column. Export from Jira with "Export → CSV (all fields)".');
    return rows.slice(1).map((r) => {
      const f = {
        summary: col(r, "summary")[0] || "", status: { name: col(r, "status")[0] || "" }, priority: { name: col(r, "priority")[0] || "" },
        labels: col(r, "labels"), components: col(r, "component/s", "components").map((n) => ({ name: n })), fixVersions: col(r, "fix version/s", "fix versions").map((n) => ({ name: n })),
        assignee: { displayName: col(r, "assignee")[0] || "" }, issuetype: { name: col(r, "issue type", "issuetype")[0] || "" },
        project: { key: col(r, "project key")[0] || "" }, created: col(r, "created")[0] || "", updated: col(r, "updated")[0] || "",
      };
      head.forEach((h, i) => { if (!(h in f) && r[i] != null && r[i] !== "") f[h] = f[h] ? f[h] + ", " + r[i] : r[i]; });
      return { key: col(r, "issue key", "key")[0], fields: f };
    }).filter((is) => is.key);
  };
  T.issuesFromJson = function (obj) {
    const arr = Array.isArray(obj) ? obj : obj && obj.issues;
    if (!Array.isArray(arr)) throw new Error("This JSON has no issues list. Use the response of /rest/api/2/search.");
    return arr;
  };

  // ------------------------------------------------------------ snapshot workbook (kept in the SharePoint folder so clients see the same numbers)
  const HEAD = ["Key", "Summary", "Status", "Bucket", "Priority", "Portfolio", "Topic", "Automation", "Type", "Assignee", "Labels", "Components", "Created", "Updated", "URL"];
  T.toWorkbook = function () {
    const st = T.state, X = window.XLSX;
    const wb = X.utils.book_new();
    const cases = [HEAD].concat(st.cases.map((c) => [c.key, c.summary, c.status, c.bucket, c.priority, c.portfolio, c.topic, c.automation, c.type, c.assignee, c.labels, c.components, c.created, c.updated, c.url]));
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(cases), "Test_Cases");
    const hist = [["Date", "Portfolio", "Topic", "TCs Planned", "TCs Designed", "Passed", "Failed", "Blocked", "Automated"]];
    st.history.forEach((h) => h.rows.forEach((r) => hist.push([h.date, r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7]])));
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(hist), "Test_History");
    const info = [["Field", "Value"], ["Source", st.source || ""], ["Pulled at", st.pulledAt || ""], ["JQL", st.jql || ""], ["Test cases", st.cases.length],
      ["Note", "Written by the ATS dashboard (Test Management → Export snapshot). Put this file in the same folder as the other workbooks; Load program folder reads it. Do not rename the sheets."]];
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(info), "Test_Info");
    return wb;
  };
  T.download = (name) => window.XLSX.writeFile(T.toWorkbook(), name || "ATS_Test_Management.xlsx");
  T.detect = (wb) => !!(wb && wb.SheetNames && wb.SheetNames.includes("Test_Cases") && wb.SheetNames.includes("Test_History"));
  T.parse = function (wb) {
    const X = window.XLSX, rows = (n) => X.utils.sheet_to_json(wb.Sheets[n], { defval: "" });
    const pick = (r, k) => { const key = Object.keys(r).find((x) => x.toLowerCase() === k.toLowerCase()); return key == null ? "" : r[key]; };
    const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || ""));
    const cases = rows("Test_Cases").map((r) => ({
      key: String(pick(r, "Key")), summary: String(pick(r, "Summary")), status: String(pick(r, "Status")) || "(none)", bucket: BUCKET_IDS.includes(String(pick(r, "Bucket")).toLowerCase()) ? String(pick(r, "Bucket")).toLowerCase() : T.bucketFor(pick(r, "Status"), S.get("tests")).bucket,
      mapped: true, priority: String(pick(r, "Priority")) || "None", portfolio: String(pick(r, "Portfolio")) || "Unassigned", topic: String(pick(r, "Topic")) || "Unassigned",
      automation: ["automated", "candidate", "manual"].includes(String(pick(r, "Automation")).toLowerCase()) ? String(pick(r, "Automation")).toLowerCase() : "manual",
      type: String(pick(r, "Type")), assignee: String(pick(r, "Assignee")) || "Unassigned", labels: String(pick(r, "Labels")), components: String(pick(r, "Components")),
      created: iso(pick(r, "Created")), updated: iso(pick(r, "Updated")), url: String(pick(r, "URL")),
    })).filter((c) => c.key);
    const byDate = new Map();
    rows("Test_History").forEach((r) => {
      const d = iso(pick(r, "Date")).slice(0, 10); if (!d) return;
      if (!byDate.has(d)) byDate.set(d, []);
      byDate.get(d).push([String(pick(r, "Portfolio")), String(pick(r, "Topic")), +pick(r, "TCs Planned") || 0, +pick(r, "TCs Designed") || 0, +pick(r, "Passed") || 0, +pick(r, "Failed") || 0, +pick(r, "Blocked") || 0, +pick(r, "Automated") || 0]);
    });
    const history = Array.from(byDate, ([date, hr]) => ({ date, rows: hr })).sort((a, b) => (a.date < b.date ? -1 : 1));
    const info = {}; rows("Test_Info").forEach((r) => { info[String(pick(r, "Field"))] = pick(r, "Value"); });
    return { cases, history, pulledAt: info["Pulled at"] ? String(info["Pulled at"]) : null, jql: String(info.JQL || ""), source: "snapshot" };
  };
  // a snapshot workbook found in the loaded folder (or chosen by hand) becomes the test data
  T.adoptSnapshot = function (parsed) {
    T.state.history = parsed.history || [];
    return T.setCases(parsed.cases, { source: "snapshot", pulledAt: parsed.pulledAt || (parsed.history.length ? parsed.history[parsed.history.length - 1].date + "T00:00:00.000Z" : null), jql: parsed.jql, history: parsed.history });
  };
})();
