/* ============================================================
   Per-KPI page visuals. ATS.kpiPages[key](res, ctx) -> { left:html, draw(root) }
   ctx = { data, period, all, prefix, raid, poap }
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const D = ATS.date, N = ATS.num, R = ATS.rag, K = ATS.kpi, U = ATS.ui, esc = ATS.dom.esc, ml = ATS.dom.ml;
  const C = U.C;
  const P = (ATS.kpiPages = {});
  const pct = (v) => (v == null ? null : Math.round(v * 1000) / 10);
  const cv = (root, id) => root.querySelector("#" + id);
  const ragFill = (r) => R.color(r);
  const wk = (we) => D.fmt(we, false);
  const lineDS = (label, data, color, extra) => Object.assign({ label, data, borderColor: color, backgroundColor: color + "22", tension: 0.3, pointRadius: 3, borderWidth: 2, spanGaps: true }, extra || {});
  const tick = (cb) => ({ callback: cb, color: "#667085", font: { size: 11 } });
  const pctAxis = (max) => ({ grid: { color: C.grid }, beginAtZero: true, max: max || 100, ticks: tick((v) => v + "%") });

  // ---------------------------------------------------------------- coverage
  P.coverage = function (res, ctx) {
    const d = res.detail, lv = d.levels, p = ctx.prefix;
    const stats = `<div class="sx-stats">
      ${U.stat(N.int(d.totReqs), "Requirements")}${U.stat(N.int(d.totTcs), "Test cases")}
      ${U.stat(N.pct1(lv.high.pct), "High risk", U.deltaChip(res))}${U.stat(N.pct1(lv.med.pct), "Medium risk")}${U.stat(N.pct1(lv.low.pct), "Low risk")}</div>`;
    const left = `${stats}
      <div class="sx-grid2">${U.chartBox(p + "cov-a", 230, "Coverage % vs target", "by risk level")}${U.chartBox(p + "cov-b", 230, "Requirements vs test cases", "by risk level")}</div>
      <div class="sx-grid2">${U.chartBox(p + "cov-c", 220, "Coverage trend", "weekly")}${d.scope.length ? U.chartBox(p + "cov-d", 220, "Test case scope by topic", "planned test cases") : ""}</div>`;
    return {
      left,
      draw(root) {
        const L = [["High", lv.high], ["Medium", lv.med], ["Low", lv.low]];
        ATS.chart(p + "cov-a", cv(root, p + "cov-a"), { type: "bar", data: { labels: L.map((x) => x[0]), datasets: [
          { label: "Coverage %", data: L.map((x) => pct(x[1].pct)), backgroundColor: L.map((x) => ragFill(x[1].rag)), borderRadius: 6, maxBarThickness: 46 },
          { type: "line", label: "Target %", data: L.map((x) => pct(x[1].target)), borderColor: C.navy, backgroundColor: C.navy, pointStyle: "rectRot", pointRadius: 7, showLine: false } ] },
          options: Object.assign(U.base(), { scales: { x: U.axes().x, y: pctAxis(100) } }) });
        ATS.chart(p + "cov-b", cv(root, p + "cov-b"), { type: "bar", data: { labels: L.map((x) => x[0]), datasets: [
          { label: "Requirements", data: L.map((x) => x[1].reqs), backgroundColor: C.navy, borderRadius: 5 }, { label: "Test cases", data: L.map((x) => x[1].tcs), backgroundColor: C.teal, borderRadius: 5 } ] },
          options: Object.assign(U.base(), { scales: U.axes() }) });
        ATS.chart(p + "cov-c", cv(root, p + "cov-c"), { type: "line", data: { labels: d.series.map((s) => wk(s.we)), datasets: [lineDS("High", d.series.map((s) => pct(s.high)), C.red), lineDS("Medium", d.series.map((s) => pct(s.med)), C.amber), lineDS("Low", d.series.map((s) => pct(s.low)), C.slate)] },
          options: Object.assign(U.base(), { scales: { x: U.axes().x, y: pctAxis(100) } }) });
        if (d.scope.length) {
          const cols = [C.teal, C.navy, C.indigo, C.amber, C.sky, C.violet, C.slate, C.green, C.red];
          ATS.chart(p + "cov-d", cv(root, p + "cov-d"), { type: "doughnut", data: { labels: d.scope.map((s) => s.topic), datasets: [{ data: d.scope.map((s) => s.planned), backgroundColor: d.scope.map((_, i) => cols[i % cols.length]), borderWidth: 0 }] },
            options: Object.assign(U.base(), { cutout: "62%", plugins: { legend: { position: "right", labels: { boxWidth: 9, font: { size: 10 }, usePointStyle: true } } } }) });
        }
      },
    };
  };

  // ---------------------------------------------------------------- defect detection
  P.dde = function (res, ctx) {
    const d = res.detail, p = ctx.prefix;
    if (d.empty) return { left: U.noData("No defects raised yet"), draw() {} };
    const weeks = Object.keys(d.raisedByWeek).sort();
    const list = (res.detail.open || []).slice(0, 8);
    const left = `<div class="sx-stats">${U.stat(d.ft, "Found in testing", U.deltaChip(res))}${U.stat(d.fp, "Escaped to prod")}${U.stat(d.dde == null ? "—" : N.pct(d.dde), "Detection effectiveness")}${U.stat(d.perPeriod, "Raised this " + K.noun(ctx.period))}${U.stat(N.pct1(d.rejPct), "Rejection rate")}</div>
      <div class="sx-grid2">${U.chartBox(p + "dd-a", 230, "Raised vs rejected", "by priority, this " + K.noun(ctx.period))}${U.chartBox(p + "dd-b", 230, "Defects raised per week", "bars = new, line = cumulative")}</div>
      <div><div class="sx-ctitle">Open defects ${d.open.length ? "" : "— none"}</div>${d.open.length ? U.table(["ID", "Summary", "Priority", "Status", "Raised", "TCs blocked"], list.map((x) => [U.raw(`<b>${ml(x.id)}</b>${U.att(x, "Defect " + x.id)}`), x.summary, x.priority, x.status, D.fmt(x.raised, false), N.int(x.blocked)]), { wrap: true }) : ""}</div>`;
    return {
      left,
      draw(root) {
        ATS.chart(p + "dd-a", cv(root, p + "dd-a"), { type: "bar", data: { labels: d.byPri.map((x) => x.pri), datasets: [
          { label: "Raised", data: d.byPri.map((x) => x.raised), backgroundColor: C.teal, borderRadius: 6 }, { label: "Rejected", data: d.byPri.map((x) => x.rejected), backgroundColor: C.red, borderRadius: 6 } ] },
          options: Object.assign(U.base(), { scales: Object.assign(U.axes(), { y: { grid: { color: C.grid }, beginAtZero: true, ticks: { precision: 0, color: "#667085" } } }) }) });
        let cum = 0;
        const cumul = weeks.map((w) => (cum += d.raisedByWeek[w]));
        ATS.chart(p + "dd-b", cv(root, p + "dd-b"), { type: "bar", data: { labels: weeks.map(wk), datasets: [
          { type: "line", label: "Cumulative", data: cumul, borderColor: C.navy, backgroundColor: C.navy, tension: 0.25, pointRadius: 3, yAxisID: "y1" },
          { label: "Raised", data: weeks.map((w) => d.raisedByWeek[w]), backgroundColor: C.teal, borderRadius: 5 } ] },
          options: Object.assign(U.base(), { scales: { x: U.axes().x, y: { grid: { color: C.grid }, beginAtZero: true, ticks: { precision: 0 } }, y1: { position: "right", grid: { display: false }, beginAtZero: true, ticks: { precision: 0 } } } }) });
      },
    };
  };

  // ---------------------------------------------------------------- environment
  P.environment = function (res, ctx) {
    const d = res.detail, p = ctx.prefix, th = ctx.data.th;
    const left = `<div class="sx-stats">${U.stat(N.pct1(d.avail), "Availability", U.deltaChip(res))}${U.stat(N.round1(d.down) + "h", "Downtime")}${U.stat(N.round1(d.req - d.down) + "h", "Uptime")}${U.stat(N.round1(d.req) + "h", "Required hours")}${U.stat(d.days, "Test days")}</div>
      <div class="sx-grid2">${U.chartBox(p + "env-a", 230, "Availability vs target", "% of required hours")}${U.chartBox(p + "env-b", 230, "Downtime hours per week", "threshold lines = weekly limits")}</div>`;
    return {
      left,
      draw(root) {
        const target = d.req > 0 ? 1 - d.greenAt / d.req : 1;
        ATS.chart(p + "env-a", cv(root, p + "env-a"), { type: "bar", data: { labels: ["Availability %", "Target %"], datasets: [
          { label: "Uptime", data: [pct(d.avail), pct(target)], backgroundColor: C.teal, borderRadius: 4 }, { label: "Downtime", data: [pct(1 - d.avail), pct(1 - target)], backgroundColor: C.red, borderRadius: 4 } ] },
          options: Object.assign(U.base(), { scales: { x: Object.assign(U.axes().x, { stacked: true }), y: { stacked: true, max: 100, grid: { color: C.grid }, ticks: tick((v) => v + "%") } } }) });
        const s = d.series.slice(-12);
        ATS.chart(p + "env-b", cv(root, p + "env-b"), { type: "bar", data: { labels: s.map((x) => wk(x.we)), datasets: [
          { label: "Downtime (h)", data: s.map((x) => x.down), backgroundColor: s.map((x) => (x.down <= th.dtWGreen ? C.teal : x.down <= th.dtWAmber ? C.amber : C.red)), borderRadius: 5 },
          { type: "line", label: "Green limit", data: s.map(() => th.dtWGreen), borderColor: C.green, borderDash: [5, 4], pointRadius: 0, borderWidth: 1.5 },
          { type: "line", label: "Amber limit", data: s.map(() => th.dtWAmber), borderColor: C.amber, borderDash: [5, 4], pointRadius: 0, borderWidth: 1.5 } ] },
          options: Object.assign(U.base(), { scales: U.axes() }) });
      },
    };
  };

  // ---------------------------------------------------------------- aging
  P.aging = function (res, ctx) {
    const d = res.detail, p = ctx.prefix;
    if (res.empty) return { left: U.noData("No defects to age"), draw() {} };
    const open = d.open.slice().sort((a, b) => b.days - a.days).slice(0, 8);
    const left = `<div class="sx-stats">${U.stat(N.pct(d.compliance), "Within SLA (" + d.sla + "d)", U.deltaChip(res))}${U.stat(d.list.length, "Defects in scope")}${U.stat(d.open.length, "Open")}${U.stat(d.avg == null ? "—" : d.avg.toFixed(1) + "d", "Avg turnaround")}${U.stat(d.openOver10.length, "Open > 10 days")}</div>
      <div class="sx-grid2">${U.chartBox(p + "ag-a", 230, "Aging buckets", "working days")}${U.chartBox(p + "ag-b", 230, "Aging per defect", "working days vs SLA")}</div>
      ${open.length ? `<div><div class="sx-ctitle">Oldest open defects</div>${U.table(["ID", "Summary", "Priority", "Age (WD)", "Owner"], open.map((x) => [U.raw(`<b>${ml(x.d.id)}</b>${U.att(x.d, "Defect " + x.d.id)}`), x.d.summary, x.d.priority, U.raw(`<b style="color:${x.days > 10 ? C.red : "inherit"}">${x.days}</b>`), x.d.owner]), { wrap: true })}</div>` : ""}`;
    return {
      left,
      draw(root) {
        const cols = [C.green, C.teal, C.amber, C.red];
        ATS.chart(p + "ag-a", cv(root, p + "ag-a"), { type: "bar", data: { labels: K.BUCKETS, datasets: [{ label: "Defects", data: K.BUCKETS.map((b) => d.counts[b]), backgroundColor: cols, borderRadius: 6, maxBarThickness: 52 }] },
          options: Object.assign(U.base(), { plugins: { legend: { display: false } }, scales: Object.assign(U.axes(), { y: { grid: { color: C.grid }, beginAtZero: true, ticks: { precision: 0 } } }) }) });
        const l = d.list.slice().sort((a, b) => (a.d.raised < b.d.raised ? -1 : 1)).slice(-14);
        ATS.chart(p + "ag-b", cv(root, p + "ag-b"), { type: "bar", data: { labels: l.map((x) => x.d.id.replace(/^.*-/, "#")), datasets: [
          { label: "Aging (WD)", data: l.map((x) => x.days), backgroundColor: l.map((x) => (x.days <= d.sla ? C.teal : x.days <= 10 ? C.amber : C.red)), borderRadius: 4 },
          { type: "line", label: "SLA", data: l.map(() => d.sla), borderColor: C.navy, borderDash: [5, 4], pointRadius: 0, borderWidth: 1.5 },
          { type: "line", label: "Average", data: l.map(() => (d.avg == null ? null : d.avg)), borderColor: C.violet, pointRadius: 0, borderWidth: 1.5 } ] },
          options: Object.assign(U.base(), { scales: U.axes() }) });
      },
    };
  };

  // ---------------------------------------------------------------- milestones
  P.milestones = function (res, ctx) {
    const d = res.detail, p = ctx.prefix;
    if (res.empty) return { left: U.noData("No milestones"), draw() {} };
    const ev = d.ev;
    const dates = ev.map((e) => e.m.due).concat(ev.filter((e) => e.m.completed).map((e) => e.m.completed)).concat(ev.filter((e) => e.slipDays).map((e) => e.base));
    const mn = dates.reduce((a, b) => (a < b ? a : b)), mx = dates.reduce((a, b) => (a > b ? a : b));
    const span = Math.max(1, D.diff(mn, mx)), pos = (iso) => Math.max(1, Math.min(99, (D.diff(mn, iso) / span) * 100));
    const asOf = ctx.all.asOf, todayPos = pos(asOf < mn ? mn : asOf > mx ? mx : asOf);
    const ribbon = `<div class="sx-ribbon2" id="${p}ribbon"></div>`;
    // a slipped milestone shows its first-planned date struck through beside the current one,
    // with a +Nd badge (amber for any slip, red beyond 14 days — the POAP vocabulary)
    const dueCell = (e) => {
      if (!e.slipDays) return D.fmt(e.m.due, false);
      const cur = e.m.completed ? e.m.due : e.m.forecast || e.m.due;
      return U.raw(`<s class="sx-was">${D.fmt(e.base, false)}</s> → ${D.fmt(cur, false)}`);
    };
    const statusCell = (e) => {
      const badge = e.slipDays > 0 ? ` <span class="sx-slip${e.slipDays > 14 ? " red" : ""}">+${e.slipDays}d</span>` : e.slipDays < 0 ? ` <span class="sx-slip early">${e.slipDays}d</span>` : "";
      return U.raw(ml(e.status + (e.delay ? ` (${e.delay}d)` : "")) + badge);
    };
    const left = `<div class="sx-stats">${U.stat(N.pct(d.adherence), "Adherence", U.deltaChip(res))}${U.stat(d.completed + d.late, "Completed")}${U.stat(d.onSched, "On schedule")}${U.stat(d.forecastLate || 0, "Forecast late")}${U.stat(d.overdue, "Overdue")}${U.stat(d.critDelay + "d", "Critical delay")}${U.stat(d.slipped ? `${d.slipped} · worst +${d.worstSlip}d` : "0", "Slipped vs first planning")}</div>
      <div><div class="sx-ctitle">Milestone timeline <span class="sx-csub">· colour = RAG, line = today, hollow dot = first-planned date · hover for detail</span></div>${ribbon}</div>
      ${U.table(["Milestone", "Due", "Forecast", "Completed", "Status", "RAG"], ev.map((e) => [U.raw(ml(e.m.name) + U.att(e.m, "Milestone — " + e.m.name) + (e.m.critical ? ' <span class="chip red" style="padding:0 6px">critical</span>' : "")), dueCell(e), e.m.forecast ? D.fmt(e.m.forecast, false) : "—", e.m.completed ? D.fmt(e.m.completed, false) : "—", statusCell(e), U.raw(R.chip(e.rag))]), { wrap: true })}`;
    return {
      left,
      draw(root) {
        const el = root.querySelector("#" + p + "ribbon"); if (!el) return;
        const paint = () => {
          const W = el.clientWidth || 800, LH = 40, DOT = 12;
          const items = ev.map((e) => { const nm = e.m.name.length > 40 ? e.m.name.slice(0, 39) + "…" : e.m.name; return { e, x: (pos(e.m.due) / 100) * W, name: nm, w: Math.min(120, Math.max(76, Math.min(nm.length, 30) * 4.4 + 12)) }; }).sort((a, b) => a.x - b.x);
          // lane assignment: first lane (nearest the axis first) where the label does not touch the previous one
          const order = [["down", 0], ["up", 0], ["down", 1], ["up", 1], ["down", 2], ["up", 2], ["down", 3], ["up", 3]], end = {};
          items.forEach((it) => {
            it.left = Math.max(0, Math.min(W - it.w, it.x - it.w / 2));
            let best = null;
            for (const L of order) { const k = L.join(); const e0 = end[k] == null ? -1e9 : end[k]; if (it.left >= e0 + 8) { best = L; break; } }
            if (!best) best = order.reduce((m, L) => ((end[L.join()] || -1e9) < (end[m.join()] || -1e9) ? L : m), order[0]);
            it.side = best[0]; it.lvl = best[1]; end[best.join()] = it.left + it.w;
          });
          const maxUp = items.filter((i) => i.side === "up").reduce((m, i) => Math.max(m, i.lvl + 1), 0), maxDown = items.filter((i) => i.side === "down").reduce((m, i) => Math.max(m, i.lvl + 1), 0);
          const upH = maxUp * LH + (maxUp ? 8 : 0), axis = upH + 14, H = axis + 14 + maxDown * LH + (maxDown ? 6 : 0);
          el.style.height = H + "px";
          let h = `<div class="line" style="top:${axis - 2}px"></div><div class="done" style="top:${axis - 2}px;width:${todayPos}%"></div><div class="today" style="left:${todayPos}%;top:${axis - 14}px"></div>`;
          items.forEach((it) => {
            const col = ragFill(it.e.rag), up = it.side === "up";
            const top = up ? axis - 10 - (it.lvl + 1) * LH + 2 : axis + 12 + it.lvl * LH;
            const cTop = up ? top + LH - 6 : axis + DOT / 2, cH = up ? axis - (top + LH - 6) - DOT / 2 : top - (axis + DOT / 2);
            const tip = `${it.e.m.name} — due ${D.fmt(it.e.m.due)} — ${it.e.status}${it.e.delay ? " (" + it.e.delay + "d)" : ""}`;
            const curIso = it.e.m.completed ? it.e.m.due : it.e.m.forecast || it.e.m.due;
            const gTip = it.e.m.name + " — first planned " + D.fmt(it.e.base) + ", now " + D.fmt(curIso) + " (" + (it.e.slipDays > 0 ? "+" : "") + it.e.slipDays + "d)";
            const ghost = it.e.slipDays ? `<div class="sx-md ghost" style="left:${(pos(it.e.base) / 100) * W}px;top:${axis - DOT / 2}px;color:${col}" title="${esc(gTip)}"></div>` : "";
            h += `<div class="sx-mc" style="left:${it.x}px;top:${cTop}px;height:${Math.max(0, cH)}px;background:${col}"></div>
              ${ghost}<div class="sx-md" style="left:${it.x}px;top:${axis - DOT / 2}px;color:${col}" title="${esc(tip)}"></div>
              <div class="sx-ml ${up ? "up" : ""}" style="left:${it.left}px;top:${top}px;width:${it.w}px;height:${LH - 8}px" title="${esc(tip)}"><b>${D.fmt(it.e.m.due, false)}</b><span>${ml(it.name)}</span></div>`;
          });
          el.innerHTML = h;
        };
        paint();
        if (window.ResizeObserver) { let w0 = el.clientWidth; new ResizeObserver(() => { if (el.clientWidth && Math.abs(el.clientWidth - w0) > 8) { w0 = el.clientWidth; paint(); } }).observe(el); }
      },
    };
  };

  // ---------------------------------------------------------------- TSR
  P.tsr = function (res, ctx) {
    const d = res.detail, p = ctx.prefix;
    const items = d.items || [];
    const left = `<div class="sx-stats">${U.stat(items.length, "TSRs in scope")}${U.stat(d.recvIn || 0, "Received this " + K.noun(ctx.period))}${U.stat(d.over || 0, "Over " + d.sla + "-day limit")}${U.stat(d.avg == null ? "—" : d.avg.toFixed(1) + "d", "Avg working days")}</div>
      ${items.length ? U.chartBox(p + "tsr-a", 230, "Working days per TSR", "limit = " + d.sla + " days (hold days excluded)") : '<div class="sx-callout green">No TSRs required assessment in this period.</div>'}
      ${items.length ? U.table(["TSR", "Description", "Received", "Returned", "Hold", "Working days", "SLA"], items.map((x) => [U.raw(`<b>${ml(x.t.ref)}</b>${U.att(x.t, "TSR " + x.t.ref)}`), x.t.desc, D.fmt(x.t.received, false), x.open ? "Open" : D.fmt(x.t.returned, false), x.t.hold || 0, U.raw(`<b>${x.wd}</b>`), U.raw(x.over ? R.chip("Red", "Over") : R.chip("Green", "Within"))]), { wrap: true }) : ""}`;
    return {
      left,
      draw(root) {
        if (!items.length) return;
        ATS.chart(p + "tsr-a", cv(root, p + "tsr-a"), { type: "bar", data: { labels: items.map((x) => x.t.ref.replace(/^TSR_?/, "").slice(-14)), datasets: [
          { label: "Working days", data: items.map((x) => x.wd), backgroundColor: items.map((x) => (x.over ? C.red : C.teal)), borderRadius: 5, maxBarThickness: 54 },
          { type: "line", label: "SLA limit", data: items.map(() => d.sla), borderColor: C.navy, borderDash: [6, 4], pointRadius: 0, borderWidth: 1.5 } ] },
          options: Object.assign(U.base(), { scales: U.axes() }) });
      },
    };
  };

  // ---------------------------------------------------------------- leakage
  P.leakage = function (res, ctx) {
    const d = res.detail, p = ctx.prefix;
    const banner = res.notInProd ? `<div class="sx-callout info"><b>Not in production.</b> The solution has not been deployed yet, so there is no leakage data for ${ml(d.quarter)}. This KPI activates automatically once a <i>Production Go-Live Date</i> is set in Config or a defect is logged with Found In = Production.</div>` : "";
    const left = `${banner}<div class="sx-stats">${U.stat(d.counts[0], "P1 in production")}${U.stat(d.counts[1], "P2 in production")}${U.stat(d.counts[2], "P3 in production")}${d.unbanded ? U.stat(d.unbanded, "Unbanded priority") : ""}${U.stat(d.quarter, "Reporting quarter")}</div>${U.chartBox(p + "lk-a", 220, "Defects found in production", d.quarter)}`;
    return {
      left,
      draw(root) {
        ATS.chart(p + "lk-a", cv(root, p + "lk-a"), { type: "bar", data: { labels: K.PRIORITIES, datasets: [{ label: "Defects", data: d.counts, backgroundColor: [C.red, C.amber, C.slate], borderRadius: 6, maxBarThickness: 60 }] },
          options: Object.assign(U.base(), { plugins: { legend: { display: false } }, scales: Object.assign(U.axes(), { y: { grid: { color: C.grid }, beginAtZero: true, suggestedMax: 5, ticks: { precision: 0 } } }) }) });
      },
    };
  };

  // ---------------------------------------------------------------- CSAT
  P.csat = function (res, ctx) {
    const d = res.detail, p = ctx.prefix;
    if (!d.scores || !d.scores.length) return { left: `<div class="sx-callout info"><b>Not requested yet.</b> Enter a <i>CSAT Score (1-5)</i> in the Weekly_Snapshot sheet on the week it is collected; the KPI and its RAG then calculate automatically.</div>`, draw() {} };
    const left = `<div class="sx-stats">${U.stat(d.cur.csat.toFixed(1) + " / 5", "Current score", U.deltaChip(res))}${U.stat(d.prev ? d.prev.csat.toFixed(1) : "—", "Previous score")}${U.stat(d.pass, "Pass mark")}${U.stat(d.cur.csatResp || "—", "Responses")}</div>${U.chartBox(p + "cs-a", 230, "Customer satisfaction", "previous vs current")}`;
    return {
      left,
      draw(root) {
        const labels = d.scores.map((s) => wk(s.we));
        ATS.chart(p + "cs-a", cv(root, p + "cs-a"), { type: "bar", data: { labels, datasets: [{ label: "Score", data: d.scores.map((s) => s.score), backgroundColor: d.scores.map((s) => (s.score >= d.pass ? C.teal : C.red)), borderRadius: 6, maxBarThickness: 60 }, { type: "line", label: "Pass mark", data: d.scores.map(() => d.pass), borderColor: C.navy, borderDash: [5, 4], pointRadius: 0 }] },
          options: Object.assign(U.base(), { scales: { x: U.axes().x, y: { min: 0, max: 5, grid: { color: C.grid } } } }) });
      },
    };
  };

  // ---------------------------------------------------------------- automation
  P.automation = function (res, ctx) {
    const d = res.detail, p = ctx.prefix;
    const left = `<div class="sx-stats">${U.stat(N.pct1(d.td), "Test data automation", U.deltaChip(res))}${U.stat(N.pct1(d.tc), "Test case automation")}${U.stat(N.int(d.tdDone) + " / " + N.int(d.tdTotal), "Data setups automated")}${U.stat(N.int(d.tcDone) + " / " + N.int(d.tcTotal), "Test cases automated")}${U.stat(N.pct(d.target), "Target")}</div>
      <div class="sx-grid2">${U.chartBox(p + "au-a", 220, "Automation coverage", "automated vs manual")}${U.chartBox(p + "au-b", 220, "Automation trend", "weekly")}</div>`;
    return {
      left,
      draw(root) {
        const cats = [["Test Data Coverage", d.td], ["Test Case Coverage", d.tc]];
        ATS.chart(p + "au-a", cv(root, p + "au-a"), { type: "bar", data: { labels: cats.map((c) => c[0]), datasets: [
          { label: "Automated", data: cats.map((c) => pct(c[1]) || 0), backgroundColor: C.teal, borderRadius: 4 }, { label: "Not automated", data: cats.map((c) => (c[1] == null ? 0 : pct(1 - c[1]))), backgroundColor: "#e4e7ec", borderRadius: 4 } ] },
          options: Object.assign(U.base(), { indexAxis: "y", scales: { x: { stacked: true, max: 100, grid: { color: C.grid }, ticks: tick((v) => v + "%") }, y: { stacked: true, grid: { display: false } } } }) });
        ATS.chart(p + "au-b", cv(root, p + "au-b"), { type: "line", data: { labels: d.series.map((s) => wk(s.we)), datasets: [lineDS("Test data", d.series.map((s) => pct(s.td)), C.teal), lineDS("Test cases", d.series.map((s) => pct(s.tc)), C.indigo)] },
          options: Object.assign(U.base(), { scales: { x: U.axes().x, y: pctAxis(100) } }) });
      },
    };
  };

  // ---------------------------------------------------------------- commercial
  P.commercial = function (res, ctx) {
    const d = res.detail, p = ctx.prefix;
    const left = `<div class="sx-stats">${U.stat(N.gbpK(d.spend), "Spend to date", U.deltaChip(res))}${U.stat(N.gbpK(d.forecast), "Forecast at completion")}${U.stat(N.gbpK(d.budget), "Total budget")}${U.stat(N.pct(d.spendPct), "Budget consumed")}</div>${U.chartBox(p + "co-a", 250, "Spend, forecast & budget", "cumulative £")}
      ${ctx.data.config.tsrRef ? `<dl class="sx-kv"><dt>Project</dt><dd>${ml(ctx.data.config.project || ctx.data.config.programName)}</dd><dt>TSR</dt><dd>${ml(ctx.data.config.tsrRef)}</dd><dt>Start</dt><dd>${D.fmt(ctx.data.config.startDate)}</dd><dt>End</dt><dd>${D.fmt(ctx.data.config.endDate)}</dd></dl>` : ""}`;
    return {
      left,
      draw(root) {
        const s = d.series;
        ATS.chart(p + "co-a", cv(root, p + "co-a"), { type: "line", data: { labels: s.map((x) => wk(x.we)), datasets: [
          lineDS("Cumulative spend", s.map((x) => x.spend), C.teal, { fill: true }), lineDS("Forecast at completion", s.map((x) => x.forecast), C.indigo, { borderDash: [6, 4], backgroundColor: "transparent" }),
          lineDS("Budget", s.map(() => d.budget), C.red, { borderDash: [2, 3], pointRadius: 0, backgroundColor: "transparent" }) ] },
          options: Object.assign(U.base(), { scales: { x: U.axes().x, y: { grid: { color: C.grid }, ticks: tick((v) => "£" + Math.round(v / 1000) + "k") } } }) });
      },
    };
  };

  // ---------------------------------------------------------------- resource
  // Resource filters (kept while you move between pages). A project can have several organisations: every column can be filtered.
  const RF = { q: "", org: [], status: [], role: "", alloc: "", timing: "" };
  const RESOURCE_TIMING = [["", "Any time"], ["joined", "Joined in the last 90 days"], ["starting", "Starting in the next 90 days"], ["ending", "Ending in the next 90 days"]];
  const RESOURCE_ALLOC = [["", "Any allocation"], ["full", "Full time (100%)"], ["part", "Part time (under 100%)"], ["none", "Allocation not set"]];
  ATS.resourceFilter = {
    // pure: which people match the filters. asOf = the report date (ISO).
    apply(list, f, asOf) {
      const q = (f.q || "").trim().toLowerCase(), ago = D.add(asOf, -90), ahead = D.add(asOf, 90);
      return list.filter((x) => (!q || (x.name || "").toLowerCase().includes(q) || (x.role || "").toLowerCase().includes(q) || (x.org || "").toLowerCase().includes(q))
        && (!f.org.length || f.org.includes(x.org || "Unassigned")) && (!f.status.length || f.status.includes(x.status)) && (!f.role || x.role === f.role)
        && (!f.alloc || (f.alloc === "none" ? x.alloc == null : f.alloc === "full" ? x.alloc != null && x.alloc >= 1 : x.alloc != null && x.alloc < 1))
        && (!f.timing || (f.timing === "joined" ? x.start && x.start <= asOf && x.start >= ago : f.timing === "starting" ? x.start && x.start > asOf && x.start <= ahead : x.end && x.end >= asOf && x.end <= ahead)));
    },
  };
  P.resource = function (res, ctx) {
    const d = res.detail, p = ctx.prefix, all = d.roster.concat(d.planned), uniq = (fn) => Array.from(new Set(all.map(fn).filter(Boolean))).sort();
    const orgs = uniq((x) => x.org || "Unassigned"), roles = uniq((x) => x.role), statuses = uniq((x) => x.status);
    // a filter value that this portfolio does not have is ignored, so switching portfolio never hides everything
    RF.org = RF.org.filter((v) => orgs.includes(v)); RF.status = RF.status.filter((v) => statuses.includes(v)); if (RF.role && !roles.includes(RF.role)) RF.role = "";
    const chips = (key, vals) => vals.map((v) => `<button type="button" class="rs-chip" data-rs="${key}" data-v="${esc(v)}" aria-pressed="false">${ml(v)}</button>`).join("");
    const sel = (key, label, opts) => `<label class="rs-f"><span>${label}</span><select data-rs-sel="${key}">${opts.map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join("")}</select></label>`;
    const head = ["Role", "Name", "Organisation", "Allocation", "Status", "Start", "End"];
    const rowHtml = (x) => [x.role, x.name || "TBC", x.org || "Unassigned", x.alloc == null ? "—" : N.pct(x.alloc), x.status, x.start ? D.fmt(x.start, false) : "—", x.end ? D.fmt(x.end, false) : "—"];
    const left = `<div class="sx-stats">${U.stat(d.act + " / " + d.plan, "FTE in place vs plan", U.deltaChip(res))}${U.stat(N.pct(d.ratio), "Resourced")}${U.stat(d.roster.length, "Active roles")}${U.stat(d.planned.length, "Planned hires")}</div>
      <div class="sx-grid2">${U.chartBox(p + "rs-a", 220, "FTE planned vs actual", "weekly")}${U.chartBox(p + "rs-b", 220, "Resource mix", "by organisation (FTE): click a slice to filter")}</div>
      <div class="rs-filters" id="${p}rs-filters">
        <div class="rs-row"><label class="rs-f rs-search"><span>Search</span><input type="search" data-rs-q placeholder="Name, role or organisation" value="${esc(RF.q)}"></label>
          ${sel("role", "Role", [["", "All roles"]].concat(roles.map((r) => [r, r])))}${sel("alloc", "Allocation", RESOURCE_ALLOC)}${sel("timing", "Timing", RESOURCE_TIMING)}</div>
        <div class="rs-row"><span class="rs-lab">Organisation</span>${chips("org", orgs)}<span class="rs-lab rs-gap">Status</span>${chips("status", statuses)}<button type="button" class="rs-clear" data-rs-clear>Clear filters</button></div>
        <div class="rs-count" id="${p}rs-count" aria-live="polite"></div></div>
      <div id="${p}rs-tbl">${U.table(head, all.map(rowHtml), { wrap: true })}</div>`;
    return {
      left,
      draw(root) {
        const $ = (sel) => root.querySelector(sel), tbl = $("#" + p + "rs-tbl"), count = $("#" + p + "rs-count"), box = $("#" + p + "rs-filters");
        let mix = null;
        const mixOf = (list) => { const o = {}; list.filter((x) => x.status !== "Planned" && x.status !== "Left" && x.status !== "Inactive").forEach((x) => { const k = x.org || "Unassigned"; o[k] = (o[k] || 0) + (x.alloc == null ? 1 : x.alloc); }); return o; };
        const paint = () => {
          const list = ATS.resourceFilter.apply(all, RF, d.asOf), on = !!(RF.q || RF.org.length || RF.status.length || RF.role || RF.alloc || RF.timing);
          tbl.innerHTML = U.table(head, list.map(rowHtml), { wrap: true });
          const fte = N.round1(list.filter((x) => x.status !== "Planned" && x.status !== "Left" && x.status !== "Inactive").reduce((t, x) => t + (x.alloc == null ? 1 : x.alloc), 0));
          count.innerHTML = `Showing <b>${list.length}</b> of ${all.length} ${all.length === 1 ? "person" : "people"}${list.length ? ` · ${fte} FTE in place` : ""}`;
          box.querySelectorAll("[data-rs]").forEach((b) => { const k = b.dataset.rs, v = b.dataset.v, onb = RF[k].includes(v); b.classList.toggle("on", onb); b.setAttribute("aria-pressed", onb ? "true" : "false"); });
          box.querySelector("[data-rs-clear]").hidden = !on;
          const q = box.querySelector("[data-rs-q]"); if (q.value !== RF.q) q.value = RF.q;
          box.querySelectorAll("[data-rs-sel]").forEach((s) => { s.value = RF[s.dataset.rsSel]; });
          if (mix) { const m = mixOf(list), ks = Object.keys(m); mix.data.labels = ks; mix.data.datasets[0].data = ks.map((k) => N.round1(m[k])); mix.update(); }
        };
        box.oninput = (e) => { if (e.target.matches("[data-rs-q]")) { RF.q = e.target.value; paint(); } };
        box.onchange = (e) => { const s = e.target.closest("[data-rs-sel]"); if (s) { RF[s.dataset.rsSel] = s.value; paint(); } };
        box.onclick = (e) => {
          const c = e.target.closest("[data-rs]"), clr = e.target.closest("[data-rs-clear]");
          if (c) { const a = RF[c.dataset.rs], v = c.dataset.v, i = a.indexOf(v); if (i >= 0) a.splice(i, 1); else a.push(v); paint(); }
          if (clr) { RF.q = ""; RF.org = []; RF.status = []; RF.role = ""; RF.alloc = ""; RF.timing = ""; paint(); }
        };
        ATS.chart(p + "rs-a", cv(root, p + "rs-a"), { type: "line", data: { labels: d.series.map((x) => wk(x.we)), datasets: [lineDS("Planned", d.series.map((x) => x.plan), C.navy, { stepped: true, borderDash: [5, 4], backgroundColor: "transparent" }), lineDS("Actual", d.series.map((x) => x.act), C.teal, { stepped: true, fill: true })] },
          options: Object.assign(U.base(), { scales: Object.assign(U.axes(), { y: { grid: { color: C.grid }, beginAtZero: true } }) }) });
        const mo = Object.keys(d.orgs);
        mix = ATS.chart(p + "rs-b", cv(root, p + "rs-b"), { type: "doughnut", data: { labels: mo, datasets: [{ data: mo.map((o) => N.round1(d.orgs[o])), backgroundColor: [C.teal, C.navy, C.indigo, C.amber, C.sky], borderWidth: 0 }] },
          options: Object.assign(U.base(), { cutout: "62%", plugins: { legend: { position: "right", labels: { boxWidth: 9, usePointStyle: true } } },
            onClick: (e, els, ch) => { if (!els.length) return; const org = ch.data.labels[els[0].index], i = RF.org.indexOf(org); if (i >= 0) RF.org.splice(i, 1); else RF.org.push(org); paint(); },
            onHover: (e, els) => { e.native.target.style.cursor = els.length ? "pointer" : "default"; } }) });
        paint();
      },
    };
  };

  P.demand = function (res, ctx) {
    const d = res.detail, p = ctx.prefix;
    const rows = d.rows || [];
    const left = `<div class="sx-stats">${U.stat(N.round1(d.maxGap) + " FTE", "Max gap (3 months)", U.deltaChip(res))}${U.stat(d.peak ? d.peak.planned + " FTE" : "—", "Peak demand")}${U.stat(d.upcoming.length, "Months visible")}</div>${U.chartBox(p + "dm-a", 250, "Demand pipeline forecast", "planned vs available FTE")}`;
    return {
      left,
      draw(root) {
        ATS.chart(p + "dm-a", cv(root, p + "dm-a"), { type: "bar", data: { labels: rows.map((r) => D.fmtMonth(r.month.slice(0, 7), false)), datasets: [
          { label: "Planned demand (FTE)", data: rows.map((r) => r.planned), backgroundColor: rows.map((r) => ((r.planned || 0) > (r.available == null ? r.planned : r.available) ? C.amber : C.teal)), borderRadius: 5 },
          { type: "line", label: "Available (FTE)", data: rows.map((r) => r.available), borderColor: C.navy, backgroundColor: C.navy, stepped: true, pointRadius: 3 } ] },
          options: Object.assign(U.base(), { scales: U.axes() }) });
      },
    };
  };

  // ---------------------------------------------------------------- execution
  P.execution = function (res, ctx) {
    const d = res.detail, p = ctx.prefix, t = d.total, pt = d.prevTotal;
    const dx = t.executed - pt.executed;
    const left = `<div class="sx-stats">${U.stat(N.int(t.planned), "Planned")}${U.stat(N.int(t.executed), "Executed", `<span class="sx-delta ${dx > 0 ? "good" : "neu"}">+${N.int(dx)} this ${K.noun(ctx.period)}</span>`)}${U.stat(N.int(t.passed), "Passed")}${U.stat(N.int(t.failed), "Failed")}${U.stat(N.int(t.blocked), "Blocked")}${U.stat(N.pct(d.passRate), "Pass rate")}</div>
      <div class="sx-grid2">${U.chartBox(p + "ex-a", 250, "Execution burn-up", "cumulative vs planned")}${U.chartBox(p + "ex-b", 250, "Weekly throughput", "test cases executed per week")}</div>
      ${U.table(["Topic", "Phase", "Planned", "Execution %", "Passed", "Failed", "Blocked"], d.rows.map((r) => [U.raw(`<b>${ml(r.topic)}</b>${U.att(r, r.topic)}`), r.phase, N.int(r.planned), N.pct(r.planned ? (r.passed + r.failed) / r.planned : null), N.int(r.passed), N.int(r.failed), N.int(r.blocked)]), { wrap: true })}`;
    return {
      left,
      draw(root) {
        const s = d.series;
        ATS.chart(p + "ex-a", cv(root, p + "ex-a"), { type: "bar", data: { labels: s.map((x) => wk(x.we)), datasets: [
          { label: "Passed", data: s.map((x) => x.passed), backgroundColor: C.teal, stack: "e", borderRadius: 2 }, { label: "Failed", data: s.map((x) => x.failed), backgroundColor: C.red, stack: "e", borderRadius: 2 },
          { label: "Blocked", data: s.map((x) => x.blocked), backgroundColor: C.amber, stack: "e", borderRadius: 2 },
          { type: "line", label: "Planned", data: s.map((x) => x.planned), borderColor: C.navy, borderDash: [6, 4], pointRadius: 0, borderWidth: 2 } ] },
          options: Object.assign(U.base(), { scales: { x: Object.assign(U.axes().x, { stacked: true }), y: { stacked: true, grid: { color: C.grid }, beginAtZero: true } } }) });
        const thr = s.map((x, i) => (i ? x.executed - s[i - 1].executed : x.executed));
        ATS.chart(p + "ex-b", cv(root, p + "ex-b"), { type: "bar", data: { labels: s.map((x) => wk(x.we)), datasets: [{ label: "Executed this week", data: thr, backgroundColor: C.indigo, borderRadius: 5 }] },
          options: Object.assign(U.base(), { plugins: { legend: { display: false } }, scales: U.axes() }) });
      },
    };
  };

  // ---------------------------------------------------------------- readiness
  P.readiness = function (res, ctx) {
    const d = res.detail;
    const areas = K.READINESS_AREAS || [];
    const cell = (a) => `<td><span class="sx-cellrag" style="background:${ragFill(a.rag)}" title="${esc(a.note || "No note")}">${U.ragLetter(a.rag)}</span></td>`;
    const left = `<div class="table-wrap"><table class="sx-matrix"><thead><tr><th style="text-align:left">Topic</th><th>SIT start</th><th>Overall</th>${areas.map((a) => `<th>${ml(a.label)}</th>`).join("")}</tr></thead><tbody>
      ${d.rows.map((r) => `<tr><td class="topic">${ml(r.topic)}</td><td>${r.sitStart ? D.fmt(r.sitStart, false) : "—"}</td><td><span class="sx-cellrag" style="background:${ragFill(r.overall)}">${U.ragLetter(r.overall)}</span></td>${areas.map((a) => cell(r.areas[a.key] || { rag: "" })).join("")}</tr>`).join("")}</tbody></table></div>
      <div class="sx-ctitle">Notes <span class="sx-csub">· one line per column of the Readiness sheet; line breaks in the cell are kept</span></div>
      ${d.rows.map((r) => {
        const line = (label, text, cls) => (text ? `<p class="rd-line ${cls || ""}"><b>${ml(label)}</b><span>${U.ml(text)}</span></p>` : "");
        return `<div class="sx-panel rd-panel"><h5>${ml(r.topic)} ${R.chip(r.overall)}</h5>${areas.map((a) => line(a.label, r.areas[a.key] && r.areas[a.key].note)).join("")}${line("Road to Green", r.roadToGreen, "rd-green")}${line("Notes", r.notes, "rd-notes")}</div>`;
      }).join("")}`;
    return { left, draw() {} };
  };

  // ---------------------------------------------------------------- RAID (overview; each log has its own page)
  P.raid = function (res, ctx) {
    const s = res.detail, p = ctx.prefix;
    if (res.empty) return { left: U.noData("RAID log not loaded"), draw() {} };
    const raid = ctx.raid || {};
    const cards = [
      ["risks", "Risks", s.openRisks, `open · ${s.riskBands.filter((b) => /High/.test(b.label)).reduce((a, b) => a + b.n, 0)} High / Very High`],
      ["issues", "Issues", s.openIssues, `open · ${s.issueBands.filter((b) => /High/.test(b.label)).reduce((a, b) => a + b.n, 0)} High / Very High`],
      ["assumptions", "Assumptions", s.unconfirmedAssumptions, `unconfirmed of ${(raid.assumptions || []).filter((a) => !a.archived).length}`],
      ["deps", "Dependencies", s.openDeps, `open · ${s.depsDue.length} needed in 30 days`],
      ["decisions", "Decisions", s.decisionsPending || 0, `pending of ${s.decisionsTotal || 0} logged`],
    ];
    const attention = s.risksOpen.filter((r) => /High/.test(r.rating)).map((r) => ({ rec: r, kind: "Risk", id: r.id, title: r.title, rating: r.rating, owner: r.owner, score: r.score || 0 }))
      .concat(s.issuesOpen.filter((i) => /High/.test(i.rating)).map((i) => ({ rec: i, kind: "Issue", id: i.id, title: i.title, rating: i.rating, owner: i.owner, score: i.score || 0 }))).sort((a, b) => b.score - a.score);
    const left = `<div class="sx-ctitle">The RAID log at a glance <span class="sx-csub">· click a card to open its page</span></div>
      <div class="sx-stats">${cards.map((c) => `<button type="button" class="sx-stat" data-go="${c[0]}" style="text-align:left;cursor:pointer"><b>${c[2]}</b><span>${ml(c[1])}</span><small class="sx-dim" style="display:block;margin-top:2px">${ml(c[3])}</small></button>`).join("")}</div>
      <div class="sx-grid2"><div><div class="sx-ctitle">Open risks by rating</div>${ATS.raid.bandBars(s.riskBands)}</div><div><div class="sx-ctitle">Open issues by rating</div>${ATS.raid.bandBars(s.issueBands)}</div></div>
      <div><div class="sx-ctitle">Needs attention <span class="sx-csub">· open High / Very High risks and issues</span></div>${attention.length ? U.table(["Type", "ID", "Item", "Rating", "Owner"], attention.slice(0, 8).map((a) => [a.kind, U.raw(`<b>${ml(a.id)}</b>${U.att(a.rec, a.kind + " " + a.id)}`), a.title.length > 120 ? a.title.slice(0, 119) + "…" : a.title, U.raw(ATS.raid.ratingChip(a.rating)), a.owner]), { wrap: true }) : '<div class="sx-empty-note">No High or Very High risks or issues are open.</div>'}</div>`;
    return { left, draw(root) { root.querySelectorAll("[data-go]").forEach((b) => (b.onclick = () => ctx.open(b.dataset.go))); } };
  };
})();
