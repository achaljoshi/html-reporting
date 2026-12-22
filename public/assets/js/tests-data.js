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
      else if (cfg.topicBy === "label") { const own = lc(cfg.topicLabels || []), ls = vals(f.labels); topic = ls.find((l) => own.includes(l.toLowerCase())) || ls[0]; }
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
  // ------------------------------------------------------------ readiness against targets (percent numbers, e.g. {pass:85, exec:80})
  // each criterion: met -> "ok"; missed by up to 15 points -> "near"; further -> "far". The overall level is the worst one.
  const RANK = { ok: 0, near: 1, far: 2 };
  const crit = (have, want) => (have == null ? "far" : want - have * 100 <= 0 ? "ok" : want - have * 100 <= 15 ? "near" : "far");
  T.health = function (c, tg) {
    tg = tg || { pass: 85, exec: 80 };
    if (!c.planned) return { level: "none", exec: "far", pass: "far" };
    if (!c.executed) return { level: "none", exec: crit(c.execPct, tg.exec), pass: "far" };      // nothing run yet: not started, not "failing"
    const e = crit(c.execPct, tg.exec), p = crit(c.passRate, tg.pass);
    return { level: RANK[e] >= RANK[p] ? e : p, exec: e, pass: p };
  };
  // colour of a health-map tile. mode "target": both targets (passing but not yet fully run is its own "early" state);
  // "pass": pass rate only; "run": execution only
  T.tileLevel = function (n, tg, mode) {
    if (!n.planned) return "none";
    if (mode === "run") return crit(n.execPct, tg.exec);
    if (mode === "pass") return n.executed ? crit(n.passRate, tg.pass) : "none";
    const h = T.health(n, tg);
    return h.level !== "none" && h.pass === "ok" && h.exec !== "ok" ? "early" : h.level;
  };
  // overall verdict + the reasons, and the topics that need attention (worst first)
  T.readiness = function (cases, tg) {
    tg = tg || { pass: 85, exec: 80 };
    const c = T.count(cases), h = T.health(c, tg), reasons = [];
    if (c.planned) {
      reasons.push(`Executed ${Math.round((c.execPct || 0) * 100)}% of planned tests (target ${tg.exec}%)`);
      if (c.executed) reasons.push(`Pass rate ${Math.round((c.passRate || 0) * 100)}% of executed (target ${tg.pass}%)`);
      if (c.failed || c.blocked) reasons.push(`${c.failed} failed, ${c.blocked} blocked`);
    }
    const topics = Array.from(T.group(cases, (x) => x.topic)).map(([name, arr]) => { const n = T.count(arr); return { name, n, h: T.health(n, tg), tests: arr.length }; });
    const attention = topics.filter((t) => t.n.planned && (t.h.level === "far" || t.h.level === "near"))
      .sort((a, b) => RANK[b.h.level] - RANK[a.h.level] || (b.n.failed + b.n.blocked) - (a.n.failed + a.n.blocked) || (a.n.execPct || 0) - (b.n.execPct || 0));
    const label = { ok: "On track", near: "At risk", far: "Off track", none: c.planned ? "Not started" : "No tests" }[h.level];
    return { level: h.level, label, c, reasons, topics, attention, score: c.planned ? c.passed / c.planned : null };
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
  // one state per dashboard ("board"); T.state is always the active board's state
  const blankState = () => ({ cases: [], pulledAt: null, source: null, jql: "", history: [] });
  T.boards = { all: blankState() };
  T.boardId = "all";
  T.state = T.boards.all;
  T.has = () => T.state.cases.length > 0;
  T.use = (id) => { T.boardId = id || "all"; T.state = T.boards[T.boardId] || (T.boards[T.boardId] = blankState()); return T.state; };
  T.board = (id) => T.boards[id] || null;
  T.allCases = () => Object.keys(T.boards).reduce((a, k) => a.concat(T.boards[k].cases), []);
  T.dropBoard = (id) => { delete T.boards[id]; if (T.boardId === id) T.use(Object.keys(T.boards)[0] || "all"); persist(); };

  const DB = "ats-tests";
  const idb = () => new Promise((res, rej) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore("s"); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  let lastSave = Promise.resolve();
  let savesInFlight = 0;
  T.savePending = () => savesInFlight > 0;
  // the current save promise, exposed so an importer can await the save its setCases
  // started and stop claiming success when it failed (issue #47; adoptSnapshot below
  // already awaits the same promise internally)
  T.lastSave = () => lastSave;
  const persist = () => {
    if (typeof indexedDB === "undefined") return Promise.resolve();
    savesInFlight++;
    // resolves only when the transaction completes (a put that was merely issued is not durable
    // yet), and rejects on failure so awaiters (the folder-load path) can warn that the boards
    // will not be there next visit; the side branch below keeps the rejection handled (and
    // logged) for the fire-and-forget callers (Jira pull, setDocs, dropBoard)
    lastSave = idb().then((db) => new Promise((res, rej) => {
      const tx = db.transaction("s", "readwrite");
      tx.oncomplete = () => res();
      tx.onerror = () => rej(tx.error || new Error("IndexedDB transaction failed"));
      tx.onabort = () => rej(tx.error || new Error("IndexedDB transaction was aborted"));
      tx.objectStore("s").put(T.boards, "boards");
    }));
    lastSave.then(
      () => { savesInFlight--; },
      (e) => { savesInFlight--; console.warn("Could not save test data", e); }
    );
    return lastSave;
  };
  T.restore = async function () {
    try {
      const db = await idb();
      const get = (k) => new Promise((res) => { const q = db.transaction("s").objectStore("s").get(k); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); });
      let boards = await get("boards");
      if (!boards) { const old = await get("tests"); if (old && Array.isArray(old.cases)) boards = { all: old }; }    // data saved before dashboards existed
      if (boards && typeof boards === "object") {
        T.boards = {};
        Object.keys(boards).forEach((id) => { const b = boards[id]; if (b && Array.isArray(b.cases)) T.boards[id] = Object.assign(blankState(), b); });
        if (!Object.keys(T.boards).length) T.boards = { all: blankState() };
      }
    } catch (e) { /* no stored test data */ }
    T.use(ATS.dash ? ATS.dash.activeId() : "all");
    T.applyFeed();
    return T.allCases().length > 0;
  };
  // Confluence page list shown on the Test Management > Documentation tab
  T.docsData = () => T.state.docs || (Object.keys(T.boards).map((k) => T.boards[k].docs).find(Boolean) || null);
  T.setDocs = function (pages) { T.state.docs = { pages, fetchedAt: new Date().toISOString() }; persist(); ATS.emit("tests"); ATS.emit("data"); };
  // after the status mapping changes: recompute every test case's bucket from its Jira status (keeps the pull time)
  T.remapStatuses = function () {
    const cfg = S.get("tests"), keep = T.boardId;
    Object.keys(T.boards).forEach((id) => {
      const b = T.boards[id]; if (!b.cases.length) return;
      b.cases.forEach((c) => { const m = T.bucketFor(c.status, cfg); c.bucket = m.bucket; c.mapped = m.mapped; });
      T.use(id); T.setCases(b.cases, { source: b.source, pulledAt: b.pulledAt, jql: b.jql });
    });
    T.use(keep);
  };
  T.clear = async function () { T.boards[T.boardId] = blankState(); T.use(T.boardId); await persist(); T.applyFeed(); ATS.emit("tests"); ATS.emit("data"); };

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
  // the Weekly Report is fed from ONE dashboard (Settings → Test mapping); by default the first one
  T.feedBoard = function () {
    const list = ATS.dash ? ATS.dash.list() : [], pick = S.get("tests.feedDashboard");
    const id = (list.find((d) => d.id === pick) || list[0] || { id: "all" }).id;
    return T.boards[id] || null;
  };
  T.feedRows = function () {
    const b = T.feedBoard(), byWeek = new Map();
    if (!b) return [];
    b.history.forEach((h) => byWeek.set(D.weekEnding(h.date), h));    // later dates in a week replace earlier ones
    const out = [];
    byWeek.forEach((h, we) => h.rows.forEach((r) => out.push({ row: null, weekEnding: we, topic: r[1], phase: "Jira", planned: r[2], designed: r[3], passed: r[4], failed: r[5], blocked: r[6], comments: "From Jira", source: "jira", _pf: r[0] })));
    return out;
  };
  // Replaces Jira-sourced rows in each loaded portfolio's Topic_Progress (Excel rows are never touched). Silent: callers emit.
  T.applyFeed = function () {
    const fb = T.feedBoard(), on = S.get("tests.feedKpi") && fb && fb.cases.length > 0, rows = on ? T.feedRows() : [];
    Object.keys(ATS.store.portfolios || {}).forEach((name) => {
      const p = ATS.store.portfolios[name], k = p && p.kpi;
      if (!k || !k.topicProgress) return;
      const base = k.topicProgress.filter((r) => r.source !== "jira");
      const mine = rows.filter((r) => r._pf.toLowerCase() === name.toLowerCase()).map((r) => { const c = Object.assign({}, r); delete c._pf; return c; });
      k.topicProgress = mine.length ? base.concat(mine).sort((a, b) => (a.weekEnding < b.weekEnding ? -1 : a.weekEnding > b.weekEnding ? 1 : 0)) : base;
    });
  };
  T.feedSummary = function () {
    const names = new Set(ATS.portfolioNames().map((n) => n.toLowerCase())), fb = T.feedBoard();
    const pfs = Array.from(new Set((fb ? fb.cases : []).map((c) => c.portfolio)));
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
  const HEAD = ["Key", "Summary", "Status", "Bucket", "Priority", "Portfolio", "Topic", "Automation", "Type", "Assignee", "Labels", "Components", "Created", "Updated", "URL", "Dashboard"];
  // one workbook for every dashboard: Test_Cases / Test_History carry a Dashboard column, Test_Dashboards holds the definitions + pull details
  T.toWorkbook = function () {
    const X = window.XLSX, wb = X.utils.book_new();
    const ids = Object.keys(T.boards).filter((id) => T.boards[id].cases.length);
    const defOf = (id) => (ATS.dash && ATS.dash.get(id)) || { id, name: id };
    const cases = [HEAD], hist = [["Date", "Portfolio", "Topic", "TCs Planned", "TCs Designed", "Passed", "Failed", "Blocked", "Automated", "Dashboard"]];
    const dash = [["Id", "Name", "Definition", "Pulled at", "Source", "JQL", "Test cases"]];
    ids.forEach((id) => {
      const b = T.boards[id], d = defOf(id);
      b.cases.forEach((c) => cases.push([c.key, c.summary, c.status, c.bucket, c.priority, c.portfolio, c.topic, c.automation, c.type, c.assignee, c.labels, c.components, c.created, c.updated, c.url, id]));
      b.history.forEach((h) => h.rows.forEach((r) => hist.push([h.date, r[0], r[1], r[2], r[3], r[4], r[5], r[6], r[7], id])));
      const def = JSON.parse(JSON.stringify(d)); delete def.origin;
      dash.push([id, d.name, JSON.stringify(def), b.pulledAt || "", b.source || "", b.jql || "", b.cases.length]);
    });
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(cases), "Test_Cases");
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(hist), "Test_History");
    const first = ids.length ? T.boards[ids[0]] : blankState();
    const info = [["Field", "Value"], ["Source", first.source || ""], ["Pulled at", first.pulledAt || ""], ["JQL", first.jql || ""], ["Test cases", cases.length - 1], ["Dashboards", ids.length],
      ["Note", "Written by the ATS dashboard (Test Management → Export snapshot). Put this file in the same folder as the other workbooks; Load program folder reads it. Do not rename the sheets."]];
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(info), "Test_Info");
    X.utils.book_append_sheet(wb, X.utils.aoa_to_sheet(dash), "Test_Dashboards");
    return wb;
  };
  T.download = (name) => window.XLSX.writeFile(T.toWorkbook(), name || "ATS_Test_Management.xlsx");
  T.detect = (wb) => !!(wb && wb.SheetNames && wb.SheetNames.includes("Test_Cases") && wb.SheetNames.includes("Test_History"));
  T.parse = function (wb) {
    const X = window.XLSX, rows = (n) => (wb.Sheets[n] ? X.utils.sheet_to_json(wb.Sheets[n], { defval: "" }) : []);
    const pick = (r, k) => { const key = Object.keys(r).find((x) => x.toLowerCase() === k.toLowerCase()); return key == null ? "" : r[key]; };
    const iso = (v) => (v instanceof Date ? v.toISOString().slice(0, 10) : String(v || ""));
    const boards = new Map(), board = (id) => { if (!boards.has(id)) boards.set(id, { id, name: "", def: null, cases: [], history: [], pulledAt: null, source: "snapshot", jql: "" }); return boards.get(id); };
    rows("Test_Cases").forEach((r) => {
      const key = String(pick(r, "Key")); if (!key) return;
      board(String(pick(r, "Dashboard")) || "all").cases.push({
        key, summary: String(pick(r, "Summary")), status: String(pick(r, "Status")) || "(none)", bucket: BUCKET_IDS.includes(String(pick(r, "Bucket")).toLowerCase()) ? String(pick(r, "Bucket")).toLowerCase() : T.bucketFor(pick(r, "Status"), S.get("tests")).bucket,
        mapped: true, priority: String(pick(r, "Priority")) || "None", portfolio: String(pick(r, "Portfolio")) || "Unassigned", topic: String(pick(r, "Topic")) || "Unassigned",
        automation: ["automated", "candidate", "manual"].includes(String(pick(r, "Automation")).toLowerCase()) ? String(pick(r, "Automation")).toLowerCase() : "manual",
        type: String(pick(r, "Type")), assignee: String(pick(r, "Assignee")) || "Unassigned", labels: String(pick(r, "Labels")), components: String(pick(r, "Components")),
        created: iso(pick(r, "Created")), updated: iso(pick(r, "Updated")), url: String(pick(r, "URL")),
      });
    });
    const byDate = new Map();
    rows("Test_History").forEach((r) => {
      const d = iso(pick(r, "Date")).slice(0, 10); if (!d) return;
      const id = String(pick(r, "Dashboard")) || "all", k = id + "\u0001" + d;
      if (!byDate.has(k)) byDate.set(k, { id, date: d, rows: [] });
      byDate.get(k).rows.push([String(pick(r, "Portfolio")), String(pick(r, "Topic")), +pick(r, "TCs Planned") || 0, +pick(r, "TCs Designed") || 0, +pick(r, "Passed") || 0, +pick(r, "Failed") || 0, +pick(r, "Blocked") || 0, +pick(r, "Automated") || 0]);
    });
    byDate.forEach((h) => board(h.id).history.push({ date: h.date, rows: h.rows }));
    boards.forEach((b) => b.history.sort((x, y) => (x.date < y.date ? -1 : 1)));
    const info = {}; rows("Test_Info").forEach((r) => { info[String(pick(r, "Field"))] = pick(r, "Value"); });
    rows("Test_Dashboards").forEach((r) => {
      const id = String(pick(r, "Id")), b = board(id);
      b.name = String(pick(r, "Name")); b.pulledAt = pick(r, "Pulled at") ? String(pick(r, "Pulled at")) : null; b.jql = String(pick(r, "JQL"));
      try { b.def = JSON.parse(String(pick(r, "Definition"))); } catch (e) { b.def = null; }
    });
    const list = Array.from(boards.values());
    list.forEach((b) => { if (!b.pulledAt) b.pulledAt = (info["Pulled at"] && b.id === list[0].id ? String(info["Pulled at"]) : null) || (b.history.length ? b.history[b.history.length - 1].date + "T00:00:00.000Z" : null); if (!b.jql && b.id === list[0].id) b.jql = String(info.JQL || ""); });
    const total = list.reduce((n, b) => n + b.cases.length, 0);
    return { boards: list, total, cases: list.length ? list[0].cases : [], history: list.length ? list[0].history : [], pulledAt: list.length ? list[0].pulledAt : null, jql: list.length ? list[0].jql : "", source: "snapshot" };
  };
  // a snapshot workbook found in the loaded folder (or chosen by hand) becomes the test data for each dashboard it contains.
  // Dashboard definitions in it are added as shared ones (they never replace a dashboard you edited yourself).
  T.adoptSnapshot = function (parsed) {
    const keep = T.boardId;
    const saveBefore = lastSave;
    if (ATS.dash) ATS.dash.importDefs(parsed.boards.filter((b) => b.def).map((b) => Object.assign({}, b.def, { id: b.id })), "shared");
    parsed.boards.forEach((b) => {
      if (ATS.dash && !ATS.dash.get(b.id)) ATS.dash.importDefs([{ id: b.id, name: b.name || b.id }], "shared");
      T.use(b.id);
      T.state.history = b.history;
      T.setCases(b.cases, { source: "snapshot", pulledAt: b.pulledAt || null, jql: b.jql, history: b.history });
    });
    T.use(ATS.dash && ATS.dash.get(keep) ? keep : (ATS.dash ? ATS.dash.activeId() : keep));
    // resolves to the case total once the boards are durably saved, so the folder-load
    // path can await it before signalling the load is complete; rejects if that save
    // fails, so the load path can warn instead of claiming success. With no boards no
    // setCases ran and lastSave is still an earlier save's promise: resolve at once
    // rather than reporting that save's outcome (e.g. its failure) as this snapshot's
    return lastSave === saveBefore ? Promise.resolve(parsed.total) : lastSave.then(() => parsed.total);
  };
})();
