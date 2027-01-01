/* ============================================================
   Shared UI builders for the program sections
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const D = ATS.date, N = ATS.num, R = ATS.rag, K = ATS.kpi, esc = ATS.dom.esc, ml = ATS.dom.ml;
  const U = (ATS.ui = {});

  U.C = { teal: "#0ea5a0", navy: "#1b2a4a", indigo: "#6366f1", amber: "#f5a524", red: "#ef4444", green: "#22c55e", slate: "#94a3b8", sky: "#38bdf8", violet: "#8b5cf6", get grid() { return ATS.cssVar("--fill", "#eef1f6"); } };
  U.ragLetter = (r) => ({ Green: "G", Amber: "A", Red: "R" }[r] || "–");

  U.ragBadge = function (res, label) {
    const ov = res.ragOverridden ? `<span class="ov" title="Computed from data: ${esc(res.autoRag)}">overridden</span>` : "";
    return `<div class="sx-rag-badge"><div class="big" style="background:${R.color(res.rag)}">${U.ragLetter(res.rag)}</div><small>${ml(label || (res.rag === "Grey" ? "N/A" : res.rag))}</small>${ov}</div>`;
  };

  U.deltaChip = function (res, label) {
    const d = K.delta(res);
    if (!d) return "";
    const cls = d.good == null ? "neu" : d.good ? "good" : "bad";
    return `<span class="sx-delta ${cls}" title="vs ${esc(res.prev ? "previous period" : "")}">${ml(d.text)}${label ? " " + ml(label) : ""}</span>`;
  };

  // attachment chip for a record (pictures / Outlook emails placed on its row in Excel); "" when it has none
  U.att = (rec, label) => (ATS.att && ATS.att.chipFor ? ATS.att.chipFor(rec, label) : "");

  // Modal focus trap for a Tab keydown inside `container`: keep Tab cycling within it (focusables recomputed
  // per press — dialogs re-render). Shared by the attachment viewer and the help modal (#34).
  U.trapTab = function (e, container) {
    if (!container) return;
    const focusables = Array.from(container.querySelectorAll('button, a[href], input, select, textarea, iframe, [tabindex]'))
      .filter((x) => !x.disabled && x.getAttribute("tabindex") !== "-1" && (x.offsetParent !== null || x.getClientRects().length));
    if (!focusables.length) { e.preventDefault(); return; }
    const first = focusables[0], last = focusables[focusables.length - 1], active = document.activeElement;
    if (e.shiftKey && (active === first || !container.contains(active))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (active === last || !container.contains(active))) { e.preventDefault(); first.focus(); }
  };

  U.ml = ATS.dom.ml;

  // Escape-by-default: U.stat values, U.slide sub/foot and U.table cells are escaped unless wrapped
  // in U.raw(...), which marks intentional HTML (chips, links, bold ids) built from already-escaped parts.
  U.raw = (html) => ({ raw: html == null ? "" : String(html) });
  const isRaw = (v) => v != null && typeof v === "object" && "raw" in v;
  const cellHtml = (c) => (isRaw(c) ? c.raw : ml(c));
  U.list = (arr) => (arr && arr.length ? `<ul>${arr.map((x) => `<li>${U.ml(x)}</li>`).join("")}</ul>` : `<div class="sx-empty-note">Nothing to report.</div>`);

  // The Updates section: points typed on the workbook's Updates sheet for this KPI and period (always on Test Execution Progress)
  U.updates = function (res) {
    const ups = res.updates || [];
    if (!ups.length && res.key !== "execution") return "";
    const body = ups.length
      ? `<ul class="up-list">${ups.map((u) => `<li>${U.ml(u.text)}<span class="up-meta">${u.owner ? ml(u.owner) + " · " : ""}W/E ${D.fmt(u.weekEnding, false)}</span></li>`).join("")}</ul>`
      : `<div class="sx-empty-note">No updates for this period. Add rows to the <b>Updates</b> sheet of your workbook: Week Ending, KPI = ${ml(res.name)}, Update.</div>`;
    return `<div class="sx-panel up"><h5>Updates <span class="tag excel" title="Typed on the Updates sheet of your workbook">From Excel</span><span class="up-n">${ups.length ? ups.length + (ups.length === 1 ? " point" : " points") : ""}</span></h5>${body}</div>`;
  };

  // Go to Green panel: appears only while the KPI is Amber or Red. The plan text is the
  // Commentary sheet's Go to Green column; with none recorded the panel says so plainly
  // (and the Data Quality page flags the gap). A "worsened" badge marks a KPI that also
  // dropped a band vs the previous period.
  U.goToGreen = function (res) {
    if (res.rag !== "Amber" && res.rag !== "Red") return "";
    const tag = res.src && res.src.goToGreen === "excel" ? `<span class="tag excel" title="Written in the Commentary sheet of your workbook">From Excel</span>` : "";
    const worse = res.prev && K.worsened(res.rag, res.prev.rag) ? `<span class="sx-change down">▼ Worsened vs last period (${res.prev.rag} → ${res.rag})</span>` : "";
    const body = res.goToGreen && res.goToGreen.length
      ? U.list(res.goToGreen)
      : `<div class="sx-empty-note">No Go to Green plan recorded. Add one in the <b>Commentary</b> sheet of your workbook — KPI = ${ml(res.name)}, column <b>Go to Green</b> — so the path back to Green is on record.</div>`;
    return `<div class="sx-panel gg"><h5>Go to Green ${tag}</h5>${worse}${body}</div>`;
  };

  U.narrative = function (res) {
    const t = (k) => (res.src && res.src[k] === "excel" ? `<span class="tag excel" title="Written in the Commentary sheet of your workbook">From Excel</span>` : `<span class="tag" title="Drafted automatically from the numbers — add a row in the Commentary sheet to override">Auto-drafted</span>`);
    return `
      <div class="sx-panel hi"><h5>Key Highlights ${t("highlights")}${U.att(res.manual, "Commentary — " + res.name)}${res.snapAtt ? ATS.att.chip(res.snapAtt, "Weekly snapshot") : ""}</h5>${U.list(res.highlights)}</div>
      <div class="sx-panel co"><h5>Area of Concern ${t("concern")}</h5>${U.list(res.concern)}</div>
      <div class="sx-panel ac"><h5>Actions Underway ${t("actions")}</h5>${U.list(res.actions)}</div>
      <div class="sx-panel ex"><h5>Executive Commentary ${t("exec")}</h5><p>${ml(res.exec || "—")}</p></div>${U.goToGreen(res)}${U.updates(res)}`;
  };

  // generic slide wrapper
  U.slide = function (o) {
    const id = o.id || "sx-slide-" + Math.random().toString(36).slice(2, 7);
    return `
      <article class="sx-slide" id="${id}">
        <header class="sx-slide-head">
          <div><div class="sx-slide-eyebrow">${ml(o.eyebrow || "")}</div><h3>${ml(o.title)}</h3>${o.sub ? `<div class="sx-slide-sub">${cellHtml(o.sub)}</div>` : ""}</div>
          ${o.badge || ""}
        </header>
        <div class="${o.single ? "" : "sx-body"}">${o.single ? o.left : `<div class="sx-left">${o.left}</div><div class="sx-right">${o.right || ""}</div>`}</div>
        <footer class="sx-slide-foot"><span>${o.foot ? cellHtml(o.foot) : ""}</span>
          <span class="sx-foot-btns" data-export="${id}">
            <button class="btn btn-outline btn-sm" data-act="copy">Copy as picture</button>
            <button class="btn btn-outline btn-sm" data-act="png">Download PNG</button>
          </span></footer>
      </article>`;
  };
  // wire the export buttons inside root
  U.wireExports = function (root, fname) {
    root.querySelectorAll("[data-export]").forEach((bar) => {
      const el = document.getElementById(bar.getAttribute("data-export"));
      bar.querySelectorAll("button").forEach((b) => {
        b.onclick = async () => {
          bar.style.visibility = "hidden";
          try { await (b.dataset.act === "copy" ? ATS.copyElementImage(el, fname) : ATS.downloadElementImage(el, fname)); }
          finally { bar.style.visibility = ""; }
        };
      });
    });
  };

  U.stat = (value, label, extra) => `<div class="sx-stat"><b>${isRaw(value) ? value.raw : esc(value)}</b><span>${ml(label)}</span>${extra || ""}</div>`;
  // #39: the canvas carries role="img", an escaped accessible name and fallback text
  // pointing at the same figures in the page's stats/tables (shown only where canvas
  // itself is unsupported or blocked)
  U.chartBox = (id, h, title, sub) => { const nm = title || "Chart"; return `<div>${title ? `<div class="sx-ctitle">${ml(title)}${sub ? ` <span class="sx-csub">· ${ml(sub)}</span>` : ""}</div>` : ""}<div class="sx-chartbox" style="height:${h}px"><canvas id="${id}" role="img" aria-label="${esc(nm)} — chart">${ml(nm)}: chart — the figures are in the stats and tables on this page.</canvas></div></div>`; };

  U.sparkline = function (vals, color, w, h) {
    w = w || 96; h = h || 28;
    const v = (vals || []).filter((x) => x != null && !isNaN(x));
    if (v.length < 2) return `<svg class="sx-spark" width="${w}" height="${h}"></svg>`;
    const mn = Math.min(...v), mx = Math.max(...v), rng = mx - mn || 1;
    const pts = v.map((x, i) => [(i / (v.length - 1)) * (w - 4) + 2, h - 3 - ((x - mn) / rng) * (h - 8)]);
    const path = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
    const last = pts[pts.length - 1];
    return `<svg class="sx-spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><path d="${path}" fill="none" stroke="${color}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/><circle cx="${last[0]}" cy="${last[1]}" r="3" fill="${color}"/></svg>`;
  };

  U.ring = function (pct, color, size, label) {
    size = size || 96;
    const r = size / 2 - 8, c = 2 * Math.PI * r, p = Math.max(0, Math.min(1, pct || 0));
    return `<svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}"><circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="rgba(255,255,255,.15)" stroke-width="9"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${r}" fill="none" stroke="${color}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(c * p).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 ${size / 2} ${size / 2})"/>
      <text x="50%" y="50%" text-anchor="middle" dominant-baseline="central" fill="#fff" font-size="${size * 0.28}" font-weight="800">${esc(label)}</text></svg>`;
  };

  U.tile = function (res, withSpark) {
    const d = U.deltaChip(res);
    const val = res.metric ? res.metric.text : res.empty ? "—" : "";
    return `
      <button class="sx-tile" data-kpi="${res.key}">
        <span class="glow" style="background:${R.color(res.rag)}"></span>
        <div class="t-top"><div class="t-name">${ml(res.name)}</div>${R.chip(res.rag)}</div>
        <div class="t-val">${ml(val)}</div>
        <div class="t-pos">${ml(res.position)}</div>
        <div class="t-foot"><span class="cad">${ml(res.cadence)}</span>${withSpark ? U.sparkline(withSpark.vals, R.color(res.rag)) : d}</div>
      </button>`;
  };

  U.table = function (heads, rows, opts) {
    opts = opts || {};
    return `<div class="table-wrap"><table class="data-table"><thead><tr>${heads.map((h) => `<th style="cursor:default">${ml(h)}</th>`).join("")}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td class="${opts.wrap ? "sx-wrap" : ""}">${cellHtml(c)}</td>`).join("")}</tr>`).join("") || `<tr><td colspan="${heads.length}" style="text-align:center;color:var(--sub);padding:18px">No data</td></tr>`}</tbody></table></div>`;
  };

  // common chart option fragments
  U.axes = (o) => { const tick = ATS.cssVar("--sub", "#667085"); return Object.assign({ x: { grid: { display: false }, ticks: { color: tick, font: { size: 11 } } }, y: { grid: { color: U.C.grid }, ticks: { color: tick, font: { size: 11 } }, beginAtZero: true } }, o || {}); };
  U.base = () => ATS.chartBase();
  U.shortWeek = (we) => D.fmt(we, false);

  // simple tab-nav for pages
  U.noData = (what) => `<div class="empty-state" style="padding:50px 20px"><h2>${ml(what || "No data")}</h2><p>Nothing to show for this period yet. Add the rows in the Excel workbook and refresh.</p></div>`;
})();
