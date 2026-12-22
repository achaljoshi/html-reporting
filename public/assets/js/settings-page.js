/* ============================================================
   Settings page: SharePoint folder, Jira, Confluence, and how Jira test cases map onto portfolios, topics, status and automation.
   Everything saves as you type (this browser only). Tokens are never shown again after typing and never leave the browser.
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const S = ATS.settings, T = ATS.tests, esc = ATS.dom.esc, $ = ATS.dom.$;
  const V = { fields: [], res: {}, busy: {} };
  let rootEl = null;
  const safeUrl = (u) => (/^https?:\/\//i.test(u || "") ? u : "");

  ATS.settingsPage = {
    root: () => (rootEl && rootEl.isConnected ? rootEl : null),
    mount(el) { el.innerHTML = `<div class="st-root"></div>`; rootEl = el.querySelector(".st-root"); },
    render,
  };

  // ---- small form builders (every input carries data-path; a secret carries data-secret)
  const val = (p) => S.get(p);
  const hbtn = (topic) => (ATS.help ? " " + ATS.help.btn(topic) : "");
  const input = (p, label, o) => { o = o || {}; return `<label class="st-f ${o.wide ? "wide" : ""}"><span>${esc(label)}${o.help ? hbtn(o.help) : ""}</span><input type="${o.type || "text"}" data-path="${p}" value="${esc(val(p) || "")}" placeholder="${esc(o.ph || "")}" ${o.list ? `list="${o.list}"` : ""} autocomplete="off" spellcheck="false">${o.hint ? `<small>${o.hint}</small>` : ""}</label>`; };
  const area = (p, label, o) => { o = o || {}; return `<label class="st-f wide"><span>${esc(label)}${o.help ? hbtn(o.help) : ""}</span><textarea data-path="${p}" rows="${o.rows || 3}" placeholder="${esc(o.ph || "")}" spellcheck="false">${esc(val(p) || "")}</textarea>${o.hint ? `<small>${o.hint}</small>` : ""}</label>`; };
  const select = (p, label, opts, o) => { o = o || {}; return `<label class="st-f ${o.wide ? "wide" : ""}"><span>${esc(label)}${o.help ? hbtn(o.help) : ""}</span><select data-path="${p}" data-rerender="1">${opts.map(([v, t]) => `<option value="${esc(v)}" ${val(p) === v ? "selected" : ""}>${esc(t)}</option>`).join("")}</select>${o.hint ? `<small>${o.hint}</small>` : ""}</label>`; };
  const check = (p, label, hint) => `<label class="st-check"><input type="checkbox" data-path="${p}" ${val(p) ? "checked" : ""}><span><b>${esc(label)}</b>${hint ? `<small>${hint}</small>` : ""}</span></label>`;
  const secret = (svc, label, help) => `<label class="st-f"><span>${esc(label)}${help ? hbtn(help) : ""}</span><input type="password" data-secret="${svc}" value="" placeholder="${S.secret(svc) ? "•••••••• saved for this session" : "Paste token here"}" autocomplete="new-password" spellcheck="false"></label>`;
  const result = (svc) => (V.res[svc] ? `<div class="st-res ${V.res[svc].ok ? "ok" : "bad"}"><b>${esc(V.res[svc].title)}</b>${V.res[svc].lines.length ? `<ul>${V.res[svc].lines.map((l) => `<li>${esc(l)}</li>`).join("")}</ul>` : ""}</div>` : "");
  const card = (id, title, sub, body, help) => `<section class="card card-pad st-card" id="st-${id}"><div class="st-h"><div><h3>${esc(title)}${help ? hbtn(help) : ""}</h3><div class="st-sub">${sub}</div></div></div>${body}</section>`;

  function render() {
    if (!rootEl || !rootEl.isConnected) return;
    const scroll = window.scrollY, active = document.activeElement && document.activeElement.dataset && (document.activeElement.dataset.path || document.activeElement.dataset.secret);
    rootEl.innerHTML = `<div class="sx-head"><div><div class="sx-eyebrow">Setup</div><h2>Settings</h2><div class="sx-sub">Where your Excel files live, and how the dashboard reaches Jira and Confluence. Saved in this browser as you type.</div></div>
        <div class="sx-controls">${ATS.help ? ATS.help.btn("overview", { label: "Setup help" }) : ""}<span class="st-saved" id="st-saved"></span></div></div>
      <nav class="st-nav"><a href="#st-sharepoint" data-jump="sharepoint">SharePoint</a><a href="#st-jira" data-jump="jira">Jira</a><a href="#st-confluence" data-jump="confluence">Confluence</a><a href="#st-mapping" data-jump="mapping">Test mapping</a><a href="#st-files" data-jump="files">Settings file</a></nav>
      ${sharepoint()}${jira()}${confluence()}${mapping()}${files()}
      <datalist id="st-fields">${V.fields.map((f) => `<option value="${esc(f.id)}">${esc(f.name)}${f.custom ? " (custom)" : ""}</option>`).join("")}</datalist>`;
    wire();
    window.scrollTo(0, scroll);
    if (active) { const el = rootEl.querySelector(`[data-path="${active}"],[data-secret="${active}"]`); if (el && el.type !== "select-one") el.focus(); }
  }

  function sharepoint() {
    const f = S.get("sharepoint"), url = safeUrl(f.folderUrl);
    return card("sharepoint", "SharePoint folder", "The shared folder where all your Excel workbooks live, so clients can open the same data.", `
      <div class="st-grid">${input("sharepoint.siteUrl", "SharePoint site URL", { ph: "https://yourorg.sharepoint.com/sites/ATS", wide: true })}
        ${input("sharepoint.folderUrl", "Link to the folder", { ph: "https://yourorg.sharepoint.com/sites/ATS/Shared Documents/ATS_Program", wide: true, hint: "Copy it from SharePoint: open the folder → Copy link." })}
        ${input("sharepoint.libraryName", "Library / folder name", { ph: "Shared Documents / ATS_Program" })}${input("sharepoint.folderLabel", "Synced folder on your PC", { ph: "OneDrive - YourOrg\\ATS_Program", hint: "Where the synced copy appears in File Explorer / Finder." })}
        ${area("sharepoint.notes", "Notes for your team", { rows: 2, ph: "Who owns the folder, who has access, update schedule…" })}</div>
      <div class="row"><button class="btn btn-primary btn-sm" data-act="sp-open" ${url ? "" : "disabled"}>Open folder in SharePoint</button><button class="btn btn-outline btn-sm" data-act="sp-copy" ${url ? "" : "disabled"}>Copy link for clients</button><button class="btn btn-outline btn-sm" data-act="sp-load">Load program folder…</button></div>
      <div class="st-steps"><h4>How clients get the data</h4><ol>
        <li>Keep the same layout in the SharePoint folder as locally: one subfolder per portfolio holding <code>ATS_Weekly_Data.xlsx</code>, <code>ATS_POAP.xlsx</code> and the RAID log.</li>
        <li>Share the folder with your clients as <b>View only</b> (Share → enter their names → can view). They never need Jira access.</li>
        <li>Everyone clicks <b>Sync</b> (or <b>Add shortcut to OneDrive</b>) at the top of the folder in SharePoint, so it appears on their computer and stays up to date.</li>
        <li>In this dashboard each person presses <b>Load program folder</b> and picks the synced folder, then <b>Refresh data</b> after each update.</li>
        <li>After pulling from Jira, press <b>Export snapshot</b> on the Test Management page and save <code>ATS_Test_Management.xlsx</code> into this folder. The test numbers then load with everything else, with no Jira login for viewers.</li>
      </ol><p class="st-note">The dashboard does not sign in to SharePoint itself; reading the synced folder keeps your data inside your Microsoft 365 tenant and uses its permissions.</p></div>`, "sharepoint");
  }

  function jira() {
    const c = S.get("jira"), basic = c.authType === "basic";
    return card("jira", "Jira", "Jira Data Center / Server. The page calls Jira directly with your token.", `
      <div class="st-grid">${input("jira.baseUrl", "Jira base URL", { ph: "https://jira.yourorg.com", wide: true, help: "jira-url", hint: "The address you use in the browser, with the context path if there is one (for example https://host/jira). No /browse/…" })}
        ${select("jira.authType", "Sign in with", [["bearer", "Personal Access Token (recommended)"], ["basic", "Username + password or token"]], { help: "jira-auth" })}
        ${basic ? input("jira.username", "Username") : ""}${secret("jira", basic ? "Password or token" : "Personal Access Token", "jira-token")}
        ${check("jira.remember", "Remember the token on this device", "Off: forgotten when you close the tab. On: stored in this browser only. Do not tick on a shared computer.")}
        ${area("jira.jql", "JQL: which issues are your test cases", { rows: 2, help: "jira-jql", ph: "project in (ABC, DEF) AND issuetype = Test", hint: "Example: <code>project = ABC AND issuetype = Test</code>. Replace <code>project = KEY …</code> with your own." })}
        ${input("jira.connectorUrl", "Connector URL (only if Jira blocks the browser)", { ph: "http://localhost:8787/jira", wide: true, help: "jira-cors", hint: "Leave empty to call Jira directly. Otherwise run the connector (<code>tools/atlassian_connector.js</code>, see docs/JIRA_SETUP.md) and enter its address <b>ending in /jira</b>." })}</div>
      <div class="row"><button class="btn btn-primary btn-sm" data-act="jira-test" ${V.busy.jira ? "disabled" : ""}>${V.busy.jira ? "Testing…" : "Test connection"}</button><button class="btn btn-outline btn-sm" data-act="jira-fields" ${V.busy.jirafields ? "disabled" : ""}>${V.busy.jirafields ? "Reading…" : "Discover fields"}</button>${V.fields.length ? `<span class="st-dim">${V.fields.length} fields loaded. Type in a field box below to pick one.</span>` : ""}</div>${result("jira")}`, "jira-token");
  }

  function confluence() {
    const c = S.get("confluence"), basic = c.authType === "basic";
    return card("confluence", "Confluence", "Reads your test strategy, plans and reports so they are linked from Test Management.", `
      <div class="st-grid">${input("confluence.baseUrl", "Confluence base URL", { ph: "https://confluence.yourorg.com", wide: true })}
        ${select("confluence.authType", "Sign in with", [["bearer", "Personal Access Token (recommended)"], ["basic", "Username + password or token"]])}
        ${basic ? input("confluence.username", "Username") : ""}${secret("confluence", basic ? "Password or token" : "Personal Access Token", "confluence")}
        ${check("confluence.remember", "Remember the token on this device", "Stored in this browser only. Do not tick on a shared computer.")}
        ${input("confluence.spaceKey", "Space key", { ph: "ATS" })}${input("confluence.pageFilter", "Only pages whose title contains", { ph: "Test Strategy, Test Plan", hint: "Comma separated. Empty lists every page." })}
        ${input("confluence.connectorUrl", "Connector URL (optional)", { ph: "http://localhost:8787/confluence", wide: true, help: "jira-cors", hint: "Only when Confluence blocks the browser. The address ends in <b>/confluence</b>." })}</div>
      <div class="row"><button class="btn btn-primary btn-sm" data-act="conf-test" ${V.busy.confluence ? "disabled" : ""}>${V.busy.confluence ? "Testing…" : "Test connection"}</button><button class="btn btn-outline btn-sm" data-act="conf-pages">Fetch pages now</button></div>${result("confluence")}`, "confluence");
  }

  function mapping() {
    const t = S.get("tests"), pfs = ATS.portfolioNames();
    const fieldIn = (p, label) => input(p, label, { list: "st-fields", ph: "customfield_10234", hint: V.fields.length ? "Pick from the discovered list." : "Press <b>Discover fields</b> in the Jira card to pick by name." });
    const sts = T.allCases().length ? T.statuses(T.allCases()) : [];
    const fb = T.feedBoard(), fs = fb && fb.cases.length ? T.feedSummary() : null, dl = ATS.dash.list();
    return card("mapping", "Test mapping", "How Jira issues become test cases: their portfolio, topic, status and whether they are automated. Applies on the next pull (status mapping applies at once).", `
      <h4>Portfolio ${hbtn("mapping")}</h4><div class="st-grid">${select("tests.portfolioBy", "A test case belongs to a portfolio by its", [["project", "Jira project key"], ["component", "First component"], ["label", "A label listed below"], ["field", "A custom field"], ["none", "One portfolio for all tests"]])}${t.portfolioBy === "field" ? fieldIn("tests.portfolioField", "Portfolio field") : ""}
        ${area("tests.portfolioMap", "Jira value = dashboard portfolio (one per line)", { rows: 3, ph: "ABC = Child Benefit\nDEF = PAYE", hint: `Names must match the dashboard's portfolios${pfs.length ? ": " + esc(pfs.join(", ")) : " (load your program folder to see them)"}.` })}</div>
      <h4>Topic</h4><div class="st-grid">${select("tests.topicBy", "Group test cases into topics by", [["component", "First component"], ["label", "First label"], ["fixVersion", "First fix version"], ["field", "A custom field"], ["none", "No topics"]])}${t.topicBy === "field" ? fieldIn("tests.topicField", "Topic field") : ""}</div>
      <h4>Status</h4><div class="st-grid">${select("tests.statusBy", "Test status comes from", [["status", "The issue's workflow status"], ["field", "A custom field"]])}${t.statusBy === "field" ? fieldIn("tests.statusField", "Status field") : ""}</div>
      ${sts.length ? `<div class="table-wrap"><table class="data-table st-map"><thead><tr><th>Jira status</th><th>Test cases</th><th>Counts as</th></tr></thead><tbody>${sts.map((s) => `<tr><td>${esc(s.name)} ${s.mapped ? "" : '<span class="st-warn">not mapped</span>'}</td><td>${s.count}</td><td><select data-status="${esc(s.name)}">${T.BUCKETS.map((b) => `<option value="${b.id}" ${s.bucket === b.id ? "selected" : ""}>${esc(b.label)}</option>`).join("")}</select></td></tr>`).join("")}</tbody></table></div>` : `<p class="st-dim">Pull test cases once and your Jira statuses appear here to map to Passed / Failed / Blocked / Not run / Draft.</p>`}
      <h4>Automation</h4><div class="st-grid">${select("tests.autoBy", "A test is automated when its", [["label", "Label"], ["component", "Component"], ["issuetype", "Issue type"], ["field", "Custom field"], ["none", "Do not track"]])}${t.autoBy === "field" ? fieldIn("tests.autoField", "Automation field") : ""}
        ${input("tests.autoValues", "Values that mean automated", { ph: "automated, automation", hint: "Comma separated, not case sensitive." })}${input("tests.candidateValues", "Values that mean automation candidate", { ph: "automation-candidate" })}</div>
      <h4>Weekly Report</h4>${check("tests.feedKpi", "Feed Jira test counts into the Test Execution Progress KPI", "Adds planned / designed / passed / failed / blocked per topic to the Weekly Report and Monthly Council for portfolios whose name matches. Jira numbers replace Excel rows for the same topic and week; your Excel rows are never changed.")}
      ${dl.length > 1 ? `<div class="st-grid">${select("tests.feedDashboard", "Feed it from the dashboard", dl.map((d) => [d.id, d.name]))}</div>` : ""}
      ${fs ? `<p class="st-note">${fs.matched.length ? `Will feed: <b>${esc(fs.matched.join(", "))}</b>.` : "No Jira portfolio matches a dashboard portfolio yet."}${fs.unmatched.length ? ` Not matched (add them to the mapping above): <b>${esc(fs.unmatched.join(", "))}</b>.` : ""}</p>` : ""}`, "mapping");
  }

  function files() {
    return card("files", "Settings file and privacy", "Move your configuration to another computer, or start again.", `
      <div class="row"><button class="btn btn-outline btn-sm" data-act="exp">Download settings file</button><button class="btn btn-outline btn-sm" data-act="imp">Load settings file…</button><button class="btn btn-outline btn-sm" data-act="reset">Reset everything</button><input type="file" id="st-file" accept=".json" style="display:none"></div>
      <p class="st-note">The settings file has URLs and mappings but <b>never tokens</b>. Tokens are typed on each computer. Nothing here is uploaded: the page talks only to the Jira/Confluence addresses you enter.</p>`);
  }

  // ---- behaviour
  const flash = () => { const s = $("#st-saved"); if (s) { s.textContent = "Saved"; clearTimeout(flash.t); flash.t = setTimeout(() => { s.textContent = ""; }, 1200); } };
  // the four token-destination fields commit on blur/Enter rather than per keystroke, so a change of destination can be confirmed before anything is saved
  const URL_PATHS = ["jira.baseUrl", "jira.connectorUrl", "confluence.baseUrl", "confluence.connectorUrl"];
  const saveUrl = (el, p) => {
    const svc = p.split(".")[0], name = svc === "jira" ? "Jira" : "Confluence";
    try { S.set(p, el.value); flash(); }
    catch (e) {
      if (!e.hostChanges || !e.hostChanges.length) { ATS.toast(String(e.message || e), "err"); el.value = S.get(p) || ""; return; }
      const h = e.hostChanges[0];
      if (!window.confirm("You changed where your stored " + name + " token will be sent:\n\n" + (h.from || "(none)") + " → " + h.to + "\n\nContinue? The stored token will be removed and you will need to paste it again.")) { el.value = S.get(p) || ""; ATS.toast(name + " address not changed.", "err"); return; }
      S.set(p, el.value, { allowHostChange: true });
      const sec = rootEl.querySelector(`[data-secret="${svc}"]`);   // update the token box in place; a full render() would steal focus after the blur
      if (sec) sec.placeholder = S.secret(svc) ? "•••••••• saved for this session" : "Paste token here";
      ATS.toast("Address saved. Re-enter your " + name + " token.", "ok");
      flash();
    }
  };
  function wire() {
    const r = rootEl;
    r.querySelectorAll("[data-path]").forEach((el) => {
      const p = el.dataset.path;
      const save = () => { S.set(p, el.type === "checkbox" ? el.checked : el.value); flash(); };
      if (el.tagName === "SELECT") el.onchange = () => { save(); if (p === "tests.feedDashboard") { T.applyFeed(); ATS.emit("data"); } render(); };
      else if (el.type === "checkbox") el.onchange = () => { save(); if (p === "tests.feedKpi") { T.applyFeed(); ATS.emit("data"); } };
      else if (URL_PATHS.includes(p)) el.onchange = () => saveUrl(el, p);
      else el.oninput = save;
    });
    r.querySelectorAll("[data-secret]").forEach((el) => (el.oninput = () => { S.setSecret(el.dataset.secret, el.value.trim()); flash(); }));
    r.querySelectorAll("[data-status]").forEach((el) => (el.onchange = () => { const m = Object.assign({}, S.get("tests.statusMap")); m[el.dataset.status.toLowerCase()] = el.value; S.set("tests.statusMap", m); T.remapStatuses(); flash(); render(); }));
    r.querySelectorAll("[data-jump]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); const t = document.getElementById("st-" + a.dataset.jump); if (t) t.scrollIntoView({ behavior: "smooth", block: "start" }); }));
    const file = $("#st-file");
    if (file) file.onchange = async () => {
      try {
        const parsed = JSON.parse(await file.files[0].text());
        let r;
        try { r = S.importObject(parsed); }
        catch (e) {
          if (!e.hostChanges || !e.hostChanges.length) throw e;
          const names = e.hostChanges.map((h) => (h.svc === "jira" ? "Jira" : "Confluence") + ": " + (h.from || "(none)") + " → " + h.to).join("\n");
          if (!window.confirm("This settings file changes where your stored token will be sent:\n\n" + names + "\n\nContinue? The stored token for the changed service will be removed and you will need to paste it again.")) { ATS.toast("Settings not loaded.", "err"); return; }
          r = S.importObject(parsed, { allowHostChange: true });
        }
        ATS.toast(r && r.droppedSecrets && r.droppedSecrets.length ? "Settings loaded. Re-enter your token for " + r.droppedSecrets.map((s) => (s === "jira" ? "Jira" : "Confluence")).join(" and ") + "." : "Settings loaded.", "ok");
        render();
      } catch (e) { ATS.toast(String(e.message || e), "err"); }
    };
    r.querySelectorAll("[data-act]").forEach((b) => (b.onclick = () => ACT[b.dataset.act] && ACT[b.dataset.act]()));
  }

  const testRun = async (svc, label, fn, fmt) => {
    S.set(svc + ".baseUrl", S.cleanUrl(S.get(svc + ".baseUrl")));
    V.busy[svc] = true; V.res[svc] = null; render();
    try { const r = await fn(); const host = ATS.atl.host(svc); V.res[svc] = { ok: true, title: `Connected to ${label}`, lines: [host ? `Host: ${host}` : ""].concat(fmt(r)).filter(Boolean) }; }
    catch (e) { const d = e instanceof ATS.atl.AtlError ? ATS.atl.diagnose(e) : { title: "Failed", steps: [String(e && e.message || e)] }; V.res[svc] = { ok: false, title: d.title, lines: d.steps }; }
    V.busy[svc] = false; render();
  };
  const ACT = {
    "jira-test": () => testRun("jira", "Jira", ATS.atl.jiraTest, (r) => [`Signed in as ${r.user}${r.email ? " (" + r.email + ")" : ""}`, r.server].filter(Boolean)),
    "jira-fields": async () => {
      V.busy.jirafields = true; render();
      try { V.fields = await ATS.atl.jiraFields(); V.res.jira = { ok: true, title: `Found ${V.fields.length} fields`, lines: ["Type in any field box in Test mapping to pick one by name."] }; }
      catch (e) { const d = e instanceof ATS.atl.AtlError ? ATS.atl.diagnose(e) : { title: "Failed", steps: [String(e && e.message || e)] }; V.res.jira = { ok: false, title: d.title, lines: d.steps }; }
      V.busy.jirafields = false; render();
    },
    "conf-test": () => testRun("confluence", "Confluence", ATS.atl.confluenceTest, (r) => (r.space ? [`Space: ${r.space} (${r.key})`] : [`Reached Confluence. ${r.spaces} space(s) visible.`, "Enter a space key to list its pages."])),
    "conf-pages": () => { ATS.shell.go("tests"); ATS.testsPage.openDocs(true); },
    "sp-open": () => { const u = safeUrl(S.get("sharepoint.folderUrl")); if (u) window.open(u, "_blank", "noopener"); },
    "sp-copy": async () => { try { await navigator.clipboard.writeText(S.get("sharepoint.folderUrl")); ATS.toast("Link copied", "ok"); } catch (e) { ATS.toast("Copy failed. Select the link and copy it.", "err"); } },
    "sp-load": () => ATS.shell.load("folder"),
    exp: () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([JSON.stringify(S.exportObject(), null, 2)], { type: "application/json" })); a.download = "ats_settings.json"; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 2000); },
    imp: () => { const f = $("#st-file"); f.value = ""; f.click(); },
    reset: () => { if (confirm("Clear all settings and tokens saved in this browser?")) { S.reset(); V.res = {}; V.fields = []; render(); ATS.toast("Settings cleared", "ok"); } },
  };
})();
