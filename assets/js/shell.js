/* ============================================================
   App shell — sidebar, routing between sections, portfolio selector, data loading UI
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const $ = ATS.dom.$, $all = ATS.dom.$all, esc = ATS.dom.esc;

  const SECTIONS = {
    programme: { title: "Programme Overview", crumb: "All portfolios side by side — click any dot, card or bar to drill in", mod: () => ATS.programme, portfolioPicker: false },
    monthly: { title: "Monthly Council", crumb: "Unified quality council pack — arrow keys move between pages", mod: () => ATS.monthly, portfolioPicker: true },
    weekly: { title: "Weekly Report", crumb: "Weekly delivery & quality report — same data, sliced by week", mod: () => ATS.weekly, portfolioPicker: true },
    poap: { title: "POAP — Plan on a Page", crumb: "Interactive programme roadmap for the selected portfolio", portfolioPicker: true },
    tests: { title: "Test Management", crumb: "Test cases and their status from Jira, with automation — click anything to drill in", mod: () => ATS.testsPage, portfolioPicker: false, noExport: true },
    settings: { title: "Settings", crumb: "SharePoint folder, Jira and Confluence connections, and test mapping", mod: () => ATS.settingsPage, portfolioPicker: false, noExport: true },
  };
  let current = "programme";
  let poapMounted = false, poapFor = null;

  const shell = (ATS.shell = {});

  shell.currentView = () => current;

  shell.go = function (id) {
    // #29: user navigation is refused while a PDF export renders into the live stage
    if (ATS.pdfExporting && ATS.pdfExporting()) { ATS.toast("PDF export already in progress…"); return; }
    if (!SECTIONS[id]) id = "programme";
    current = id;
    try { sessionStorage.setItem("ats_last_view", id); } catch (e) {}
    $all(".nav-item").forEach((b) => b.classList.toggle("active", b.getAttribute("data-view") === id));
    $all(".view").forEach((v) => v.classList.remove("active"));
    $("#view-" + id).classList.add("active");
    const s = SECTIONS[id];
    $("#view-title").textContent = s.title;
    $("#view-crumb").textContent = s.crumb;
    shell.render();
    window.scrollTo({ top: 0, behavior: "auto" });
  };

  shell.render = function () {
    updateChrome();
    const el = $("#view-" + current);
    if (current === "poap") return renderPoap(el);
    const mod = SECTIONS[current].mod();
    if (!mod) return;
    if (!mod.root()) mod.mount(el);
    mod.render();
  };

  function renderPoap(el) {
    const st = ATS.store;
    if (!ATS.poap || !ATS.poap.render) { el.innerHTML = `<div class="card card-pad sx-load-card"><h2>POAP module not found</h2><p class="text-sub">assets/js/poap.js is missing.</p></div>`; poapMounted = false; return; }
    if (!ATS.hasData()) { el.innerHTML = ATS.emptyCard("POAP — Plan on a Page"); ATS.wireEmptyCard(el); poapMounted = false; return; }
    if (!st.poap) {
      el.innerHTML = `<div class="card card-pad sx-load-card"><div class="sx-eyebrow">POAP — Plan on a Page</div><h2 style="margin:6px 0 8px">No POAP for ${esc(st.current)}</h2>
        <p class="text-sm text-sub" style="line-height:1.6;margin:0">Put this portfolio's <b>ATS_POAP.xlsx</b> (copy of <code>templates/ATS_POAP_Template.xlsx</code>) in the same folder as its weekly workbook, then click <b>Refresh data</b>.</p></div>`;
      const withPoap = ATS.portfolioNames().filter((n) => ATS.store.portfolios[n] && ATS.store.portfolios[n].poap);
      if (withPoap.length) {
        el.querySelector(".sx-load-card").insertAdjacentHTML("beforeend", `<p class="text-sm text-sub" style="margin:14px 0 6px">Portfolios that do have a POAP:</p><div class="row">${withPoap.map((n) => `<button class="btn btn-outline btn-sm" data-pf="${esc(n)}">${esc(n)}</button>`).join("")}</div>`);
        el.querySelectorAll("[data-pf]").forEach((b) => (b.onclick = () => ATS.setPortfolio(b.dataset.pf)));
      }
      poapMounted = false; return;
    }
    if (!poapMounted || poapFor !== st.current || !el.querySelector("#poap-root")) {
      el.innerHTML = '<div id="poap-root"></div>';
      ATS.poap.mount(el.querySelector("#poap-root"));
      poapMounted = true; poapFor = st.current;
    }
    ATS.poap.render(st.poap, { today: new Date(), sampleMode: ATS.isSample(), kpi: st.kpi, raid: st.raid });
  }

  // ------------------------------------------------------------------ chrome: selector + sidebar data panel
  function updateChrome() {
    const st = ATS.store, meta = st.meta || {};
    document.body.classList.toggle("is-sample", !!ATS.isSample());
    const names = ATS.portfolioNames();
    // portfolio picker (only for sections that show ONE portfolio)
    const wrap = $("#portfolio-wrap"), sel = $("#portfolio-select");
    const show = names.length > 0 && SECTIONS[current].portfolioPicker;
    wrap.style.display = show ? "inline-flex" : "none";
    if (!document.body.classList.contains("present-mode")) { $("#btn-pdf").style.display = $("#btn-present").style.display = SECTIONS[current].noExport ? "none" : ""; }
    // #38: with nothing loaded there is nothing to export — disable rather than click-to-find-out
    // (ATS.exportPdf also refuses, as the backstop for the in-page export buttons). The exporting
    // term keeps this from re-enabling the button when a re-render lands mid-export (#29).
    const pdfBtn = $("#btn-pdf");
    if (pdfBtn) pdfBtn.disabled = !ATS.hasData() || !!(ATS.pdfExporting && ATS.pdfExporting());
    if (show) {
      sel.innerHTML = names.map((n) => `<option value="${esc(n)}" ${n === st.current ? "selected" : ""}>${esc(n)}</option>`).join("");
      sel.disabled = names.length < 2;
    }
    // sidebar
    const k = st.kpi;
    $("#side-program").textContent = (k && k.config.programme) || (names.length > 1 ? "Programme" : (k && k.config.programName) || "Executive Dashboard");
    const files = [["kpi", "Weekly data workbook"], ["poap", "POAP workbook"], ["raid", "RAID log"]];
    const head = names.length ? `<div class="side-file ok" style="color:#fff;font-weight:700;margin-bottom:2px">${names.length} portfolio${names.length === 1 ? "" : "s"} loaded</div>${st.current && current !== "programme" ? `<div class="side-file" style="margin-bottom:4px">Showing: <b style="color:#dbe6ff">${esc(st.current)}</b></div>` : ""}` : "";
    $("#side-files").innerHTML = head + (names.length && current !== "programme" ? files.map(([key, label]) => `<div class="side-file ${st[key] ? "ok" : ""}"><i></i>${esc(label)}</div>`).join("") : "");
    const when = meta.loadedAt ? new Date(meta.loadedAt).toLocaleString() : "";
    $("#program-status").innerHTML = meta.source === "folder" ? `Folder <b>${esc(meta.label || "")}</b><br>Loaded ${esc(when)}` : ATS.damagedSaveCleared ? "Saved data was damaged and has been cleared — load your folder again." : "No data loaded yet.";
  }

  // ------------------------------------------------------------------ loading
  function summarise(report) {
    return report.map((r) => `${r.kind === "ignored" ? "–" : r.kind === "error" ? "✗" : "✓"} ${r.dir ? r.dir + "/" : ""}${r.name}${r.note ? " — " + r.note : ""}`).join("\n");
  }
  shell.load = async function (kind) {
    // #29: loading/replacing data re-renders the section mid-export — refuse (covers sidebar Load/Refresh, council data-load and Settings load)
    if (ATS.pdfExporting && ATS.pdfExporting()) { ATS.toast("PDF export already in progress…"); return; }
    ATS.toast("Reading workbooks…");
    const res = kind === "files" ? await ATS.pickFiles() : kind === "refresh" ? await ATS.resync() : await ATS.pickFolder();
    if (res.cancelled) return;
    if (res.denied) { ATS.toast("Folder access was not granted", "err"); return; }
    if (!res.ok) {
      alert("No ATS workbooks were recognised in that selection.\n\nExpected files containing:\n • sheets Weekly_Snapshot + Defect_Log (weekly data workbook — one per portfolio)\n • sheet POAP_Plan (POAP workbook)\n • sheets Risks + Issues (RAID log)\n\n" + summarise(res.report));
      return;
    }
    const n = (res.portfolios || []).length;
    if (!n && res.tests) {
      if (res.testsSaveError) ATS.toast("Loaded test management data, but it could not be saved in this browser, so it will not be here next visit — free up storage and load again", "err");
      else ATS.toast("Loaded test management data. Open Test Management to see it.", "ok");
      return;
    }
    if (res.saveError) ATS.toast(`Loaded ${n} portfolio${n === 1 ? "" : "s"}, but they could not be saved in this browser, so they will not be here next visit — free up storage and load again`, "err");
    else ATS.toast(`Loaded ${n} portfolio${n === 1 ? "" : "s"}: ${res.portfolios.slice(0, 4).join(", ")}${n > 4 ? "…" : ""}`, "ok");
    // follow-up messages queue a full toast life (2.8s) apart: ATS.toast is a single element,
    // so anything scheduled sooner would replace a message — above all a save-error warning —
    // before it has had its full time on screen
    let toastAt = 2800;
    if (res.testsSaveError) { setTimeout(() => ATS.toast("The test management data in that load could not be saved in this browser, so it will not be here next visit — free up storage and load again", "err"), toastAt); toastAt += 2800; }
    if (res.unused && res.unused.length) setTimeout(() => ATS.toast(`${res.unused.length} workbook(s) were not used because another file was chosen for the same portfolio (the most recently saved): ${res.unused.slice(0, 3).join(", ")}${res.unused.length > 3 ? "…" : ""}`), toastAt);
  };

  // ------------------------------------------------------------------ boot
  async function boot() {
    $("#btn-load-program").onclick = () => shell.load("folder");
    $("#btn-refresh-program").onclick = () => shell.load("refresh");
    // #39: the button cycles Auto -> Dark -> Light and names the CURRENT mode (a cycle
    // button is not a toggle, so no aria-pressed — the aria-label names the mode in
    // force and the one a click selects next)
    const themeLabel = () => { const l = $("#theme-label"), b = $("#btn-theme"); if (!l || !b) return; const mode = ATS.theme.get(), eff = ATS.theme.effective(); const cur = mode === "" ? `Auto (${eff})` : mode === "dark" ? "Dark" : "Light"; const next = mode === "" ? "Dark" : mode === "dark" ? "Light" : "Auto"; l.textContent = mode === "" ? `Theme: Auto (${eff})` : `${cur} mode`; b.title = `Switch to ${next} mode`; b.setAttribute("aria-label", `Theme: ${cur}. Switch to ${next} mode.`); b.classList.toggle("is-dark", eff === "dark"); };
    const tb = $("#btn-theme"); if (tb) tb.onclick = () => {
      // #29: flipping the theme re-renders the section mid-export — refuse
      if (ATS.pdfExporting && ATS.pdfExporting()) { ATS.toast("PDF export already in progress…"); return; }
      ATS.theme.cycle();
    };
    ATS.on("theme", themeLabel); themeLabel();
    // narrow-shell drawer (#35): the sidebar is off-canvas under 900px (style.css); the
    // hamburger toggles it, scrim / nav choice / Escape close it, and focus returns to the
    // hamburger whenever it closes so keyboard users are never left on a hidden element
    const navBtn = $("#btn-nav"), navMq = window.matchMedia("(max-width: 900px)");
    const setNav = (open, focusBtn) => {
      document.body.classList.toggle("nav-open", open);
      if (navBtn) {
        navBtn.setAttribute("aria-expanded", open ? "true" : "false");
        navBtn.setAttribute("aria-label", open ? "Close navigation" : "Open navigation");
        if (!open && focusBtn && navBtn.offsetParent) navBtn.focus();
      }
    };
    if (navBtn) navBtn.onclick = () => setNav(!document.body.classList.contains("nav-open"), true);
    const scrim = $("#nav-scrim"); if (scrim) scrim.onclick = () => setNav(false, true);
    if (navMq.addEventListener) navMq.addEventListener("change", (e) => { if (!e.matches) setNav(false, false); });
    $("#portfolio-select").onchange = (e) => {
      // #29: switching portfolio re-renders the section mid-export — refuse and restore the picker
      if (ATS.pdfExporting && ATS.pdfExporting()) { ATS.toast("PDF export already in progress…"); e.target.value = ATS.store.current; return; }
      ATS.setPortfolio(e.target.value);
    };
    // entering hides the Present button and exiting hides the Exit button — hand focus to the one that replaces it, never to <body>
    $("#btn-present").onclick = () => { document.body.classList.add("present-mode"); $("#btn-present").style.display = "none"; $("#btn-pdf").style.display = "none"; const ex = $("#btn-present-exit"); ex.style.display = "inline-flex"; ex.focus(); };
    $("#btn-present-exit").onclick = () => { document.body.classList.remove("present-mode"); $("#btn-present").style.display = ""; $("#btn-pdf").style.display = ""; $("#btn-present-exit").style.display = "none"; $("#btn-present").focus(); };
    $("#btn-pdf").onclick = () => (ATS.exportPdf ? ATS.exportPdf() : ATS.toast("PDF export not available", "err"));
    // warn before closing/reloading only while a save is still landing (the load path awaits
    // its saves before signalling success, so this covers portfolio switches and the
    // fire-and-forget test-data saves from a Jira pull, setDocs or dropBoard)
    window.addEventListener("beforeunload", (e) => { if ((ATS.savePending && ATS.savePending()) || (ATS.tests && ATS.tests.savePending && ATS.tests.savePending())) { e.preventDefault(); e.returnValue = ""; } });
    ATS.on("data", () => { poapMounted = false; shell.render(); });
    ATS.on("portfolio", () => { poapMounted = false; shell.render(); });

    await ATS.loadPersisted();
    await ATS.dash.loadShared();                                 // dashboards.json committed next to index.html (Pages build)
    await ATS.tests.restore();                                   // test cases from an earlier Jira pull / import
    let start = "programme";
    try { start = sessionStorage.getItem("ats_last_view") || "programme"; } catch (e) {}
    if (ATS.portfolioNames().length === 1 && start === "programme") start = "monthly";
    $all(".nav-item").forEach((b) => (b.onclick = () => { setNav(false, true); shell.go(b.getAttribute("data-view")); }));
    shell.go(start);

    document.addEventListener("keydown", (e) => {
      if (e.target && /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
      if (e.key === "Escape") {
        // an open drawer takes Escape first (it cannot be open in present mode: the sidebar is hidden there)
        if (document.body.classList.contains("nav-open")) { setNav(false, true); return; }
        const b = $("#btn-present-exit"); if (b && b.offsetParent) b.click();
      }
      if (current === "monthly" || current === "weekly") {
        const mod = SECTIONS[current].mod();
        if (e.key === "ArrowRight" || e.key === "PageDown") mod.step(1);
        else if (e.key === "ArrowLeft" || e.key === "PageUp") mod.step(-1);
      }
    });
  }
  document.addEventListener("DOMContentLoaded", boot);
})();
