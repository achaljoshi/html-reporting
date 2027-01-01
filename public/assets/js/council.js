/* ============================================================
   Section framework for Monthly Council & Weekly Report
   ATS.makeSection(cfg) -> { mount(rootEl), render(), go(pageId), isActive }
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const D = ATS.date, N = ATS.num, R = ATS.rag, K = ATS.kpi, U = ATS.ui, esc = ATS.dom.esc, ml = ATS.dom.ml;

  // ------------------------------------------------------------------ shared pages
  ATS.pages = {};

  // KPI slide page
  ATS.pages.kpiSlide = function (env, key, eyebrow, opts) {
    opts = opts || {};
    const res = env.all.byKey[key];
    const fn = ATS.kpiPages[key];
    let body;
    try { body = res.empty ? { left: U.noData(res.position && res.position !== "No data" ? res.position : "No data for " + res.name), draw() {} } : fn(res, env); }
    catch (e) { console.error(e); body = { left: `<div class="sx-callout red">This page could not be built from the data: ${ml(e.message)}</div>`, draw() {} }; }
    const quarter = res.cadence === "Quarterly" && env.period.type === "month" ? ` · quarter to date (${D.quarterOf(env.period.end).label})` : "";
    const sub = `${ml(env.period.label)}${quarter} · <b>${ml(res.position)}</b>${res.positionOverridden ? " (as written in Commentary)" : ""}`;
    const foot = `Source: ${ml(env.data.config.programName)} · data as of ${D.fmt(env.all.asOf)}${ATS.isSample() ? ' · <b style="color:#b54708">SAMPLE DATA</b>' : ""}`;
    const html = U.slide({ id: env.prefix + "slide-" + key, eyebrow: eyebrow || res.group, title: opts.title || res.name, sub: U.raw(sub), badge: U.ragBadge(res), left: body.left, right: U.narrative(res), foot: U.raw(foot) });
    return { html, draw: body.draw };
  };

  // Overall scorecard
  ATS.pages.scorecard = function (env, o) {
    o = o || {};
    const all = env.all, sc = all.scorecard, prev = all.prev;
    const cnt = { Green: 0, Amber: 0, Red: 0, Grey: 0 };
    sc.forEach((x) => cnt[x.rag]++);
    const scored = cnt.Green + cnt.Amber + cnt.Red;
    const ov = all.overall;
    const hero = `
      <div class="sx-hero">
        <div class="ring">${U.ring(scored ? cnt.Green / scored : 0, "#22c55e", 96, scored ? Math.round((cnt.Green / scored) * 100) + "%" : "–")}</div>
        <div>
          <div class="sx-eyebrow" style="color:#7fe3de">${ml(o.eyebrow || "Programme status")}</div>
          <h3>${ml(env.data.config.programName)} — Overall <span class="chip ${R.cls(ov.rag)}" style="margin-left:8px;vertical-align:middle">${ml(ov.rag === "Grey" ? "N/A" : ov.rag)}</span>${U.att(ov, "Overall status")}</h3>
          <button type="button" class="clamp" aria-expanded="false" title="Click to expand / collapse">${ml(ov.summary || autoSummary(all))}</button>
          ${ov.declared && ov.computed !== ov.declared ? `<p style="margin-top:6px;font-size:11.5px;color:#9fb4e8">Declared RAG <b>${ml(ov.declared)}</b> (your judgement) · computed from KPIs <b>${ml(ov.computed)}</b></p>` : ""}
        </div>
        <div class="counts"><div><b style="color:#4ade80">${cnt.Green}</b><span>Green</span></div><div><b style="color:#fbbf24">${cnt.Amber}</b><span>Amber</span></div><div><b style="color:#f87171">${cnt.Red}</b><span>Red</span></div><div><b style="color:#98a2b3">${cnt.Grey}</b><span>N/A</span></div></div>
      </div>`;
    // Go to Green for the Overall: a block under the hero while the Overall is Amber or Red,
    // sourced from the Commentary "Overall" row's Go to Green column
    let ovGtg = "";
    if (ov.rag === "Amber" || ov.rag === "Red") {
      const worse = prev && K.worsened(ov.rag, prev.overall.rag) ? `<span class="sx-change down">▼ Worsened vs ${ml(all.prevPeriod.short)} (${prev.overall.rag} → ${ov.rag})</span>` : "";
      const body = ov.goToGreen && ov.goToGreen.length
        ? U.list(ov.goToGreen)
        : `<div class="sx-empty-note">No Go to Green plan recorded. Add one in the <b>Commentary</b> sheet of your workbook — KPI = Overall, column <b>Go to Green</b> — so the path back to Green is on record.</div>`;
      ovGtg = `<div class="sx-panel gg" style="margin-top:14px"><h5>Go to Green — Overall</h5>${worse}${body}</div>`;
    }
    // what changed
    let changes = "";
    if (prev) {
      const rank = { Grey: 0, Green: 1, Amber: 2, Red: 3 };
      const ch = sc.filter((x) => x.prev && x.prev.rag !== x.rag && x.prev.rag !== "Grey" && x.rag !== "Grey")
        .map((x) => `<span class="sx-change ${rank[x.rag] < rank[x.prev.rag] ? "up" : "down"}">${rank[x.rag] < rank[x.prev.rag] ? "▲" : "▼"} <b>${ml(x.name)}</b>: ${x.prev.rag} → ${x.rag}</span>`);
      changes = `<div class="sx-ctitle" style="margin-top:2px">Movement vs ${ml(all.prevPeriod.short)}</div><div class="sx-changes">${ch.length ? ch.join("") : '<span class="sx-change">No RAG changes</span>'}</div>`;
    }
    const mode = o.mode || "tiles";
    let series = null;
    if (mode === "tiles") series = K.weeklySeries(env.data, env.period.end, 8, { raid: env.raid, today: all.asOf > env.period.end ? env.period.end : undefined });
    const tiles = mode === "tiles"
      ? `<div class="sx-tiles">${sc.map((x) => U.tile(x, { vals: series.map((s) => (s.res.byKey[x.key].metric ? s.res.byKey[x.key].metric.value : null)) })).join("")}</div>`
      : U.table(["KPI", "Current position", "RAG", "Commentary"], sc.map((x) => [U.raw(`<b>${ml(x.name)}</b>`), x.position, U.raw(R.chip(x.rag)), x.exec]), { wrap: true });
    const toggle = `<div class="toggle-pill" id="${env.prefix}sc-mode"><button data-m="tiles" class="${mode === "tiles" ? "active" : ""}">Tiles</button><button data-m="table" class="${mode === "table" ? "active" : ""}">Table</button></div>`;
    const html = `<article class="sx-slide" id="${env.prefix}slide-scorecard">
      <header class="sx-slide-head"><div><div class="sx-slide-eyebrow">${ml(o.eyebrow || "Overview")}</div><h3>${ml(o.title || "Overall Dashboard")}</h3><div class="sx-slide-sub">${ml(env.period.label)} · click any tile to open the KPI page</div></div>${toggle}</header>
      ${hero}${ovGtg}${changes}${tiles}
      <footer class="sx-slide-foot"><span>Source: ${ml(env.data.config.programName)} · data as of ${D.fmt(all.asOf)}${ATS.isSample() ? ' · <b style="color:#b54708">SAMPLE DATA</b>' : ""}</span>
        <span class="sx-foot-btns" data-export="${env.prefix}slide-scorecard"><button class="btn btn-outline btn-sm" data-act="copy">Copy as picture</button><button class="btn btn-outline btn-sm" data-act="png">Download PNG</button></span></footer></article>`;
    return {
      html,
      draw(root) {
        const cl = root.querySelector(".sx-hero .clamp");
        if (cl) cl.onclick = () => { const open = cl.classList.toggle("open"); cl.setAttribute("aria-expanded", open ? "true" : "false"); };
        // the re-render rebuilds the whole section (this stage element included), so the replacement toggle is looked up in the document, not via this draw's root
        root.querySelectorAll("#" + env.prefix + "sc-mode button").forEach((b) => (b.onclick = () => { const m = b.dataset.m; env.state.scMode = m; env.rerender(); const nb = document.querySelector("#" + env.prefix + "sc-mode button[data-m=\"" + m + "\"]"); if (nb) nb.focus(); }));
        root.querySelectorAll(".sx-tile").forEach((t) => (t.onclick = () => env.open(t.dataset.kpi)));
      },
    };
  };

  function autoSummary(all) {
    const sc = all.scorecard, red = sc.filter((x) => x.rag === "Red"), amb = sc.filter((x) => x.rag === "Amber");
    const parts = [];
    if (red.length) parts.push(`${red.length} KPI${red.length > 1 ? "s are" : " is"} Red (${red.map((x) => x.name).join(", ")})`);
    if (amb.length) parts.push(`${amb.length} Amber (${amb.map((x) => x.name).join(", ")})`);
    return parts.length ? parts.join("; ") + "." : "All reported KPIs are Green.";
  }


  // RAG history heat-map: every KPI x every month (or week)
  ATS.pages.ragHistory = function (env, o) {
    o = o || {};
    const isMonth = env.period.type === "month";
    const keys = (isMonth ? K.months(env.data) : K.weeks(env.data).slice(-12)).filter((k) => k <= (isMonth ? env.period.key : env.period.key));
    const cols = keys.map((k) => ({ k, res: K.computeAll(env.data, isMonth ? K.monthPeriod(k) : K.weekPeriod(k), { raid: env.raid, withPrev: false }) }));
    const scored = K.KPI_META.filter((m) => !m.extra || o.extra);
    const head = cols.map((c) => `<th>${ml(isMonth ? D.fmtMonth(c.k, false) : D.fmt(c.k, false))}</th>`).join("");
    const body = scored.map((m) => `<tr><td class="topic"><button type="button" class="sx-open-link" data-kpi="${m.key}">${ml(m.name)}</button></td>${cols.map((c) => {
      const r = c.res.byKey[m.key];
      return `<td><span class="sx-cellrag" style="background:${R.color(r.rag)}" title="${esc(m.name + " — " + (isMonth ? D.fmtMonth(c.k) : "W/E " + D.fmt(c.k)) + ": " + r.position)}">${U.ragLetter(r.rag)}</span></td>`;
    }).join("")}</tr>`).join("");
    const overall = `<tr><td class="topic"><b>Overall (declared)</b></td>${cols.map((c) => `<td><span class="sx-cellrag" style="background:${R.color(c.res.overall.rag)}">${U.ragLetter(c.res.overall.rag)}</span></td>`).join("")}</tr>`;
    const left = `<div class="table-wrap"><table class="sx-matrix"><thead><tr><th style="text-align:left">KPI</th>${head}</tr></thead><tbody>${overall}${body}</tbody></table></div>
      <p class="sx-empty-note">Each dot is recalculated from your logs <i>as of the end of that ${isMonth ? "month" : "week"}</i> — hover for the position, click a KPI name to open its page.</p>`;
    const html = U.slide({ id: env.prefix + "slide-history", eyebrow: o.eyebrow || "Trend", title: o.title || "RAG History", sub: isMonth ? "Month by month" : "Last 12 weeks", left, single: true, foot: U.raw("Source: " + ml(env.data.config.programName) + (ATS.isSample() ? ' · <b style="color:#b54708">SAMPLE DATA</b>' : "")) });
    return { html, draw(root) { root.querySelectorAll("[data-kpi]").forEach((c) => (c.onclick = () => env.open(c.dataset.kpi))); } };
  };

  ATS.pages.lessons = function (env) {
    const rows = env.data.lessons.slice().sort((a, b) => ((a.date || "") < (b.date || "") ? 1 : -1));
    const tbl = rows.length ? U.table(["Date", "Category", "Lesson learned", "Improvement action", "Owner", "Status"], rows.map((r) => [r.date ? D.fmt(r.date, false) : "—", r.category, U.raw(ml(r.lesson) + U.att(r, "Lesson — " + r.lesson.slice(0, 50))), r.action, r.owner, r.status]), { wrap: true })
      : `<div class="sx-callout info">No lessons recorded yet. Add rows to the <b>Lessons_Learned</b> sheet of your workbook.</div>`;
    const html = U.slide({ id: env.prefix + "slide-lessons", eyebrow: "Risks, Issues & Lessons — Lessons Learned", title: "Lessons Learned", sub: "Post-transition lessons and improvement actions", left: tbl, single: true, foot: U.raw("Source: Lessons_Learned sheet" + (ATS.isSample() ? ' · <b style="color:#b54708">SAMPLE DATA</b>' : "")) });
    return { html, draw() {} };
  };

  ATS.pages.checks = function (env) {
    const q = K.quality(env.data, env.all.asOf).concat(ATS.poap && ATS.poap.quality && ATS.store.poap ? ATS.poap.quality(ATS.store.poap) : []).concat(ATS.raid && ATS.raid.quality && env.raid ? ATS.raid.quality(env.raid) : []).concat(ATS.att && ATS.att.quality ? ATS.att.quality() : []);
    // Go to Green gaps are judged on the period on screen (env.all), not inside K.quality:
    // they need the computed RAGs, which only a computeAll for this period can give
    K.goToGreenGaps(env.all).forEach((g) => q.push({ sheet: "Commentary", msg: `${g.name} is ${g.rag} for this period and has no Go to Green plan in the Commentary sheet — add a Go to Green entry for ${g.name} so the path back to Green is on record.` }));
    ((env.all && env.all.overall && env.all.overall.errored) || []).forEach((k) => q.push({ sheet: "KPI computation", msg: env.all.byKey[k].name + " failed to compute for this period — its tile shows “Error computing” and the overall RAG is held at Amber unless manually overridden." }));
    const d = env.data;
    const meta = ATS.store.meta;
    const files = (meta.files || []).map((f) => `<span class="chip green">${ml(f.kind.toUpperCase())}</span> ${ml(f.name)} <span class="sx-dim">— ${ml(f.note || "")}</span>`).join("<br>");
    const left = `<div class="sx-stats">${U.stat(d.snapshots.length, "Weekly snapshots")}${U.stat(d.defects.length, "Defects")}${U.stat(d.tsrs.length, "TSRs")}${U.stat(d.milestones.length, "Milestones")}${U.stat(d.readiness.length, "Readiness rows")}</div>
      <div class="sx-panel"><h5>Data checks <span class="tag">${q.length ? q.length + " to review" : "all clear"}</span></h5>${q.length ? `<ul class="sx-quality">${q.map((x) => `<li><b>${ml(x.sheet)}</b> — ${ml(x.msg)}</li>`).join("")}</ul>` : '<p>No problems found in the workbook. Dates, statuses and counts are consistent.</p>'}</div>
      <div class="sx-panel"><h5>Loaded files</h5><p>${files || "—"}</p><p style="margin-top:8px" class="sx-dim">Loaded ${meta.loadedAt ? new Date(meta.loadedAt).toLocaleString() : "—"} · Source: ${ml(meta.source || "—")}</p></div>`;
    return { html: U.slide({ id: env.prefix + "slide-checks", eyebrow: "Appendix", title: "Data Quality & Provenance", sub: "Why you can trust the numbers", left, single: true, foot: "Checks run every time data is loaded" }), draw() {} };
  };

  // ------------------------------------------------------------------ factory
  ATS.makeSection = function (cfg) {
    const state = { key: null, page: null, scMode: "tiles", compare: true };
    let root = null;
    const sec = { state };

    function periodList(data) {
      return cfg.kind === "month" ? K.months(data) : K.weeks(data);
    }
    function periodOf(key) { return cfg.kind === "month" ? K.monthPeriod(key) : K.weekPeriod(key); }
    function labelOf(key) { return cfg.kind === "month" ? D.fmtMonth(key) : "W/E " + D.fmt(key); }

    sec.mount = function (el) { root = el; };
    sec.root = () => root;

    sec.render = function () {
      if (!root) return;
      const store = ATS.store, data = store.kpi;
      ATS.destroyCharts(cfg.id + "-");
      if (data && !data.snapshots.length) {
        root.innerHTML = `<div class="card card-pad sx-load-card"><div class="sx-eyebrow">${ml(cfg.eyebrow)}</div><h2 style="margin:6px 0 8px">Your workbook is loaded but has no weekly rows yet</h2>
          <p class="text-sub" style="line-height:1.6;margin:0">Add the first week to the <b>Weekly_Snapshot</b> sheet of <b>${ml(data.config.programName)}</b> (one row per week ending Friday), save, then click <b>Refresh data</b>. Rows marked <i>EXAMPLE</i> in the Notes column are ignored — delete them once you have entered real data.</p>
          <div class="row"><button class="btn btn-primary" data-load="refresh">Refresh data</button><button class="btn btn-outline" data-load="folder">Load a different folder</button></div></div>`;
        ATS.wireEmptyCard(root); return;
      }
      if (!data) { root.innerHTML = ATS.emptyCard(cfg.eyebrow); ATS.wireEmptyCard(root); return; }
      const list = periodList(data);
      if (!list.length) { root.innerHTML = ATS.emptyCard(cfg.eyebrow); ATS.wireEmptyCard(root); return; }
      if (!state.key || !list.includes(state.key)) state.key = K.defaultKey(list, cfg.kind, [data.snapshots]);
      // the ticked weeks/months (state.keys); state.key is always the latest of them. Someone else setting state.key (e.g. the programme page) resets the selection.
      state.keys = (state.keys || []).filter((k) => list.includes(k));
      if (!state.keys.length || state.keys[state.keys.length - 1] !== state.key) state.keys = [state.key];
      const period = K.combinePeriod(cfg.kind, state.keys);
      const all = K.computeAll(data, period, { raid: store.raid });
      const env = { data, raid: store.raid, poap: store.poap, period, all, prefix: cfg.id + "-", state, store,
        // #29: drill-ins and the scorecard mode toggle re-render the section — refused while a PDF export runs (the export loop uses sec.go directly, never these)
        rerender: () => { if (ATS.pdfExporting && ATS.pdfExporting()) { ATS.toast("PDF export already in progress…"); return; } sec.render(); },
        // drill-ins land focus on the target page's rail button, exactly like rail-button navigation does
        open: (page) => { if (ATS.pdfExporting && ATS.pdfExporting()) { ATS.toast("PDF export already in progress…"); return; } sec.go(page, { focusRail: true }); } };
      env.ctx = env;
      const pages = cfg.pages(env);
      if (!state.page || !pages.some((p) => p.id === state.page)) state.page = pages[0].id;

      // head
      const idx = list.indexOf(state.key), pos = state.keys.map((k) => list.indexOf(k));
      const canPrev = Math.min.apply(null, pos) > 0, canNext = Math.max.apply(null, pos) < list.length - 1;
      const noun = cfg.kind === "month" ? "month" : "week", plural = noun + "s";
      const summary = state.keys.length === 1 ? labelOf(state.key) : `${state.keys.length} ${plural} selected`;
      root.innerHTML = `
        <div class="sx-head">
          <div><div class="sx-eyebrow">${ml(cfg.eyebrow)}</div><h2>${ml(period.label)}</h2>
            <div class="sx-sub">${ml(data.config.programName)}${data.config.project ? " · " + ml(data.config.project) : ""} · ${ml(cfg.tagline)}${period.multi ? ` · combined data${period.gaps ? ` (includes ${period.gaps} ${period.gaps === 1 ? noun : plural} between your picks)` : ""}` : ""}</div></div>
          <div class="sx-controls">
            <button class="btn btn-outline btn-sm" id="${env.prefix}prev" ${canPrev ? "" : "disabled"} title="Previous">‹</button>
            <div class="ms" id="${env.prefix}ms">
              <button type="button" class="ms-btn" id="${env.prefix}period" aria-haspopup="true" aria-expanded="${state.msOpen ? "true" : "false"}" title="Tick one or more ${plural}: the page then shows them combined">${esc(summary)}<span aria-hidden="true">▾</span></button>
              <div class="ms-pop" ${state.msOpen ? "" : "hidden"} role="group" aria-label="Choose ${plural}">
                <div class="ms-quick"><button type="button" data-q="latest">Latest</button><button type="button" data-q="last3">Last 3</button><button type="button" data-q="last4">Last 4</button><button type="button" data-q="all">All</button></div>
                <div class="ms-list">${list.slice().reverse().map((k) => `<label class="ms-row"><input type="checkbox" value="${esc(k)}" ${state.keys.includes(k) ? "checked" : ""}> <span>${esc(labelOf(k))}</span></label>`).join("")}</div>
              </div>
            </div>
            <button class="btn btn-outline btn-sm" id="${env.prefix}next" ${canNext ? "" : "disabled"} title="Next">›</button>
            <button class="btn btn-primary btn-sm" id="${env.prefix}pptx" title="Build a PowerPoint from this data — no screenshots needed">
              <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 3v12M7 10l5 5 5-5M4 20h16"/></svg> Export PowerPoint</button>
          </div>
        </div>
        <div class="sx-layout"><nav class="sx-rail" id="${env.prefix}rail"></nav><div class="sx-stage" id="${env.prefix}stage"></div></div>`;

      // rail
      const rail = root.querySelector("#" + env.prefix + "rail");
      let g = "", rh = "";
      pages.forEach((p) => {
        if (p.group !== g) { g = p.group; rh += `<h6>${ml(g)}</h6>`; }
        const rg = p.kpi ? env.all.byKey[p.kpi].rag : p.ragOf ? p.ragOf(env) : null;
        rh += `<button data-page="${p.id}" class="${p.id === state.page ? "active" : ""}">${rg ? R.dot(rg) : ""}${ml(p.label)}${p.n ? `<span class="sx-n">${ml(p.n)}</span>` : ""}</button>`;
      });
      rail.innerHTML = rh;
      // #29: rail buttons are user navigation — refused while a PDF export runs (sec.go itself stays unguarded; the export loop drives it)
      rail.querySelectorAll("button").forEach((b) => (b.onclick = () => { if (ATS.pdfExporting && ATS.pdfExporting()) { ATS.toast("PDF export already in progress…"); return; } sec.go(b.dataset.page, { focusRail: true }); }));

      // controls
      // #29: setKeys is the choke point for the period tick-boxes and the Latest/Last 3/Last 4/All quick buttons — refused while a PDF export runs, so the selection cannot change mid-export
      const setKeys = (ks) => { if (ATS.pdfExporting && ATS.pdfExporting()) { ATS.toast("PDF export already in progress…"); return; } ks = Array.from(new Set(ks)).sort(); if (!ks.length) return; state.keys = ks; state.key = ks[ks.length - 1]; sec.render(); };
      const ms = root.querySelector("#" + env.prefix + "ms"), pop = ms.querySelector(".ms-pop"), btn = ms.querySelector(".ms-btn"), listEl = ms.querySelector(".ms-list");
      if (state.msOpen && state.msScroll) listEl.scrollTop = state.msScroll;
      const toggle = (open) => { state.msOpen = open; pop.hidden = !open; btn.setAttribute("aria-expanded", open ? "true" : "false"); };
      btn.onclick = (e) => { e.stopPropagation(); toggle(pop.hidden); };
      pop.onclick = (e) => e.stopPropagation();
      listEl.onscroll = () => { state.msScroll = listEl.scrollTop; };
      ms.querySelectorAll('input[type="checkbox"]').forEach((cb) => (cb.onchange = () => {
        const on = Array.from(ms.querySelectorAll('input[type="checkbox"]:checked')).map((x) => x.value);
        if (!on.length) { cb.checked = true; ATS.toast("Keep at least one " + noun + " ticked"); return; }      // never an empty selection
        const v = cb.value;
        setKeys(on);
        // setKeys re-rendered the section, rebuilding the still-open popover — put focus back on the re-created checkbox for this period
        const again = Array.from(root.querySelectorAll("#" + env.prefix + "ms input[type=\"checkbox\"]")).find((x) => x.value === v);
        if (again) again.focus();
      }));
      ms.querySelectorAll("[data-q]").forEach((b) => (b.onclick = () => { const q = b.dataset.q; setKeys(q === "all" ? list : q === "latest" ? list.slice(-1) : list.slice(-(q === "last3" ? 3 : 4))); const again = root.querySelector("#" + env.prefix + "ms [data-q=\"" + q + "\"]"); if (again) again.focus(); }));
      if (!sec._outside) { sec._outside = true; document.addEventListener("click", () => { if (state.msOpen && root && root.isConnected) { const p = root.querySelector(".ms-pop"); if (p) { p.hidden = true; state.msOpen = false; const b = root.querySelector(".ms-btn"); if (b) b.setAttribute("aria-expanded", "false"); } } }); document.addEventListener("keydown", (e) => { if (e.key === "Escape" && state.msOpen && root && root.isConnected) { const p = root.querySelector(".ms-pop"); if (p) { p.hidden = true; state.msOpen = false; } } }); }
      // previous / next move the whole selection one step (a single pick moves by one)
      const shift = (dir) => { if (ATS.pdfExporting && ATS.pdfExporting()) { ATS.toast("PDF export already in progress…"); return; } const ks = state.keys.map((k) => list[list.indexOf(k) + dir]); if (ks.every(Boolean)) { state.msOpen = false; setKeys(ks); const b = root.querySelector("#" + env.prefix + (dir < 0 ? "prev" : "next")); if (b && !b.disabled) b.focus(); else { const o = root.querySelector("#" + env.prefix + (dir < 0 ? "next" : "prev")); if (o && !o.disabled) o.focus(); else { const p = root.querySelector("#" + env.prefix + "period"); if (p) p.focus(); } } } };
      root.querySelector("#" + env.prefix + "prev").onclick = () => shift(-1);
      root.querySelector("#" + env.prefix + "next").onclick = () => shift(1);
      root.querySelector("#" + env.prefix + "pptx").onclick = () => (ATS.exportPptx ? ATS.exportPptx(cfg.kind, env, pages) : ATS.toast("PowerPoint export not available", "err"));

      // stage
      const stage = root.querySelector("#" + env.prefix + "stage");
      const page = pages.find((p) => p.id === state.page);
      let out;
      try { out = page.render(env); } catch (e) { console.error(e); out = { html: `<div class="sx-callout red">This page failed to render: ${ml(e.message)}</div>`, draw() {} }; }
      stage.innerHTML = Array.isArray(out) ? out.map((o) => o.html).join('<div style="height:18px"></div>') : out.html;
      (Array.isArray(out) ? out : [out]).forEach((o) => { try { o.draw && o.draw(stage); } catch (e) { console.error(e); stage.insertAdjacentHTML("beforeend", `<div class="sx-callout red" style="margin-top:12px">A chart on this page could not be drawn: ${ml(e.message)}</div>`); } });
      U.wireExports(stage, (String(store.current || "").replace(/[^A-Za-z0-9]+/g, "_").replace(/^_|_$/g, "") || "ats") + "-" + cfg.id + "-" + state.page + "-" + state.key);
      env.pages = pages;
      sec._env = env;
    };

    sec.go = function (pageId, opts) {
      state.page = pageId;
      sec.render();
      if (root) window.scrollTo({ top: 0, behavior: "auto" });
      // keyboard stepping re-renders the rail, destroying the button that had focus — land on the new page's rail button instead of <body>
      if (opts && opts.focusRail && root) { const b = root.querySelector("#" + cfg.id + "-rail button[data-page=\"" + pageId + "\"]"); if (b) b.focus(); }
    };

    sec.step = function (dir) {
      // #29: keyboard page-stepping is user navigation — refused while a PDF export runs
      if (ATS.pdfExporting && ATS.pdfExporting()) { ATS.toast("PDF export already in progress…"); return; }
      const env = sec._env; if (!env) return;
      const i = env.pages.findIndex((p) => p.id === state.page), j = i + dir;
      if (j >= 0 && j < env.pages.length) sec.go(env.pages[j].id, { focusRail: true });
    };
    return sec;
  };

  // ------------------------------------------------------------------ empty / load card
  ATS.emptyCard = function (title) {
    return `<div class="card card-pad sx-load-card">
      <div class="sx-eyebrow">${ATS.dom.esc(title || "ATS")}</div><h2 style="margin:6px 0 8px">Load your program data</h2>
      <p class="text-sub" style="line-height:1.6;margin:0">Pick the folder that holds your <b>ATS_Weekly_Data.xlsx</b>, <b>ATS_POAP.xlsx</b> and <b>ATS RAID Log.xlsx</b>. Everything is read locally on this machine — nothing is uploaded.</p>
      <div class="row"><button class="btn btn-primary" data-load="folder">Load program folder</button><button class="btn btn-outline" data-load="files">Choose files…</button></div>
      <p class="text-sub" style="margin:14px 0 0;font-size:13px">Just want to look around? <a href="samples/ATS_Program_SAMPLE.zip" download>Download the fictional sample data</a> (a zip), unzip it, then choose the unzipped <b>ATS_Program_SAMPLE</b> folder above.</p>
      <details class="sx-viewer-help" style="margin:16px 0 0;border-top:1px solid var(--line);padding-top:12px">
        <summary style="cursor:pointer;font-size:13px;font-weight:700;color:var(--navy)">For viewers: how to open your data</summary>
        <ol class="text-sub" style="margin:10px 0 0;padding-left:20px;line-height:1.7;font-size:13px">
          <li>Open this page in <b>Chrome</b> or <b>Edge</b>.</li>
          <li>Find your data folder — the one your team shares (a SharePoint / OneDrive folder synced to this computer, or a shared drive). It has one sub-folder per portfolio, each holding <b>ATS_Weekly_Data.xlsx</b> and, if used, <b>ATS_POAP.xlsx</b> and <b>ATS RAID Log.xlsx</b>.</li>
          <li>Click <b>Load program folder</b> above and pick that folder.</li>
        </ol>
        <p class="text-sub" style="margin:8px 0 0;font-size:12.5px">Your files are read <b>on your own computer</b> — nothing is uploaded and no one else sees your data. It stays loaded next time you open this page; click <b>Refresh data</b> (left) after the workbooks change. Full guide: <a href="docs/FOR_VIEWERS.md" target="_blank" rel="noopener">FOR_VIEWERS.md</a>.</p>
      </details></div>`;
  };
  ATS.wireEmptyCard = function (rootEl) {
    rootEl.querySelectorAll("[data-load]").forEach((b) => (b.onclick = () => ATS.shell.load(b.dataset.load)));
  };
})();
