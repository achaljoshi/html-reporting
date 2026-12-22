/* ============================================================
   Test Management page: pull test cases from Jira, then explore status and automation with clickable charts.
   Every tile, chart segment and heat-map cell sets a filter; the drill panel shows how many test cases match and lists them.
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const T = ATS.tests, S = ATS.settings, D = ATS.dash, U = ATS.ui, esc = ATS.dom.esc, $ = ATS.dom.$;
  const PALETTE = ["#6366f1", "#0ea5a0", "#f5a524", "#8b5cf6", "#38bdf8", "#ef4444", "#22c55e", "#ec4899", "#94a3b8", "#14b8a6", "#f97316", "#0ea5e9"];
  const TABS = [["overview", "Overview"], ["execution", "Execution"], ["automation", "Automation"], ["cases", "Test cases"], ["docs", "Documentation"]];
  const V = { tab: "overview", pf: "All", f: {}, sort: { k: "key", dir: 1 }, busy: false, progress: "", err: null, charts: [], mapBy: "target", edit: null, isNew: false, hints: [], hintMsg: "" };
  let rootEl = null;

  const pct = (x) => (x == null ? "—" : Math.round(x * 100) + "%");
  const num = (x) => Number(x || 0).toLocaleString("en-GB");
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");
  const fmtDate = (iso) => (iso ? new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" }) : "—");
  const scope = () => T.filter(T.state.cases, { portfolio: V.pf });
  const hasFilter = () => Object.keys(V.f).some((k) => V.f[k]);
  // deferred: a chart click handler must finish before its chart is destroyed by the re-render
const setFilter = (patch, tab) => { V.f = Object.assign({}, patch); if (tab) V.tab = tab; setTimeout(() => { rerender(); const d = $("#tm-drill"); if (d && hasFilter()) d.scrollIntoView({ behavior: "smooth", block: "nearest" }); }, 0); };
  const FNAME = { bucket: "Status", topic: "Topic", priority: "Priority", automation: "Automation", status: "Jira status", q: "Search" };
  const fVal = (k, v) => (k === "bucket" ? T.bucketLabel(v) : k === "automation" ? { automated: "Automated", manual: "Manual (not automated)", candidate: "Automation candidate" }[v] || v : v);

  ATS.testsPage = {
    root: () => rootEl && rootEl.isConnected ? rootEl : null,
    mount(el) {
      el.innerHTML = `<div class="tm-root">
        <div class="sx-head"><div><div class="sx-eyebrow">Quality</div><h2>Test Management</h2><div class="sx-sub" id="tm-sub"></div></div>
          <div class="sx-controls" id="tm-controls"></div></div>
        <div id="tm-alert"></div>
        <div id="tm-boards"></div>
        <div class="tm-tabs" id="tm-tabs"></div>
        <div id="tm-body"></div>
        <div id="tm-drill"></div>
      </div>`;
      rootEl = el.querySelector(".tm-root");
    },
    render,
    openDocs(fetch) { V.tab = "docs"; render(); if (fetch) fetchDocs(); },
  };

  function destroyCharts() { V.charts.forEach((c) => { try { c.destroy(); } catch (e) { /* already gone */ } }); V.charts = []; }
  function rerender() { render(); }

  // ---------------------------------------------------------------- actions
  const switchBoard = (id) => { D.setActive(id); T.use(id); V.f = {}; V.pf = "All"; V.edit = null; render(); };

  // read one dashboard's test cases from Jira into its own board
  async function pullBoard(def, onProgress) {
    const prob = D.problem(def);
    if (prob) throw new ATS.atl.AtlError("config", prob, { svc: "jira" });
    const jql = D.jqlFor(def), cfg = D.cfgFor(def);
    const r = await ATS.atl.jiraSearch(jql, T.requestFields(cfg), onProgress);
    const cases = T.normalise(r.issues, cfg);
    T.use(def.id); T.setCases(cases, { source: "jira", jql });
    return { cases, truncated: r.truncated };
  }
  async function pull(all) {
    if (V.busy) return;
    const jira = S.get("jira");
    if (!jira.baseUrl && !jira.connectorUrl) { ATS.toast("Set up Jira first", "err"); ATS.shell.go("settings"); return; }
    const defs = all === true ? D.list() : [D.active()], failed = [];
    V.busy = true; V.err = null; V.progress = "Connecting to Jira…"; render();
    try {
      for (const def of defs) {
        const tag = defs.length > 1 ? def.name + ": " : "";
        try {
          const r = await pullBoard(def, (d, t) => { V.progress = `${tag}pulled ${d} of ${t} test cases…`; const p = $("#tm-progress"); if (p) p.textContent = V.progress; });
          const unmapped = T.statuses(r.cases).filter((x) => !x.mapped);
          if (defs.length === 1) {
            ATS.toast(`Pulled ${num(r.cases.length)} test cases for "${def.name}"`, "ok");
            if (r.truncated) setTimeout(() => ATS.toast("Stopped at 10,000 test cases. Narrow the dashboard's labels or JQL to get the rest."), 1500);
            if (unmapped.length) setTimeout(() => ATS.toast(`${unmapped.length} Jira status(es) are not mapped yet (shown as Not run). Map them in Settings.`), 2200);
          }
        } catch (e) { if (defs.length === 1) throw e; failed.push(`${def.name}: ${e && e.message || e}`); }
      }
      if (defs.length > 1) { ATS.toast(`Pulled ${defs.length - failed.length} of ${defs.length} dashboards`, failed.length ? "err" : "ok"); if (failed.length) V.err = { title: "Some dashboards could not be pulled", steps: failed }; }
    } catch (e) {
      V.err = e instanceof ATS.atl.AtlError ? ATS.atl.diagnose(e) : { title: "Could not read the test cases", steps: [String(e && e.message || e)] };
    } finally { T.use(D.activeId()); V.busy = false; V.progress = ""; render(); }
  }

  async function importFile(file) {
    if (!file) return;
    try {
      const name = file.name.toLowerCase();
      if (/\.xlsx?$/.test(name)) {
        const wb = window.XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array", cellDates: true });
        if (!T.detect(wb)) throw new Error("This workbook has no Test_Cases and Test_History sheets. Use a file written by Export snapshot, or a Jira CSV/JSON export.");
        const parsed = T.parse(wb);
        try {
          const n = await T.adoptSnapshot(parsed);
          ATS.toast(`Loaded ${num(n)} test cases from ${file.name}`, "ok");
        } catch (saveErr) {
          // the cases are loaded in memory; only the save failed — say so, rather than reporting an import failure
          console.warn("Could not persist imported test data", saveErr);
          ATS.toast(`Loaded ${num(parsed.total)} test cases from ${file.name}, but they could not be saved in this browser, so they will not be here next visit — free up storage and import again`, "err");
        }
      } else {
        const text = await file.text();
        const issues = /\.json$/.test(name) ? T.issuesFromJson(JSON.parse(text)) : T.issuesFromCsv(text);
        const saveBefore = T.lastSave();
        const n = T.setCases(T.normalise(issues, D.cfgFor(D.active())), { source: "file:" + file.name, jql: "" });
        // only claim success once the save has landed (issue #47): if this import started
        // a save, await it — the saveBefore comparison keeps an earlier unrelated save's
        // failure from being misattributed to this import (same pattern as adoptSnapshot)
        let saved = true;
        if (T.lastSave() !== saveBefore) {
          try { await T.lastSave(); } catch (saveErr) { saved = false; console.warn("Could not persist imported test data", saveErr); }
        }
        if (saved) ATS.toast(`Imported ${num(n)} test cases from ${file.name}`, "ok");
        else ATS.toast(`Loaded ${num(n)} test cases from ${file.name}, but they could not be saved in this browser, so they will not be here next visit — free up storage and import again`, "err");
      }
      V.err = null;
    } catch (e) { V.err = { title: "Could not import that file", steps: [String(e.message || e)] }; render(); }
  }

  async function fetchDocs() {
    if (V.busy) return;
    V.busy = true; V.err = null; V.progress = "Reading Confluence…"; render();
    try { const pages = await ATS.atl.confluencePages((n) => { const p = $("#tm-progress"); if (p) p.textContent = `Read ${n} pages…`; }); T.setDocs(pages); ATS.toast(`Found ${pages.length} matching Confluence page(s)`, "ok"); }
    catch (e) { V.err = e instanceof ATS.atl.AtlError ? ATS.atl.diagnose(e) : { title: "Could not read Confluence", steps: [String(e.message || e)] }; }
    finally { V.busy = false; V.progress = ""; render(); }
  }

  function csv(cases) {
    const q = (v) => '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"';
    const head = ["Key", "Summary", "Status", "Bucket", "Priority", "Portfolio", "Topic", "Automation", "Assignee", "Updated", "URL"];
    return [head.map(q).join(",")].concat(cases.map((c) => [c.key, c.summary, c.status, T.bucketLabel(c.bucket), c.priority, c.portfolio, c.topic, c.automation, c.assignee, c.updated, c.url].map(q).join(","))).join("\r\n");
  }
  function downloadCsv(cases, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob(["﻿" + csv(cases)], { type: "text/csv" }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------------------------------------------------------------- render
  function render() {
    if (!rootEl || !rootEl.isConnected) return;
    destroyCharts();
    T.use(D.activeId());
    const st = T.state, has = T.has(), many = D.list().length > 1;
    $("#tm-sub").textContent = has ? `${num(st.cases.length)} test cases · ${st.source === "jira" ? "pulled from Jira" : st.source === "snapshot" ? "from a snapshot file" : "imported from " + String(st.source || "").replace(/^file:/, "")} ${fmtDate(st.pulledAt)}` : "Pull your test cases from Jira, or load a snapshot or Jira export";
    const pfs = Array.from(new Set(st.cases.map((c) => c.portfolio))).sort();
    $("#tm-controls").innerHTML = `${pfs.length > 1 ? `<label for="tm-pf">Portfolio</label><select id="tm-pf"><option>All</option>${pfs.map((p) => `<option ${p === V.pf ? "selected" : ""}>${esc(p)}</option>`).join("")}</select>` : ""}
      <button class="btn btn-primary" id="tm-pull" ${V.busy ? "disabled" : ""}>${V.busy ? "Working…" : "Pull from Jira"}</button>
      ${many ? `<button class="btn btn-outline" id="tm-pullall" ${V.busy ? "disabled" : ""} title="Pull every dashboard">Pull all</button>` : ""}
      <button class="btn btn-outline" id="tm-import">Import file…</button>
      <button class="btn btn-outline" id="tm-export" ${T.allCases().length ? "" : "disabled"} title="Writes ATS_Test_Management.xlsx with every dashboard and its data: put it in your SharePoint folder so everyone sees the same numbers">Export snapshot</button>
      <input type="file" id="tm-file" accept=".xlsx,.xls,.csv,.json" style="display:none">${ATS.help ? ATS.help.btn("overview", { label: "Setup help" }) : ""}`;
    $("#tm-alert").innerHTML = (V.busy ? `<div class="tm-note" id="tm-progress">${esc(V.progress)}</div>` : "") + (V.err ? `<div class="tm-alert"><b>${esc(V.err.title)}</b><ul>${V.err.steps.map((x) => `<li>${esc(x)}</li>`).join("")}</ul><button class="btn btn-outline btn-sm" id="tm-toset">Open Settings</button> <button class="btn btn-outline btn-sm" id="tm-errx">Dismiss</button></div>` : "");
    $("#tm-boards").innerHTML = boardBar() + (V.edit ? editor() : "");
    $("#tm-tabs").innerHTML = TABS.map(([id, label]) => `<button class="${V.tab === id ? "active" : ""}" data-tab="${id}">${label}</button>`).join("");
    const body = $("#tm-body");
    if (!has && V.tab !== "docs") body.innerHTML = emptyCard();
    else body.innerHTML = ({ overview, execution, automation, cases, docs })[V.tab]();
    wire();
    if (has || V.tab === "docs") drawCharts();
    $("#tm-drill").innerHTML = has && V.tab !== "cases" ? drill() : "";
    wireDrill();
  }

  function emptyCard() {
    const jira = S.get("jira"), ok = jira.baseUrl || jira.connectorUrl, d = D.active();
    return `<div class="card card-pad sx-load-card"><div class="sx-eyebrow">${esc(d.name)}</div><h2 style="margin:6px 0 8px">No test cases yet</h2>
      <p class="text-sub" style="line-height:1.6;margin:0">${ok ? `Jira is configured. Press <b>Pull from Jira</b> to read the test cases for <b>${esc(d.name)}</b>.` : "First set up Jira in <b>Settings</b> (URL and token), then press <b>Pull from Jira</b>."} Use <b>Edit dashboard</b> to choose which labels, projects or JQL this dashboard uses. You can also <b>Import file</b>: a snapshot written by <i>Export snapshot</i>, or a Jira CSV/JSON export. Snapshot files found in your program folder are loaded automatically.</p>
      <div class="row"><button class="btn btn-primary" data-act="pull">Pull from Jira</button><button class="btn btn-outline" data-act="editboard">Edit dashboard</button><button class="btn btn-outline" data-act="settings">Open Settings</button><button class="btn btn-outline" data-act="import">Import file…</button>${ATS.help ? ATS.help.btn("overview", { label: "How to set up" }) : ""}</div></div>`;
  }

  // ---- dashboards: switcher bar and editor
  function boardBar() {
    const act = D.activeId(), cur = D.active();
    const chips = D.list().map((d) => { const b = T.board(d.id), n = b ? b.cases.length : 0; return `<button class="tm-board ${d.id === act ? "active" : ""}" data-board="${esc(d.id)}" style="--c:${d.color}" title="${esc(d.description || d.name)}"><i></i><span>${esc(d.name)}</span><em>${n ? num(n) : "not pulled"}</em></button>`; }).join("");
    return `<div class="tm-boards">${chips}<button class="tm-board add" data-act="newboard">+ New dashboard</button></div>
      <div class="tm-boardinfo"><div>${cur.description ? `<span>${esc(cur.description)}</span> ` : ""}<code title="The JQL used to find this dashboard's test cases">${esc(D.jqlFor(cur) || "No JQL yet")}</code>${cur.origin === "shared" ? ' <span class="tm-shared" title="Came from a shared file. Saving an edit makes it your own copy.">shared</span>' : ""}</div>
      <div class="row"><button class="btn btn-outline btn-sm" data-act="editboard">Edit dashboard</button></div></div>`;
  }
  const knownLabels = () => { const m = new Map(); T.allCases().forEach((c) => String(c.labels || "").split(",").map((x) => x.trim()).filter(Boolean).forEach((l) => m.set(l, (m.get(l) || 0) + 1))); return Array.from(m).sort((a, b) => b[1] - a[1]).slice(0, 24).map((x) => x[0]); };
  function editor() {
    const d = V.edit, s = d.source, g = d.group, t = d.targets, F = (id, label, val, extra) => `<label class="tm-ef"><span>${label}</span><input id="${id}" value="${esc(val)}" ${extra || ""}></label>`;
    const chips = Array.from(new Set(V.hints.concat(knownLabels()))).slice(0, 30).map((l) => `<button type="button" class="tm-lchip" data-label="${esc(l)}">${esc(l)}</button>`).join("");
    return `<div class="card card-pad tm-editor"><div class="tm-ehead"><div><div class="sx-eyebrow">${V.isNew ? "New dashboard" : "Edit dashboard"}</div><h3>${esc(d.name)}</h3></div><button class="btn btn-outline btn-sm" data-act="edcancel">Cancel</button></div>
      <div class="tm-egrid">${F("ed-name", "Name", d.name, 'maxlength="60"')}${F("ed-desc", "What is it for? (optional)", d.description, 'maxlength="240"')}
        <div class="tm-ef"><span>Colour</span><div class="tm-swatches">${D.COLORS.map((c) => `<button type="button" class="tm-sw ${c === d.color ? "on" : ""}" data-color="${c}" style="background:${c}" aria-label="Colour ${c}"></button>`).join("")}</div></div></div>
      <h4>How are its test cases found? ${ATS.help ? ATS.help.btn("queries") : ""}</h4>
      <div class="tm-mode"><label><input type="radio" name="ed-mode" value="builder" ${s.mode === "builder" ? "checked" : ""}> Build from labels, projects and components</label><label><input type="radio" name="ed-mode" value="jql" ${s.mode === "jql" ? "checked" : ""}> Write my own JQL</label></div>
      <div id="ed-builder" ${s.mode === "builder" ? "" : "hidden"}><div class="tm-egrid">${F("ed-projects", "Jira projects", s.projects, 'placeholder="ABC, DEF (empty = any)"')}${F("ed-types", "Issue types", s.issueTypes, 'placeholder="Test"')}
        ${F("ed-labels", "Labels", s.labels, 'placeholder="payments, regression"')}<label class="tm-ef"><span>A test needs</span><select id="ed-lmode"><option value="any" ${s.labelMode === "any" ? "selected" : ""}>any of these labels</option><option value="all" ${s.labelMode === "all" ? "selected" : ""}>all of these labels</option></select></label>
        ${F("ed-components", "Components", s.components, 'placeholder="(optional)"')}${F("ed-extra", "Extra JQL (optional)", s.extra, 'placeholder="priority in (High, Highest)"')}</div>
        <div class="tm-lfind"><div class="tm-lrow"><input id="ed-lq" placeholder="Find labels in Jira…" autocomplete="off"><button type="button" class="btn btn-outline btn-sm" data-act="findlabels">Search Jira</button></div>${V.hintMsg ? `<div class="tm-lmsg">${esc(V.hintMsg)}</div>` : ""}<div class="tm-lchips" id="ed-chips">${chips || '<span class="st-dim">Labels from your pulled tests appear here. Click one to add it.</span>'}</div></div></div>
      <div id="ed-jqlbox" ${s.mode === "jql" ? "" : "hidden"}><label class="tm-ef"><span>JQL</span><textarea id="ed-jql" rows="3" placeholder="project = ABC AND issuetype = Test AND labels = payments">${esc(s.jql)}</textarea><small>Leave empty to use the default JQL from Settings.</small></label></div>
      <div class="tm-prev"><span>JQL that will be used</span><code id="ed-prev"></code></div>
      <h4>Grouping and targets</h4>
      <div class="tm-egrid"><label class="tm-ef"><span>Group tests into topics by</span><select id="ed-topicby">${[["", "Same as Settings"], ["component", "First component"], ["label", "A label (prefers this dashboard's labels)"], ["fixVersion", "First fix version"], ["field", "A custom field"], ["none", "No topics"]].map(([v, l]) => `<option value="${v}" ${g.topicBy === v ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>
        ${F("ed-topicfield", "Custom field id (when grouping by a field)", g.topicField, 'placeholder="customfield_10234"')}
        ${F("ed-t-exec", "Target: executed % of planned", t.exec, 'type="number" min="1" max="100"')}${F("ed-t-pass", "Target: pass rate %", t.pass, 'type="number" min="1" max="100"')}</div>
      <div class="row tm-efoot"><button class="btn btn-primary" data-act="edsave">Save</button><button class="btn btn-outline" data-act="edsavepull">Save and pull</button>${V.isNew ? "" : '<button class="btn btn-outline" data-act="eddup">Duplicate</button>'}${V.isNew || D.list().length < 2 ? "" : '<button class="btn btn-outline tm-danger" data-act="eddel">Delete</button>'}<span class="tm-sp"></span><button class="btn btn-outline btn-sm" data-act="expdash">Export dashboards</button><button class="btn btn-outline btn-sm" data-act="impdash">Import dashboards…</button><input type="file" id="ed-file" accept=".json" style="display:none"></div>
      <p class="st-note"><b>Where is this saved?</b> In this browser, automatically. A published page cannot save files, so to share dashboards: press <b>Export dashboards</b> and commit the file as <code>dashboards.json</code> next to <code>index.html</code> (everyone then sees them), or use <b>Export snapshot</b> and keep the workbook in your SharePoint folder, which carries the dashboards too.</p></div>`;
  }
  const val = (id) => { const e = document.getElementById(id); return e ? e.value : ""; };
  function readEditor() {
    const d = V.edit, mode = (document.querySelector('input[name="ed-mode"]:checked') || {}).value || "builder";
    return D.clean({ id: d.id, origin: d.origin, name: val("ed-name") || d.name, description: val("ed-desc"), color: d.color,
      source: { mode, projects: val("ed-projects"), issueTypes: val("ed-types"), labels: val("ed-labels"), labelMode: val("ed-lmode"), components: val("ed-components"), extra: val("ed-extra"), jql: val("ed-jql") },
      group: { topicBy: val("ed-topicby"), topicField: val("ed-topicfield") }, targets: { exec: val("ed-t-exec"), pass: val("ed-t-pass") } });
  }
  function updatePreview() {
    const d = readEditor(), jql = D.jqlFor(d), p = $("#ed-prev"); if (p) p.textContent = jql || "(nothing yet: add a project, label or component)";
    const b = $("#ed-builder"), j = $("#ed-jqlbox"); if (b) b.hidden = d.source.mode !== "builder"; if (j) j.hidden = d.source.mode !== "jql";
    const tf = $("#ed-topicfield"); if (tf) tf.parentElement.style.opacity = d.group.topicBy === "field" ? 1 : 0.45;
  }
  // closing the editor re-renders the board bar, destroying the button that was clicked — hand focus to its replacement
  function focusEditBtn() { const b = rootEl && rootEl.querySelector('[data-act="editboard"]'); if (b) b.focus(); }
  function saveEditor(thenPull) {
    const d = readEditor();
    if (!d.name.trim()) { ATS.toast("Give the dashboard a name", "err"); return; }
    const saved = D.save(d); V.edit = null; D.setActive(saved.id); T.use(saved.id); render();
    // a pull re-renders again (start and finally), which would destroy the restored focus — re-focus once it settles
    if (thenPull) pull().then(focusEditBtn); else focusEditBtn();
    ATS.toast(`Saved "${saved.name}". ${T.state.cases.length && !thenPull ? "Pull again to apply changes to the data." : ""}`, "ok");
  }
  async function findLabels() {
    const q = val("ed-lq").trim();
    try { V.hints = await ATS.atl.jiraLabels(q); V.hintMsg = V.hints.length ? "" : `No Jira labels match "${q}".`; }
    catch (e) { V.hintMsg = e instanceof ATS.atl.AtlError ? ATS.atl.diagnose(e).title + ": " + ATS.atl.diagnose(e).steps[0] : "Could not search Jira labels."; }
    const keep = readEditor(); V.edit = Object.assign({}, keep); render();
  }
  function downloadJson(obj, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }));
    a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---- tabs
  function tiles(c) {
    const t = (v, label, patch, color) => `<button class="tm-tile" data-filter='${esc(JSON.stringify(patch))}' style="--c:${color}"><b>${num(v)}</b><span>${esc(label)}</span></button>`;
    return `<div class="tm-tiles">${t(c.total, "Total test cases", {}, "#1b2a4a")}${t(c.passed, "Passed", { bucket: "passed" }, T.bucketColor("passed"))}${t(c.failed, "Failed", { bucket: "failed" }, T.bucketColor("failed"))}${t(c.blocked, "Blocked", { bucket: "blocked" }, T.bucketColor("blocked"))}${t(c.ready, "Not run", { bucket: "ready" }, T.bucketColor("ready"))}${t(c.draft, "Draft", { bucket: "draft" }, T.bucketColor("draft"))}${t(c.automated, "Automated", { automation: "automated" }, "#0ea5a0")}</div>`;
  }
  const ring = (p, label, color) => `<div class="tm-gauge"><div class="tm-ring" style="--p:${Math.round((p || 0) * 100)};--c:${color}"><span>${pct(p)}</span></div><small>${esc(label)}</small></div>`;
  const chartCard = (id, h, title, sub) => `<div class="card card-pad tm-chart">${U.chartBox(id, h, title, sub)}</div>`;

  // Overview = a verdict first, then where to look, then the health map (every tile is clickable)
  const LV = { ok: ["#12a36e", "✓"], near: ["#e69b0b", "!"], far: ["#e0443e", "✕"], none: ["#98a2b3", "–"] };
  function overview() {
    const cs = scope(), d = D.active(), tg = d.targets, R = T.readiness(cs, tg), c = R.c, h = T.health(c, tg);
    const col = LV[R.level][0], n = R.attention.length, circ = 2 * Math.PI * 52;
    const headline = !c.planned ? "No test cases in this view yet" : R.level === "ok" ? "Both targets are met" : R.level === "none" ? "No test has been executed yet"
      : n ? `${n} topic${n === 1 ? " needs" : "s need"} attention` : "Targets not met yet";
    const row = (lvl, text) => `<li class="lv-${lvl}"><b aria-hidden="true">${LV[lvl][1]}</b>${esc(text)}</li>`;
    const reasons = c.planned ? row(h.exec, `Executed ${pct(c.execPct)} of planned tests (target ${tg.exec}%)`) + (c.executed ? row(h.pass, `Pass rate ${pct(c.passRate)} of executed tests (target ${tg.pass}%)`) : row("far", "No executed tests yet, so no pass rate")) + (c.failed || c.blocked ? row(c.failed ? "far" : "near", `${c.failed} failed, ${c.blocked} blocked`) : "") : "";
    const att = R.attention.slice(0, 4).map((t) => `<button class="tm-att lv-${t.h.level}" data-filter='${esc(JSON.stringify({ topic: t.name }))}'><div class="tm-att-h"><b>${esc(t.name)}</b><span class="tm-lvpill lv-${t.h.level}">${LV[t.h.level][1]} ${t.h.level === "far" ? "Off track" : "At risk"}</span></div>
      <div class="tm-att-n">${t.n.failed} failed · ${t.n.blocked} blocked</div><div class="tm-bar"><i style="width:${Math.round((t.n.execPct || 0) * 100)}%"></i></div><div class="tm-att-s">${pct(t.n.execPct)} executed · ${pct(t.n.passRate)} pass rate</div></button>`).join("");
    const topics = R.topics.slice().sort((a, b) => b.tests - a.tests), shown = topics.slice(0, 36);
    shown.forEach((t) => { t.lv = T.tileLevel(t.n, tg, V.mapBy); });
    const map = shown.map((t) => `<button class="tm-tile2 lv-${t.lv}" style="flex:${t.tests} 1 ${Math.max(96, Math.min(240, t.tests * 6))}px" data-filter='${esc(JSON.stringify({ topic: t.name }))}' title="${esc(t.name)}: ${t.tests} tests"><b>${esc(t.name)}</b><span>${t.tests} tests · ${t.n.executed === 0 ? "not started" : pct(t.n.execPct) + " run · " + pct(t.n.passRate) + " pass"}</span></button>`).join("");
    return `<div class="card tm-hero lv-${R.level}"><div class="tm-hring"><svg viewBox="0 0 120 120" width="132" height="132" role="img" aria-label="${pct(R.score)} of planned tests have passed"><circle cx="60" cy="60" r="52" fill="none" stroke="#eef1f6" stroke-width="12"/><circle cx="60" cy="60" r="52" fill="none" stroke="${col}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${((R.score || 0) * circ).toFixed(1)} ${circ.toFixed(1)}" transform="rotate(-90 60 60)"/></svg><div><b>${pct(R.score)}</b><small>passed of planned</small></div></div>
      <div class="tm-hmain"><div class="tm-verdict"><span class="tm-lvpill lv-${R.level}">${LV[R.level][1]} ${esc(R.label)}</span><h3>${esc(headline)}</h3></div><ul class="tm-reasons">${reasons}</ul>
        <div class="tm-targets">Targets for <b>${esc(d.name)}</b>: executed ≥ ${tg.exec}%, pass rate ≥ ${tg.pass}%. <a href="#" data-act="editboard">Change</a></div></div></div>
      ${tiles(c)}
      <div class="sx-ctitle tm-sec">Needs attention <span class="sx-csub">· worst topics first, click one to see its tests</span></div>
      ${att ? `<div class="tm-attgrid">${att}</div>` : `<div class="tm-okbox">${c.planned ? "Nothing needs attention: every topic with executed tests meets the targets." : "No tests to assess yet."}</div>`}
      <div class="sx-ctitle tm-sec">Health map <span class="sx-csub">· tile size = number of tests</span></div>
      <div class="tm-mapby" role="group" aria-label="Colour the health map by">Colour by ${[["target", "Both targets"], ["pass", "Pass rate only"], ["run", "Execution only"]].map(([id, l]) => `<button type="button" class="${V.mapBy === id ? "on" : ""}" data-mapby="${id}">${l}</button>`).join("")}</div>
      <div class="tm-map">${map || '<div class="sx-empty-note">No topics.</div>'}</div>${topics.length > shown.length ? `<p class="st-note">Showing the ${shown.length} biggest of ${topics.length} topics. The Execution tab lists all of them.</p>` : ""}
      <div class="tm-legend"><span class="lv-ok"><i></i>On target</span><span class="lv-near"><i></i>Within 15 points</span><span class="lv-far"><i></i>Off target</span>${V.mapBy === "target" ? '<span class="lv-early"><i></i>Passing, not fully run yet</span>' : ""}<span class="lv-none"><i></i>${V.mapBy === "pass" ? "Nothing executed" : "Not started"}</span></div>
      <div class="tm-grid">${chartCard("tm-c-status", 280, "Status", "click a slice")}${chartCard("tm-c-trend", 280, "Trend", "each pull is a point")}</div>`;
  }

  function execution() {
    const cs = scope(), topics = Array.from(T.group(cs, (c) => c.topic)).sort((a, b) => b[1].length - a[1].length);
    const ids = ["passed", "failed", "blocked", "ready", "draft", "skipped"];
    const rows = topics.map(([topic, arr]) => {
      const n = T.count(arr);
      return `<tr><td>${esc(topic)}</td>${ids.map((id) => { const v = n.b[id], a = arr.length ? v / arr.length : 0; return `<td class="tm-cell ${v ? "on" : ""}" data-filter='${esc(JSON.stringify({ topic, bucket: id }))}' style="--c:${T.bucketColor(id)};--a:${(0.12 + a * 0.7).toFixed(2)}">${v || ""}</td>`; }).join("")}<td class="tm-cell on tot" data-filter='${esc(JSON.stringify({ topic }))}'><b>${arr.length}</b></td><td>${pct(n.execPct)}</td><td>${pct(n.passRate)}</td></tr>`;
    }).join("");
    return `<div class="card card-pad"><div class="sx-ctitle">Execution heat-map <span class="sx-csub">· click any cell</span></div>
      <div class="table-wrap"><table class="data-table tm-heat"><thead><tr><th>Topic</th>${ids.map((id) => `<th>${esc(T.bucketLabel(id))}</th>`).join("")}<th>Total</th><th>Executed</th><th>Pass rate</th></tr></thead><tbody>${rows}</tbody></table></div></div>
      <div class="tm-grid">${chartCard("tm-c-burn", 280, "Planned vs executed", "from your saved pulls")}${chartCard("tm-c-pfx", 280, "Execution % by topic", "executed / planned")}</div>`;
  }

  function automation() {
    const cs = scope(), c = T.count(cs);
    const cands = cs.filter((x) => x.automation === "candidate" && x.bucket !== "skipped");
    const order = { highest: 0, critical: 0, blocker: 0, high: 1, major: 1, medium: 2, normal: 2, low: 3, minor: 3, lowest: 4 };
    cands.sort((a, b) => (order[a.priority.toLowerCase()] ?? 5) - (order[b.priority.toLowerCase()] ?? 5) || (a.key < b.key ? -1 : 1));
    const t = (v, label, patch, color) => `<button class="tm-tile" data-filter='${esc(JSON.stringify(patch))}' style="--c:${color}"><b>${num(v)}</b><span>${esc(label)}</span></button>`;
    return `<div class="tm-tiles">${t(c.automated, "Automated", { automation: "automated" }, "#0ea5a0")}${t(c.manual - c.candidates, "Manual only", { automation: "manual" }, "#64748b")}${t(c.candidates, "Automation candidates", { automation: "candidate" }, "#f5a524")}</div>
      <div class="tm-gauges card card-pad">${ring(c.autoPct, "Automation coverage", "#6366f1")}${ring(c.autoPassRate, "Pass rate: automated", "#22c55e")}${ring(c.manPassRate, "Pass rate: manual", "#38bdf8")}</div>
      <div class="tm-grid">${chartCard("tm-c-auto", 260, "Automated vs manual", "click a slice")}${chartCard("tm-c-autotopic", 260, "Automation % by topic", "click a bar")}${chartCard("tm-c-autotrend", 260, "Automation trend", "each pull is a point")}${chartCard("tm-c-autostatus", 260, "Status: automated vs manual", "click a bar")}</div>
      <div class="card card-pad"><div class="sx-ctitle">Next to automate <span class="sx-csub">· ${cands.length} candidate${cands.length === 1 ? "" : "s"}, highest priority first</span></div>${cands.length ? table(cands.slice(0, 15)) : `<div class="sx-empty-note">No automation candidates. Tag Jira tests with a candidate label (see Settings → Automation) to list them here.</div>`}</div>`;
  }

  function cases() {
    const all = scope(), cs = T.filter(all, V.f);
    const opts = (k, vals, label) => `<select data-f="${k}"><option value="">${label}</option>${vals.map((v) => `<option value="${esc(v)}" ${V.f[k] === v ? "selected" : ""}>${esc(k === "bucket" ? T.bucketLabel(v) : v)}</option>`).join("")}</select>`;
    const uniq = (fn) => Array.from(new Set(all.map(fn))).sort();
    const sorted = cs.slice().sort((a, b) => { const k = V.sort.k, x = String(a[k] || ""), y = String(b[k] || ""); return (x < y ? -1 : x > y ? 1 : 0) * V.sort.dir; });
    return `<div class="card card-pad"><div class="tm-toolbar"><input type="search" id="tm-q" placeholder="Search key, summary, topic, assignee…" value="${esc(V.f.q || "")}">
      ${opts("bucket", T.BUCKETS.map((b) => b.id), "All statuses")}${opts("priority", uniq((c) => c.priority), "All priorities")}${opts("automation", ["automated", "manual", "candidate"], "Automation: any")}${opts("topic", uniq((c) => c.topic), "All topics")}
      <span class="tm-count"><b>${num(cs.length)}</b> of ${num(all.length)}</span><button class="btn btn-outline btn-sm" data-act="clear">Clear</button><button class="btn btn-outline btn-sm" data-act="csv">Download CSV</button></div>
      ${table(sorted, 300, true)}</div>`;
  }

  function docs() {
    const d = T.docsData(), c = S.get("confluence");
    const body = d && d.pages.length
      ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Page</th><th>Last updated</th><th>By</th><th>Version</th></tr></thead><tbody>${d.pages.map((p) => `<tr><td>${safeUrl(p.url) ? `<a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.title)}</a>` : esc(p.title)}</td><td>${esc(fmtDate(p.updated))}</td><td>${esc(p.by)}</td><td>${esc(p.version == null ? "" : p.version)}</td></tr>`).join("")}</tbody></table></div><p class="text-sub" style="font-size:12px;margin:10px 0 0">Fetched ${esc(fmtDate(d.fetchedAt))} from space ${esc(c.spaceKey)} · filter: ${esc(c.pageFilter || "(all pages)")}</p>`
      : `<div class="sx-empty-note">${c.baseUrl || c.connectorUrl ? "Press <b>Fetch from Confluence</b> to list your test strategy and test plan pages." : "Set up Confluence in Settings, then fetch the pages here."}</div>`;
    return `<div class="card card-pad"><div class="sx-ctitle">Confluence documents <span class="sx-csub">· test strategy, plans and reports</span></div><div class="row" style="margin:8px 0 12px"><button class="btn btn-primary btn-sm" data-act="docs" ${V.busy ? "disabled" : ""}>Fetch from Confluence</button><button class="btn btn-outline btn-sm" data-act="settings">Confluence settings</button></div>${body}</div>`;
  }

  function table(cs, limit, sortable) {
    limit = limit || 100;
    const heads = [["key", "Key"], ["summary", "Summary"], ["status", "Status"], ["priority", "Priority"], ["topic", "Topic"], ["portfolio", "Portfolio"], ["automation", "Automation"], ["assignee", "Assignee"], ["updated", "Updated"]];
    const link = (c) => (safeUrl(c.url) ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.key)}</a>` : esc(c.key));
    return `<div class="table-wrap"><table class="data-table tm-table"><thead><tr>${heads.map(([k, h]) => { const active = sortable && V.sort.k === k; return `<th${active ? ` aria-sort="${V.sort.dir > 0 ? "ascending" : "descending"}"` : ""}>${sortable ? `<button type="button" class="tm-sort" data-sort="${k}">${esc(h)}${active ? (V.sort.dir > 0 ? " ▲" : " ▼") : ""}</button>` : esc(h)}</th>`; }).join("")}</tr></thead><tbody>${cs.slice(0, limit).map((c) => `<tr><td>${link(c)}</td><td class="sx-wrap">${esc(c.summary)}</td><td><span class="tm-pill" style="--c:${T.bucketColor(c.bucket)}">${esc(c.status)}</span></td><td>${esc(c.priority)}</td><td>${esc(c.topic)}</td><td>${esc(c.portfolio)}</td><td>${esc(c.automation)}</td><td>${esc(c.assignee)}</td><td>${esc(c.updated)}</td></tr>`).join("")}</tbody></table></div>${cs.length > limit ? `<div class="text-sub" style="font-size:12px;margin-top:8px">Showing the first ${limit} of ${num(cs.length)}. Use <b>Test cases</b> or <b>Download CSV</b> for all.</div>` : ""}`;
  }

  function drill() {
    const all = scope(), cs = T.filter(all, V.f);
    if (!hasFilter()) return `<div class="tm-hint">Click any tile, chart slice, bar or heat-map cell to see how many test cases match and list them here.</div>`;
    const chips = Object.keys(V.f).filter((k) => V.f[k]).map((k) => `<span class="tm-chip"><i>${esc(FNAME[k] || k)}</i> ${esc(fVal(k, V.f[k]))}</span>`).join("");
    return `<div class="card card-pad tm-drill"><div class="tm-drill-h"><div class="tm-bignum"><b>${num(cs.length)}</b><span>test case${cs.length === 1 ? "" : "s"}<br><small>of ${num(all.length)}</small></span></div><div class="tm-chips">${chips}</div>
      <div class="tm-drill-act"><button class="btn btn-outline btn-sm" data-act="csv">Download CSV</button><button class="btn btn-outline btn-sm" data-act="clear">Clear filter</button></div></div>${cs.length ? table(cs) : `<div class="sx-empty-note">No test cases match.</div>`}</div>`;
  }

  // ---------------------------------------------------------------- charts
  function drawCharts() {
    if (!window.Chart) return;
    const cs = scope(), base = () => U.base();
    const mk = (id, cfg) => { const el = document.getElementById(id); if (!el) return null; const ch = new Chart(el, cfg); V.charts.push(ch); return ch; };
    const topN = (map, n) => Array.from(map).sort((a, b) => b[1].length - a[1].length).slice(0, n);
    const stackSets = (groups, key) => T.BUCKETS.filter((b) => b.id !== "skipped" || cs.some((c) => c.bucket === "skipped")).map((b) => ({ label: b.label, bucketId: b.id, backgroundColor: b.color, borderRadius: 3, data: groups.map(([, arr]) => arr.filter((c) => c.bucket === b.id).length) }));
    const stacked = (id, groups, key, horizontal) => mk(id, {
      type: "bar", data: { labels: groups.map(([k]) => k), datasets: stackSets(groups, key) },
      options: Object.assign(base(), {
        indexAxis: horizontal ? "y" : "x", scales: { x: Object.assign({}, U.axes().x, { stacked: true }), y: Object.assign({}, U.axes().y, { stacked: true }) },
        onClick: (e, els, chart) => { if (!els.length) return; const el = els[0]; setFilter({ [key]: groups[el.index][0], bucket: chart.data.datasets[el.datasetIndex].bucketId }); },
        onHover: (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; },
      }),
    });

    if (V.tab === "overview") {
      const c = T.count(cs), live = T.BUCKETS.filter((b) => c.b[b.id] > 0);
      mk("tm-c-status", {
        type: "doughnut", data: { labels: live.map((b) => b.label), datasets: [{ data: live.map((b) => c.b[b.id]), backgroundColor: live.map((b) => b.color), borderWidth: 2, borderColor: ATS.cssVar("--surface", "#fff"), hoverOffset: 8 }] },
        options: Object.assign(base(), { cutout: "62%", plugins: Object.assign({}, base().plugins, { legend: { position: "right", labels: base().plugins.legend.labels } }),
          onClick: (e, els) => { if (els.length) setFilter({ bucket: live[els[0].index].id }); }, onHover: (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; } }),
        plugins: [{ id: "centre", afterDraw(ch) { const { ctx, chartArea: a } = ch; ctx.save(); ctx.textAlign = "center"; ctx.fillStyle = ATS.cssVar("--ink", "#101828"); ctx.font = "800 26px sans-serif"; const x = (a.left + a.right) / 2 - (ch.legend ? ch.legend.width / 2 : 0), y = (a.top + a.bottom) / 2; ctx.fillText(num(c.total), x, y + 4); ctx.fillStyle = ATS.cssVar("--sub", "#667085"); ctx.font = "11px sans-serif"; ctx.fillText("test cases", x, y + 22); ctx.restore(); } }],
      });
      trend("tm-c-trend", (r) => [r.passed / (r.planned || 1) * 100, "Passed % of planned", "#22c55e"], (r) => [r.executed / (r.planned || 1) * 100, "Executed % of planned", "#0ea5a0"]);
    }
    if (V.tab === "execution") {
      trend("tm-c-burn", null, null, "burn");
      const topics = Array.from(T.group(cs, (x) => x.topic)).map(([t, a]) => [t, T.count(a)]).sort((a, b) => (b[1].execPct || 0) - (a[1].execPct || 0)).slice(0, 14);
      mk("tm-c-pfx", { type: "bar", data: { labels: topics.map((t) => t[0]), datasets: [{ label: "Executed %", data: topics.map((t) => Math.round((t[1].execPct || 0) * 100)), backgroundColor: "#0ea5a0", borderRadius: 4 }] },
        options: Object.assign(base(), { indexAxis: "y", plugins: Object.assign({}, base().plugins, { legend: { display: false } }), scales: { x: Object.assign({}, U.axes().x, { max: 100 }), y: U.axes().y }, onClick: (e, els) => { if (els.length) setFilter({ topic: topics[els[0].index][0] }); }, onHover: (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; } }) });
    }
    if (V.tab === "automation") {
      const c = T.count(cs), sets = [["automated", "Automated", "#0ea5a0", c.automated], ["candidate", "Candidate", "#f5a524", c.candidates], ["manual", "Manual only", "#94a3b8", c.manual - c.candidates]].filter((s) => s[3] > 0);
      mk("tm-c-auto", { type: "doughnut", data: { labels: sets.map((s) => s[1]), datasets: [{ data: sets.map((s) => s[3]), backgroundColor: sets.map((s) => s[2]), borderWidth: 2, borderColor: ATS.cssVar("--surface", "#fff"), hoverOffset: 8 }] },
        options: Object.assign(base(), { cutout: "62%", plugins: Object.assign({}, base().plugins, { legend: { position: "right", labels: base().plugins.legend.labels } }), onClick: (e, els) => { if (els.length) setFilter({ automation: sets[els[0].index][0] }); }, onHover: (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; } }) });
      const tp = topN(T.group(cs, (x) => x.topic), 14).map(([t, a]) => [t, T.count(a)]);
      const target = ATS.store.kpi && ATS.store.kpi.th && ATS.store.kpi.th.autoTarget;
      mk("tm-c-autotopic", { type: "bar", data: { labels: tp.map((t) => t[0]), datasets: [{ label: "Automated %", data: tp.map((t) => Math.round((t[1].autoPct || 0) * 100)), backgroundColor: "#6366f1", borderRadius: 4 }] },
        options: Object.assign(base(), { indexAxis: "y", plugins: Object.assign({}, base().plugins, { legend: { display: false }, subtitle: target ? { display: true, text: `Target ${Math.round(target * 100)}%`, color: "#667085", font: { size: 11 } } : {} }), scales: { x: Object.assign({}, U.axes().x, { max: 100 }), y: U.axes().y }, onClick: (e, els) => { if (els.length) setFilter({ topic: tp[els[0].index][0], automation: "automated" }); }, onHover: (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; } }) });
      trend("tm-c-autotrend", null, null, "auto");
      const groups = [["automated", cs.filter((x) => x.automation === "automated")], ["manual", cs.filter((x) => x.automation !== "automated")]];
      mk("tm-c-autostatus", { type: "bar", data: { labels: ["Automated", "Manual"], datasets: stackSets(groups, "automation") },
        options: Object.assign(base(), { indexAxis: "y", scales: { x: Object.assign({}, U.axes().x, { stacked: true }), y: Object.assign({}, U.axes().y, { stacked: true }) }, onClick: (e, els, chart) => { if (els.length) setFilter({ automation: els[0].index === 0 ? "automated" : "manual", bucket: chart.data.datasets[els[0].datasetIndex].bucketId }); }, onHover: (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; } }) });
    }

    // history-based line charts. mode "burn": planned/designed/executed; "auto": automated %; default: two % series
    function trend(id, a, b, mode) {
      const rows = trendRows();
      const labels = rows.map((r) => new Date(r.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" }));
      const line = (label, data, color) => ({ label, data, borderColor: color, backgroundColor: color + "22", tension: 0.3, pointRadius: 4, pointHoverRadius: 6, fill: false });
      let datasets;
      if (mode === "burn") datasets = [line("Planned", rows.map((r) => r.planned), "#94a3b8"), line("Designed", rows.map((r) => r.designed), "#38bdf8"), line("Executed", rows.map((r) => r.executed), "#0ea5a0"), line("Passed", rows.map((r) => r.passed), "#22c55e")];
      else if (mode === "auto") datasets = [line("Automated %", rows.map((r) => (r.planned ? Math.round((r.automated / r.planned) * 100) : null)), "#6366f1")];
      else { const s1 = a(rows[0] || {}), s2 = b(rows[0] || {}); datasets = [line(s1[1], rows.map((r) => Math.round(a(r)[0])), s1[2]), line(s2[1], rows.map((r) => Math.round(b(r)[0])), s2[2])]; }
      if (rows.length < 2) { const el = document.getElementById(id); if (el) el.parentElement.insertAdjacentHTML("beforeend", `<div class="tm-oneshot">Each pull adds a point. Pull again next week to see the trend.</div>`); }
      mk(id, { type: "line", data: { labels, datasets }, options: Object.assign(base(), { scales: Object.assign(U.axes(), mode === "auto" || !mode ? { y: Object.assign({}, U.axes().y, { max: 100 }) } : {}) }) });
    }
    function trendRows() {
      const keep = (r) => V.pf === "All" || r[0] === V.pf;
      return T.state.history.map((h) => { const rows = h.rows.filter(keep); const s = (i) => rows.reduce((t, r) => t + (r[i] || 0), 0); return { date: h.date, planned: s(2), designed: s(3), passed: s(4), failed: s(5), blocked: s(6), executed: s(4) + s(5), automated: s(7) }; });
    }
  }

  // ---------------------------------------------------------------- wiring
  const ACT = {
    pull: () => pull(),
    import: () => { const f = $("#tm-file"); if (f) { f.value = ""; f.click(); } },
    settings: () => ATS.shell.go("settings"),
    docs: fetchDocs,
    clear: () => { V.f = {}; rerender(); },
    csv: () => downloadCsv(T.filter(scope(), V.f), "ATS_test_cases.csv"),
    newboard: () => { V.edit = D.create(); V.isNew = true; V.hints = []; V.hintMsg = ""; render(); const e = $("#ed-name"); if (e) { e.focus(); e.select(); } },
    editboard: () => { V.edit = JSON.parse(JSON.stringify(D.active())); V.isNew = false; V.hints = []; V.hintMsg = ""; render(); const n = $("#ed-name"); if (n) { n.focus(); n.select(); } const e = $("#tm-boards .tm-editor"); if (e) e.scrollIntoView({ behavior: "smooth", block: "nearest" }); },
    edcancel: () => { V.edit = null; render(); focusEditBtn(); },
    edsave: () => saveEditor(false),
    edsavepull: () => saveEditor(true),
    eddup: () => { const c = D.duplicate(V.edit.id); V.edit = null; if (c) { switchBoard(c.id); ACT.editboard(); } },
    eddel: () => { const d = V.edit; if (d && confirm(`Delete the dashboard "${d.name}" and its pulled test data from this browser?`)) { D.remove(d.id); V.edit = null; T.use(D.activeId()); render(); const t = rootEl && Array.from(rootEl.querySelectorAll("[data-board]")).find((b) => b.dataset.board === D.activeId()); if (t) t.focus(); else focusEditBtn(); ATS.toast("Dashboard deleted", "ok"); } },
    findlabels: findLabels,
    expdash: () => downloadJson(D.exportObject(), "dashboards.json"),
    impdash: () => { const f = $("#ed-file"); if (f) { f.value = ""; f.click(); } },
  };
  // controls whose activation re-renders lose their element — put focus back on the re-created equivalent (the sort/search pattern, generalised)
  const refocus = (sel) => { const el = rootEl && rootEl.querySelector(sel); if (el) el.focus(); };
  function wire() {
    const r = rootEl, on = (sel, fn) => r.querySelectorAll(sel).forEach(fn);
    const pf = $("#tm-pf"); if (pf) pf.onchange = () => { V.pf = pf.value; rerender(); refocus("#tm-pf"); };
    const pb = $("#tm-pull"); if (pb) pb.onclick = () => pull();
    const pa = $("#tm-pullall"); if (pa) pa.onclick = () => pull(true);
    const file = $("#tm-file");
    const ib = $("#tm-import"); if (ib) ib.onclick = () => { file.value = ""; file.click(); };
    if (file) file.onchange = () => importFile(file.files[0]);
    const eb = $("#tm-export"); if (eb) eb.onclick = () => T.download();
    const ts = $("#tm-toset"); if (ts) ts.onclick = () => ATS.shell.go("settings");
    const ex = $("#tm-errx"); if (ex) ex.onclick = () => { V.err = null; render(); };
    on("[data-tab]", (b) => (b.onclick = () => { const t = b.dataset.tab; V.tab = t; if (V.tab !== "cases") { /* keep filters across tabs */ } render(); refocus('[data-tab="' + t + '"]'); }));
    on("[data-filter]", (b) => (b.onclick = () => { try { setFilter(JSON.parse(b.dataset.filter)); } catch (e) { /* ignore */ } }));
    on("[data-mapby]", (b) => (b.onclick = () => { const m = b.dataset.mapby; V.mapBy = m; render(); refocus('[data-mapby="' + m + '"]'); }));
    on("[data-board]", (b) => (b.onclick = () => { const id = b.dataset.board; switchBoard(id); refocus('[data-board="' + id + '"]'); }));
    on("[data-act]", (b) => (b.onclick = (ev) => { if (b.tagName === "A") ev.preventDefault(); return ACT[b.dataset.act] ? ACT[b.dataset.act]() : null; }));
    on("[data-sort]", (el) => (el.onclick = () => { const k = el.dataset.sort; V.sort = { k, dir: V.sort.k === k ? -V.sort.dir : 1 }; rerender(); const b = rootEl && rootEl.querySelector('button.tm-sort[data-sort="' + k + '"]'); if (b) b.focus(); }));
    on("select[data-f]", (s) => (s.onchange = () => { const k = s.dataset.f; V.f = Object.assign({}, V.f, { [k]: s.value || undefined }); rerender(); refocus('select[data-f="' + k + '"]'); }));
    const ed = $("#tm-boards .tm-editor");
    if (ed) {
      ed.oninput = ed.onchange = (e) => { if (e.target && e.target.id === "ed-name") { const h = ed.querySelector("h3"); if (h) h.textContent = e.target.value || "Dashboard"; } updatePreview(); };
      ed.querySelectorAll("[data-color]").forEach((b) => (b.onclick = () => { V.edit.color = b.dataset.color; ed.querySelectorAll("[data-color]").forEach((x) => x.classList.toggle("on", x === b)); }));
      ed.querySelectorAll("[data-label]").forEach((b) => (b.onclick = () => { const i = $("#ed-labels"), cur = S.list(i.value); if (!cur.some((x) => x.toLowerCase() === b.dataset.label.toLowerCase())) cur.push(b.dataset.label); i.value = cur.join(", "); updatePreview(); }));
      const lq = $("#ed-lq"); if (lq) lq.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); findLabels(); } };
      const df = $("#ed-file"); if (df) df.onchange = async () => { try { const r = D.importObject(JSON.parse(await df.files[0].text())); ATS.toast(`Dashboards loaded: ${r.added} added, ${r.updated} updated`, "ok"); V.edit = null; T.use(D.activeId()); render(); } catch (e) { ATS.toast(String(e.message || e), "err"); } };
      updatePreview();
    }
    const q = $("#tm-q"); if (q) q.oninput = () => { V.f = Object.assign({}, V.f, { q: q.value || undefined }); const pos = q.selectionStart; rerender(); const n = $("#tm-q"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
  }
  function wireDrill() {
    const d = $("#tm-drill"); if (!d) return;
    d.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => { if (b.dataset.act === "clear") { V.f = {}; rerender(); } else if (b.dataset.act === "csv") downloadCsv(T.filter(scope(), V.f), "ATS_test_cases.csv"); }));
  }
})();
