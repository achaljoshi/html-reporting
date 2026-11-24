/* ============================================================
   Test dashboards: named views of the Jira test cases, each with its own way of finding them (labels / projects / JQL),
   its own grouping and its own targets. ATS.dash holds the DEFINITIONS only (never tokens, never test data).
   Where definitions live (a published page has no server, so nothing can be written back to it):
     1. this browser (localStorage) - automatic, per person
     2. a shared file: Export dashboards -> dashboards.json, committed next to index.html (the Pages build adds it) so every visitor gets it
     3. inside the snapshot workbook (sheet Test_Dashboards) kept in the SharePoint folder with the Excel files
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const S = ATS.settings;
  const D = (ATS.dash = {});
  const KEY = "ats_dashboards_v1";
  D.COLORS = ["#0ea5a0", "#6366f1", "#f5a524", "#ec4899", "#38bdf8", "#22c55e", "#8b5cf6", "#f97316"];
  D.TOPIC_BY = ["", "component", "label", "fixVersion", "field", "none"];     // "" = use the Settings mapping

  const area = () => { try { return window.localStorage || null; } catch (e) { return null; } };
  const read = () => { try { const a = area(); return a ? JSON.parse(a.getItem(KEY) || "null") : null; } catch (e) { return null; } };
  const write = () => { try { const a = area(); if (a) a.setItem(KEY, JSON.stringify(st)); } catch (e) { /* storage blocked: lasts for this page view */ } };

  const str = (v, n) => String(v == null ? "" : v).trim().slice(0, n || 400);
  const num = (v, lo, hi, d) => { const x = Math.round(Number(v)); return isFinite(x) && x >= lo && x <= hi ? x : d; };
  const slug = (s) => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);

  const blank = (over) => Object.assign({
    id: "", name: "New dashboard", description: "", color: D.COLORS[0], origin: "local",
    source: { mode: "builder", projects: "", issueTypes: "Test", labels: "", labelMode: "any", components: "", extra: "", jql: "" },
    group: { topicBy: "", topicField: "" },
    targets: { pass: 85, exec: 80 },
  }, over || {});

  // anything that came from a file or a shared page is untrusted: rebuild it field by field
  D.clean = function (d) {
    d = d || {}; const s = d.source || {}, g = d.group || {}, t = d.targets || {};
    const out = blank();
    out.id = slug(d.id) || slug(d.name) || "dashboard";
    out.name = str(d.name, 60) || "Dashboard";
    out.description = str(d.description, 240);
    out.color = /^#[0-9a-f]{6}$/i.test(d.color || "") ? d.color : D.COLORS[0];
    out.origin = d.origin === "shared" ? "shared" : "local";
    out.source = { mode: s.mode === "jql" ? "jql" : "builder", projects: str(s.projects), issueTypes: str(s.issueTypes) || "Test", labels: str(s.labels, 2000), labelMode: s.labelMode === "all" ? "all" : "any", components: str(s.components, 1000), extra: str(s.extra, 1000), jql: str(s.jql, 4000) };
    out.group = { topicBy: D.TOPIC_BY.includes(g.topicBy) ? g.topicBy : "", topicField: str(g.topicField, 80) };
    out.targets = { pass: num(t.pass, 1, 100, 85), exec: num(t.exec, 1, 100, 80) };
    return out;
  };

  const DEFAULT = () => blank({ id: "all", name: "All tests", description: "Every test case found by the JQL in Settings.", source: { mode: "jql", projects: "", issueTypes: "Test", labels: "", labelMode: "any", components: "", extra: "", jql: "" } });
  let st = { active: "all", list: [DEFAULT()] };
  const load = () => {
    const s = read();
    if (s && Array.isArray(s.list) && s.list.length) st = { active: String(s.active || ""), list: s.list.map(D.clean) };
    if (!st.list.some((d) => d.id === st.active)) st.active = st.list[0].id;
  };

  D.list = () => st.list;
  D.get = (id) => st.list.find((d) => d.id === id) || null;
  D.activeId = () => st.active;
  D.active = () => D.get(st.active) || st.list[0];
  D.setActive = (id) => { if (D.get(id)) { st.active = id; write(); ATS.emit("dashboards", id); } };
  D.uniqueId = (name) => { const base = slug(name) || "dashboard"; let id = base, n = 2; while (D.get(id)) id = base + "-" + n++; return id; };
  D.create = (name) => D.clean(blank({ id: D.uniqueId(name || "New dashboard"), name: name || "New dashboard", color: D.COLORS[st.list.length % D.COLORS.length] }));

  // add or replace by id; a saved edit always becomes the user's own ("local") copy
  D.save = function (def) {
    const d = D.clean(Object.assign({}, def, { origin: "local" }));
    const i = st.list.findIndex((x) => x.id === d.id);
    if (i >= 0) st.list[i] = d; else st.list.push(d);
    write(); ATS.emit("dashboards", d.id);
    return d;
  };
  D.remove = function (id) {
    if (st.list.length <= 1) return false;
    st.list = st.list.filter((d) => d.id !== id);
    if (st.active === id) st.active = st.list[0].id;
    if (ATS.tests && ATS.tests.dropBoard) ATS.tests.dropBoard(id);
    write(); ATS.emit("dashboards", st.active);
    return true;
  };
  D.duplicate = (id) => { const d = D.get(id); if (!d) return null; const copy = D.clean(Object.assign({}, JSON.parse(JSON.stringify(d)), { id: D.uniqueId(d.name + " copy"), name: d.name + " (copy)", origin: "local" })); st.list.push(copy); write(); ATS.emit("dashboards", copy.id); return copy; };

  // ------------------------------------------------------------ JQL
  const q = (v) => '"' + String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"') + '"';
  const inList = (field, vals) => (!vals.length ? "" : vals.length === 1 ? `${field} = ${q(vals[0])}` : `${field} in (${vals.map(q).join(", ")})`);
  D.buildJql = function (d) {
    const s = d.source, parts = [];
    const labels = S.list(s.labels);
    parts.push(inList("project", S.list(s.projects)), inList("issuetype", S.list(s.issueTypes)));
    if (labels.length) parts.push(s.labelMode === "all" ? labels.map((l) => `labels = ${q(l)}`).join(" AND ") : inList("labels", labels));
    parts.push(inList("component", S.list(s.components)));
    let extra = String(s.extra || "").trim(), order = "";
    const m = extra.match(/\border\s+by\b[\s\S]*$/i);
    if (m) { order = " " + m[0].trim(); extra = extra.slice(0, m.index).trim(); }
    if (extra) parts.push(/\bor\b/i.test(extra) ? "(" + extra + ")" : extra);
    return parts.filter(Boolean).join(" AND ") + order;
  };
  D.jqlFor = (d) => (d.source.mode === "jql" ? d.source.jql.trim() || String(S.get("jira.jql") || "").trim() : D.buildJql(d));
  // a plain-English reason the dashboard cannot be pulled yet, or "" when it can
  D.problem = function (d) {
    const jql = D.jqlFor(d);
    if (!jql || /project = KEY\b/.test(jql)) return d.source.mode === "jql" ? "Write the JQL for this dashboard (or set the default JQL in Settings)." : "Pick at least one project, label or component, or add your own JQL.";
    return "";
  };
  // the mapping this dashboard uses = Settings mapping, with this dashboard's own topic grouping on top
  D.cfgFor = function (d) {
    const cfg = Object.assign({}, S.get("tests"));
    if (d.group.topicBy) { cfg.topicBy = d.group.topicBy; cfg.topicField = d.group.topicField; }
    cfg.topicLabels = d.source.mode === "builder" ? S.list(d.source.labels).map((x) => x.toLowerCase()) : [];   // topic "by label": prefer one of this dashboard's own labels
    return cfg;
  };

  // ------------------------------------------------------------ files
  D.exportObject = () => ({ app: "ats-dashboards", version: 1, exportedAt: new Date().toISOString(), dashboards: st.list.map((d) => { const c = JSON.parse(JSON.stringify(d)); delete c.origin; return c; }) });
  // origin "shared": from a file/page/snapshot, never overwrites a dashboard the user has edited themselves; force: replace regardless
  D.importDefs = function (defs, origin, force) {
    let added = 0, updated = 0;
    (defs || []).forEach((raw) => {
      const d = D.clean(Object.assign({}, raw, { origin: origin === "shared" ? "shared" : "local" })), cur = D.get(d.id);
      if (!cur) { st.list.push(d); added++; }
      else if (force || cur.origin === "shared") { st.list[st.list.indexOf(cur)] = d; updated++; }
    });
    if (added || updated) { write(); ATS.emit("dashboards", st.active); }
    return { added, updated };
  };
  D.importObject = function (o, origin, force) {
    if (!o || o.app !== "ats-dashboards" || !Array.isArray(o.dashboards)) throw new Error("This is not an ATS dashboards file. Use one written by Export dashboards.");
    return D.importDefs(o.dashboards, origin || "local", force !== false && origin !== "shared");
  };
  // the Pages build adds <meta name="ats-shared-dashboards"> when dashboards.json is committed; only then is it fetched (never from file://)
  D.loadShared = async function () {
    try {
      if (typeof document === "undefined" || !/^https?:$/.test(location.protocol)) return 0;
      const m = document.querySelector('meta[name="ats-shared-dashboards"]');
      if (!m) return 0;
      const res = await fetch(m.getAttribute("content") || "dashboards.json", { cache: "no-store" });
      if (!res.ok) return 0;
      const r = D.importObject(await res.json(), "shared");
      return r.added + r.updated;
    } catch (e) { console.warn("Could not read the shared dashboards file", e); return 0; }
  };
  D.reset = () => { st = { active: "all", list: [DEFAULT()] }; write(); ATS.emit("dashboards", "all"); };

  load();
})();
