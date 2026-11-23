/* ============================================================
   Test Management page: pull test cases from Jira, then explore status and automation with clickable charts.
   Every tile, chart segment and heat-map cell sets a filter; the drill panel shows how many test cases match and lists them.
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const T = ATS.tests, S = ATS.settings, U = ATS.ui, esc = ATS.dom.esc, $ = ATS.dom.$;
  const PALETTE = ["#6366f1", "#0ea5a0", "#f5a524", "#8b5cf6", "#38bdf8", "#ef4444", "#22c55e", "#ec4899", "#94a3b8", "#14b8a6", "#f97316", "#0ea5e9"];
  const TABS = [["overview", "Overview"], ["execution", "Execution"], ["automation", "Automation"], ["cases", "Test cases"], ["docs", "Documentation"]];
  const V = { tab: "overview", pf: "All", f: {}, sort: { k: "key", dir: 1 }, busy: false, progress: "", err: null, charts: [] };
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
  async function pull() {
    if (V.busy) return;
    const jira = S.get("jira");
    if (!jira.baseUrl && !jira.connectorUrl) { ATS.toast("Set up Jira first", "err"); ATS.shell.go("settings"); return; }
    V.busy = true; V.err = null; V.progress = "Connecting to Jira…"; render();
    try {
      const jql = String(jira.jql || "").trim();
      if (!jql || /project = KEY\b/.test(jql)) throw new ATS.atl.AtlError("config", "Set the JQL query for your test cases in Settings (for example: project = ABC AND issuetype = Test).", { svc: "jira" });
      const cfg = S.get("tests");
      const r = await ATS.atl.jiraSearch(jql, T.requestFields(cfg), (d, t) => { V.progress = `Pulled ${d} of ${t} test cases…`; const p = $("#tm-progress"); if (p) p.textContent = V.progress; });
      const cases = T.normalise(r.issues, cfg);
      T.setCases(cases, { source: "jira", jql });
      const unmapped = T.statuses(cases).filter((s) => !s.mapped);
      ATS.toast(`Pulled ${num(cases.length)} test cases from Jira`, "ok");
      if (r.truncated) setTimeout(() => ATS.toast("Stopped at 10,000 test cases. Narrow the JQL to get the rest."), 1500);
      if (unmapped.length) setTimeout(() => ATS.toast(`${unmapped.length} Jira status(es) are not mapped yet (shown as Not run). Map them in Settings.`), 2200);
    } catch (e) {
      V.err = e instanceof ATS.atl.AtlError ? ATS.atl.diagnose(e) : { title: "Could not read the test cases", steps: [String(e && e.message || e)] };
    } finally { V.busy = false; V.progress = ""; render(); }
  }

  async function importFile(file) {
    if (!file) return;
    try {
      const name = file.name.toLowerCase(), cfg = S.get("tests");
      if (/\.xlsx?$/.test(name)) {
        const wb = window.XLSX.read(new Uint8Array(await file.arrayBuffer()), { type: "array", cellDates: true });
        if (!T.detect(wb)) throw new Error("This workbook has no Test_Cases and Test_History sheets. Use a file written by Export snapshot, or a Jira CSV/JSON export.");
        const n = T.adoptSnapshot(T.parse(wb));
        ATS.toast(`Loaded ${num(n)} test cases from ${file.name}`, "ok");
      } else {
        const text = await file.text();
        const issues = /\.json$/.test(name) ? T.issuesFromJson(JSON.parse(text)) : T.issuesFromCsv(text);
        const n = T.setCases(T.normalise(issues, cfg), { source: "file:" + file.name, jql: "" });
        ATS.toast(`Imported ${num(n)} test cases from ${file.name}`, "ok");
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
    const st = T.state, has = T.has();
    $("#tm-sub").textContent = has ? `${num(st.cases.length)} test cases · ${st.source === "jira" ? "pulled from Jira" : st.source === "snapshot" ? "from a snapshot file" : "imported from " + String(st.source || "").replace(/^file:/, "")} ${fmtDate(st.pulledAt)}` : "Pull your test cases from Jira, or load a snapshot or Jira export";
    const pfs = Array.from(new Set(st.cases.map((c) => c.portfolio))).sort();
    $("#tm-controls").innerHTML = `${pfs.length > 1 ? `<label for="tm-pf">Portfolio</label><select id="tm-pf"><option>All</option>${pfs.map((p) => `<option ${p === V.pf ? "selected" : ""}>${esc(p)}</option>`).join("")}</select>` : ""}
      <button class="btn btn-primary" id="tm-pull" ${V.busy ? "disabled" : ""}>${V.busy ? "Working…" : "Pull from Jira"}</button>
      <button class="btn btn-outline" id="tm-import">Import file…</button>
      <button class="btn btn-outline" id="tm-export" ${has ? "" : "disabled"} title="Writes ATS_Test_Management.xlsx: put it in your SharePoint folder so everyone sees the same numbers">Export snapshot</button>
      <input type="file" id="tm-file" accept=".xlsx,.xls,.csv,.json" style="display:none">`;
    $("#tm-alert").innerHTML = (V.busy ? `<div class="tm-note" id="tm-progress">${esc(V.progress)}</div>` : "") + (V.err ? `<div class="tm-alert"><b>${esc(V.err.title)}</b><ul>${V.err.steps.map((s) => `<li>${esc(s)}</li>`).join("")}</ul><button class="btn btn-outline btn-sm" id="tm-toset">Open Settings</button> <button class="btn btn-outline btn-sm" id="tm-errx">Dismiss</button></div>` : "");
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
    const jira = S.get("jira"), ok = jira.baseUrl || jira.connectorUrl;
    return `<div class="card card-pad sx-load-card"><div class="sx-eyebrow">Test Management</div><h2 style="margin:6px 0 8px">No test cases yet</h2>
      <p class="text-sub" style="line-height:1.6;margin:0">${ok ? "Jira is configured. Press <b>Pull from Jira</b> to read your test cases and their status." : "First set up Jira in <b>Settings</b> (URL, token and the JQL that finds your test cases), then press <b>Pull from Jira</b>."} You can also <b>Import file</b>: a snapshot written by <i>Export snapshot</i>, or a Jira CSV/JSON export. Snapshot files found in your program folder are loaded automatically.</p>
      <div class="row"><button class="btn btn-primary" data-act="pull">Pull from Jira</button><button class="btn btn-outline" data-act="settings">Open Settings</button><button class="btn btn-outline" data-act="import">Import file…</button></div></div>`;
  }

  // ---- tabs
  function tiles(c) {
    const t = (v, label, patch, color) => `<button class="tm-tile" data-filter='${esc(JSON.stringify(patch))}' style="--c:${color}"><b>${num(v)}</b><span>${esc(label)}</span></button>`;
    return `<div class="tm-tiles">${t(c.total, "Total test cases", {}, "#1b2a4a")}${t(c.passed, "Passed", { bucket: "passed" }, T.bucketColor("passed"))}${t(c.failed, "Failed", { bucket: "failed" }, T.bucketColor("failed"))}${t(c.blocked, "Blocked", { bucket: "blocked" }, T.bucketColor("blocked"))}${t(c.ready, "Not run", { bucket: "ready" }, T.bucketColor("ready"))}${t(c.draft, "Draft", { bucket: "draft" }, T.bucketColor("draft"))}${t(c.automated, "Automated", { automation: "automated" }, "#0ea5a0")}</div>`;
  }
  const ring = (p, label, color) => `<div class="tm-gauge"><div class="tm-ring" style="--p:${Math.round((p || 0) * 100)};--c:${color}"><span>${pct(p)}</span></div><small>${esc(label)}</small></div>`;
  const chartCard = (id, h, title, sub) => `<div class="card card-pad tm-chart">${U.chartBox(id, h, title, sub)}</div>`;

  function overview() {
    const c = T.count(scope());
    return `${tiles(c)}
      <div class="tm-gauges card card-pad">${ring(c.execPct, "Executed (of planned)", "#0ea5a0")}${ring(c.passRate, "Pass rate (of executed)", "#22c55e")}${ring(c.autoPct, "Automated", "#6366f1")}${ring(c.planned ? c.designed / c.planned : null, "Designed (not draft)", "#38bdf8")}</div>
      <div class="tm-grid">${chartCard("tm-c-status", 280, "Status", "click a slice")}${chartCard("tm-c-topic", 280, "Status by topic", "click a bar")}${chartCard("tm-c-prio", 260, V.pf === "All" && new Set(T.state.cases.map((x) => x.portfolio)).size > 1 ? "Status by portfolio" : "Status by priority", "click a bar")}${chartCard("tm-c-trend", 260, "Trend", "each pull is a point")}</div>`;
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
    const d = T.state.docs, c = S.get("confluence");
    const body = d && d.pages.length
      ? `<div class="table-wrap"><table class="data-table"><thead><tr><th>Page</th><th>Last updated</th><th>By</th><th>Version</th></tr></thead><tbody>${d.pages.map((p) => `<tr><td>${safeUrl(p.url) ? `<a href="${esc(p.url)}" target="_blank" rel="noopener noreferrer">${esc(p.title)}</a>` : esc(p.title)}</td><td>${esc(fmtDate(p.updated))}</td><td>${esc(p.by)}</td><td>${esc(p.version == null ? "" : p.version)}</td></tr>`).join("")}</tbody></table></div><p class="text-sub" style="font-size:12px;margin:10px 0 0">Fetched ${esc(fmtDate(d.fetchedAt))} from space ${esc(c.spaceKey)} · filter: ${esc(c.pageFilter || "(all pages)")}</p>`
      : `<div class="sx-empty-note">${c.baseUrl || c.connectorUrl ? "Press <b>Fetch from Confluence</b> to list your test strategy and test plan pages." : "Set up Confluence in Settings, then fetch the pages here."}</div>`;
    return `<div class="card card-pad"><div class="sx-ctitle">Confluence documents <span class="sx-csub">· test strategy, plans and reports</span></div><div class="row" style="margin:8px 0 12px"><button class="btn btn-primary btn-sm" data-act="docs" ${V.busy ? "disabled" : ""}>Fetch from Confluence</button><button class="btn btn-outline btn-sm" data-act="settings">Confluence settings</button></div>${body}</div>`;
  }

  function table(cs, limit, sortable) {
    limit = limit || 100;
    const heads = [["key", "Key"], ["summary", "Summary"], ["status", "Status"], ["priority", "Priority"], ["topic", "Topic"], ["portfolio", "Portfolio"], ["automation", "Automation"], ["assignee", "Assignee"], ["updated", "Updated"]];
    const link = (c) => (safeUrl(c.url) ? `<a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.key)}</a>` : esc(c.key));
    return `<div class="table-wrap"><table class="data-table tm-table"><thead><tr>${heads.map(([k, h]) => `<th ${sortable ? `data-sort="${k}" style="cursor:pointer"` : ""}>${esc(h)}${sortable && V.sort.k === k ? (V.sort.dir > 0 ? " ▲" : " ▼") : ""}</th>`).join("")}</tr></thead><tbody>${cs.slice(0, limit).map((c) => `<tr><td>${link(c)}</td><td class="sx-wrap">${esc(c.summary)}</td><td><span class="tm-pill" style="--c:${T.bucketColor(c.bucket)}">${esc(c.status)}</span></td><td>${esc(c.priority)}</td><td>${esc(c.topic)}</td><td>${esc(c.portfolio)}</td><td>${esc(c.automation)}</td><td>${esc(c.assignee)}</td><td>${esc(c.updated)}</td></tr>`).join("")}</tbody></table></div>${cs.length > limit ? `<div class="text-sub" style="font-size:12px;margin-top:8px">Showing the first ${limit} of ${num(cs.length)}. Use <b>Test cases</b> or <b>Download CSV</b> for all.</div>` : ""}`;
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
        type: "doughnut", data: { labels: live.map((b) => b.label), datasets: [{ data: live.map((b) => c.b[b.id]), backgroundColor: live.map((b) => b.color), borderWidth: 2, borderColor: "#fff", hoverOffset: 8 }] },
        options: Object.assign(base(), { cutout: "62%", plugins: Object.assign({}, base().plugins, { legend: { position: "right", labels: base().plugins.legend.labels } }),
          onClick: (e, els) => { if (els.length) setFilter({ bucket: live[els[0].index].id }); }, onHover: (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; } }),
        plugins: [{ id: "centre", afterDraw(ch) { const { ctx, chartArea: a } = ch; ctx.save(); ctx.textAlign = "center"; ctx.fillStyle = "#101828"; ctx.font = "800 26px sans-serif"; const x = (a.left + a.right) / 2 - (ch.legend ? ch.legend.width / 2 : 0), y = (a.top + a.bottom) / 2; ctx.fillText(num(c.total), x, y + 4); ctx.fillStyle = "#667085"; ctx.font = "11px sans-serif"; ctx.fillText("test cases", x, y + 22); ctx.restore(); } }],
      });
      stacked("tm-c-topic", topN(T.group(cs, (x) => x.topic), 12), "topic", true);
      const multi = V.pf === "All" && new Set(T.state.cases.map((x) => x.portfolio)).size > 1;
      stacked("tm-c-prio", multi ? topN(T.group(cs, (x) => x.portfolio), 12) : topN(T.group(cs, (x) => x.priority), 8), multi ? "portfolio" : "priority", false);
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
      mk("tm-c-auto", { type: "doughnut", data: { labels: sets.map((s) => s[1]), datasets: [{ data: sets.map((s) => s[3]), backgroundColor: sets.map((s) => s[2]), borderWidth: 2, borderColor: "#fff", hoverOffset: 8 }] },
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
  function wire() {
    const r = rootEl, on = (sel, fn) => r.querySelectorAll(sel).forEach(fn);
    const pf = $("#tm-pf"); if (pf) pf.onchange = () => { V.pf = pf.value; rerender(); };
    const pb = $("#tm-pull"); if (pb) pb.onclick = pull;
    const file = $("#tm-file");
    const ib = $("#tm-import"); if (ib) ib.onclick = () => { file.value = ""; file.click(); };
    if (file) file.onchange = () => importFile(file.files[0]);
    const eb = $("#tm-export"); if (eb) eb.onclick = () => T.download();
    const ts = $("#tm-toset"); if (ts) ts.onclick = () => ATS.shell.go("settings");
    const ex = $("#tm-errx"); if (ex) ex.onclick = () => { V.err = null; render(); };
    on("[data-tab]", (b) => (b.onclick = () => { V.tab = b.dataset.tab; if (V.tab !== "cases") { /* keep filters across tabs */ } render(); }));
    on("[data-filter]", (b) => (b.onclick = () => { try { setFilter(JSON.parse(b.dataset.filter)); } catch (e) { /* ignore */ } }));
    on("[data-act]", (b) => (b.onclick = () => ({ pull, import: () => { file.value = ""; file.click(); }, settings: () => ATS.shell.go("settings"), docs: fetchDocs, clear: () => { V.f = {}; rerender(); }, csv: () => downloadCsv(T.filter(scope(), V.f), "ATS_test_cases.csv") }[b.dataset.act] || (() => {}))()));
    on("[data-sort]", (th) => (th.onclick = () => { const k = th.dataset.sort; V.sort = { k, dir: V.sort.k === k ? -V.sort.dir : 1 }; rerender(); }));
    on("select[data-f]", (s) => (s.onchange = () => { V.f = Object.assign({}, V.f, { [s.dataset.f]: s.value || undefined }); rerender(); }));
    const q = $("#tm-q"); if (q) q.oninput = () => { V.f = Object.assign({}, V.f, { q: q.value || undefined }); const pos = q.selectionStart; rerender(); const n = $("#tm-q"); if (n) { n.focus(); n.setSelectionRange(pos, pos); } };
  }
  function wireDrill() {
    const d = $("#tm-drill"); if (!d) return;
    d.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => { if (b.dataset.act === "clear") { V.f = {}; rerender(); } else if (b.dataset.act === "csv") downloadCsv(T.filter(scope(), V.f), "ATS_test_cases.csv"); }));
  }
})();
