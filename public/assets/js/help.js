/* ============================================================
   In-app setup help. A small "?" button (ATS.help.btn("topic")) sits next to each configurable item on the
   Settings and Test Management pages; clicking it opens one modal (a mini help centre) scrolled to that topic:
   what the field is, where to find it (e.g. the Jira token), how to fill it here, and how to write the JQL that
   fetches your test cases. Content is static and authored here; it mirrors docs/JIRA_SETUP.md.
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const esc = (ATS.dom && ATS.dom.esc) || ((s) => String(s == null ? "" : s));
  const H = (ATS.help = {});

  // ---- topics, in the order they appear in the modal. html is trusted, authored text (never user data). ----
  const TOPICS = [
    { id: "overview", title: "How setup works", html: `
      <p>Test Management reads your <b>test cases from Jira</b> and shows them as charts, with an optional feed into the Weekly Report. Everything runs <b>in your browser</b>: the page calls Jira with <b>your own token</b>, and nothing is uploaded to the website or shared with other people.</p>
      <p>The one-time setup, all on the <b>Settings</b> page:</p>
      <ol>
        <li><b>Jira</b> — base URL + a token, then the <b>JQL</b> that says which issues are your test cases.</li>
        <li><b>Test mapping</b> — how each issue becomes a portfolio, a topic, a status and automated / manual.</li>
        <li>(Optional) <b>Confluence</b> for linked docs, and <b>SharePoint</b> so viewers without Jira still see the numbers.</li>
      </ol>
      <p>Then on <b>Test Management</b> press <b>Pull from Jira</b>. The full step-by-step is in <code>docs/JIRA_SETUP.md</code>; this panel is the quick reference.</p>
      <p class="help-note">It only ever <b>reads</b> (GET). It never changes anything in Jira or Confluence.</p>` },

    { id: "jira-url", title: "Jira base URL", html: `
      <p>The address you type in the browser to reach Jira, <b>without</b> the part after the site name.</p>
      <table class="help-table"><thead><tr><th>You see in the browser</th><th>Enter as base URL</th></tr></thead><tbody>
        <tr><td><code>https://jira.yourorg.com/browse/ABC-12</code></td><td><code>https://jira.yourorg.com</code></td></tr>
        <tr><td><code>https://yourorg.com/jira/secure/…</code></td><td><code>https://yourorg.com/jira</code> (keep the <code>/jira</code> context path)</td></tr>
      </tbody></table>
      <p><b>Quick check:</b> open <code>&lt;base URL&gt;/rest/api/2/serverInfo</code> in a new tab. You should see a short block of text containing <code>"version"</code>. If you get a login page or "404", the base URL (or its context path) is wrong.</p>
      <p class="help-note">An <code>https://</code> published page cannot call an <code>http://</code> Jira — browsers block that. Use the <code>https</code> address, or the connector (see "If the browser is blocked").</p>` },

    { id: "jira-token", title: "Where to find your Jira token", html: `
      <p>Use a <b>Personal Access Token (PAT)</b> — safer than your password. Jira Data Center / Server 8.14+ has them.</p>
      <ol>
        <li>In Jira, click your <b>profile picture</b> (top right) → <b>Profile</b>.</li>
        <li>In the left menu choose <b>Personal Access Tokens</b> → <b>Create token</b>.</li>
        <li>Name it (e.g. <code>ATS dashboard</code>), set an <b>expiry</b> (30–90 days), press <b>Create</b>.</li>
        <li><b>Copy it now</b> — Jira shows it only once.</li>
      </ol>
      <p><b>Put it in the app:</b> Settings → Jira → paste into <b>Personal Access Token</b>, then press <b>Test connection</b> (you want "Signed in as …").</p>
      <ul>
        <li>Leave <b>Remember the token</b> <b>off</b> on a shared computer — then it is forgotten when you close the tab. On = kept in this browser only.</li>
        <li>The token is <b>never</b> written to the settings file, a snapshot, or anything you commit. It is only ever sent to the Jira/Confluence server you configured, to sign in.</li>
        <li>When it expires, create a new one and paste it again. Revoke it in Jira (same screen) if a computer is lost.</li>
        <li>Older Jira without PATs: choose <b>Username + password or token</b> under "Sign in with".</li>
      </ul>` },

    { id: "jira-auth", title: "Sign in with (token vs username)", html: `
      <p><b>Personal Access Token (recommended):</b> paste the PAT; the app sends it as a Bearer token. Best for Jira 8.14+.</p>
      <p><b>Username + password or token:</b> for older Jira. Enter your username and your password (or token) — the app sends them as Basic auth. Prefer a token over your real password where your Jira allows it.</p>` },

    { id: "jira-jql", title: "JQL — which issues are your test cases", html: `
      <p>JQL answers one question: <i>which Jira issues are my test cases?</i> This is the <b>default</b> query; each dashboard can also have its own (see "Dashboards").</p>
      <p>The app uses each matching issue's <b>status</b> (Passed / Failed / …), <b>project</b>, <b>components</b>, <b>labels</b>, priority and assignee — you decide how in <b>Test mapping</b>.</p>
      <p><b>Write and check it in Jira first:</b> Jira → <b>Issues → Search for issues → Advanced</b> (the JQL box). The result count there is exactly what the dashboard will pull.</p>
      <p>Simplest form:</p>
      <pre class="help-code">project = ABC AND issuetype = Test</pre>
      <p>Several projects:</p>
      <pre class="help-code">project in (ABC, DEF, GHI) AND issuetype = Test</pre>
      <p>Paste the working query into Settings → Jira → <b>JQL</b> (replace the <code>project = KEY …</code> placeholder). A pull stops at <b>10,000</b> issues — narrow the query if you have more. The full pattern list is in "Query cookbook" below.</p>` },

    { id: "queries", title: "Query cookbook (JQL examples)", html: `
      <p>JQL is "field <b>operator</b> value", clauses joined by <b>AND</b> / <b>OR</b>. Wrap any value with a space in <b>double quotes</b> (<code>fixVersion = "Release 3"</code>). End with <code>ORDER BY</code> if you like.</p>
      <p><b>Fields you'll use most:</b></p>
      <table class="help-table"><thead><tr><th>Field</th><th>Example</th></tr></thead><tbody>
        <tr><td>project</td><td><code>project = ABC</code> · <code>project in (ABC, DEF)</code></td></tr>
        <tr><td>issuetype</td><td><code>issuetype = Test</code> · <code>issuetype in (Test, "Test Case")</code></td></tr>
        <tr><td>labels</td><td><code>labels = regression</code> · <code>labels in (smoke, uat)</code></td></tr>
        <tr><td>component</td><td><code>component = Payments</code></td></tr>
        <tr><td>fixVersion</td><td><code>fixVersion = "Release 3"</code></td></tr>
        <tr><td>status</td><td><code>status in (Passed, Failed)</code> · <code>status != Draft</code></td></tr>
        <tr><td>priority</td><td><code>priority in (High, Highest)</code></td></tr>
        <tr><td>text search</td><td><code>summary ~ "login"</code></td></tr>
      </tbody></table>
      <p><b>Ready-to-use examples:</b></p>
      <pre class="help-code">project = ABC AND issuetype = Test
project in (ABC, DEF) AND issuetype = Test
project = ABC AND issuetype = Test AND labels = regression
project = ABC AND issuetype = Test AND fixVersion = "Release 3"
project = ABC AND issuetype = Test AND component = Payments
project = ABC AND issuetype = Test AND status not in (Obsolete, Retired)
project = ABC AND issuetype = Test ORDER BY component, priority DESC</pre>
      <p><b>Tips</b></p>
      <ul>
        <li>Build it in Jira's <b>Advanced</b> search until the count looks right, then paste it here — identical results.</li>
        <li>Names with spaces or punctuation need <b>double quotes</b>; keys (like <code>ABC</code>) do not.</li>
        <li>Case does not matter for keywords (<code>AND</code>, <code>in</code>), but value names must match Jira.</li>
        <li>Not plain issues (Xray / Zephyr test executions)? Use <b>Import file</b> on Test Management instead (see "If the browser is blocked").</li>
      </ul>` },

    { id: "jira-cors", title: "If the browser is blocked (CORS) / Connector / Import", html: `
      <p>If <b>Test connection</b> or a pull says <b>"Could not reach the server"</b>, the browser is blocking the call. A published page may call Jira directly only if Jira allows the page's address (<b>CORS</b>). Three ways forward:</p>
      <p><b>A — Ask your Jira admin (best, one-off).</b> Send them:</p>
      <blockquote class="help-quote">Please allow cross-origin <b>read</b> access from the origin <code>https://&lt;dashboard address&gt;</code> to Jira's REST API (<code>/rest/api/2/*</code>, methods GET and OPTIONS), allowing the <code>Authorization</code> and <code>Accept</code> headers. It is a read-only reporting page using each person's own Personal Access Token.</blockquote>
      <p><b>B — Run the small connector</b> on your computer (needs Node). It reads Jira for the page:</p>
      <pre class="help-code">JIRA_BASE="https://jira.yourorg.com" JIRA_TOKEN="&lt;token&gt;" node tools/atlassian_connector.js</pre>
      <p>then in Settings set <b>Connector URL</b> to <code>http://localhost:8787/jira</code> (it must end in <code>/jira</code>) and leave the token box empty. Confluence is the same with <code>/confluence</code>.</p>
      <p><b>C — Import a file (always works).</b> In Jira run your search → <b>Export → CSV (all fields)</b> (or save the <code>/rest/api/2/search</code> JSON), then on Test Management press <b>Import file…</b>.</p>` },

    { id: "confluence", title: "Confluence (optional)", html: `
      <p>Lists your test strategy / plan pages on <b>Test Management → Documentation</b>. Entirely optional.</p>
      <ol>
        <li><b>Base URL</b> — like the Jira one (<code>https://confluence.yourorg.com</code>, with a context path if any).</li>
        <li><b>Token</b> — create a Personal Access Token in Confluence the same way as Jira (Profile → Personal Access Tokens).</li>
        <li><b>Space key</b> — the short key of the space, e.g. <code>ATS</code> (in the space URL: <code>/display/<b>ATS</b>/…</code>).</li>
        <li><b>Only pages whose title contains</b> — e.g. <code>Test Strategy, Test Plan</code> (comma separated; empty = every page).</li>
      </ol>
      <p>Press <b>Test connection</b>, then <b>Fetch pages now</b>. The same CORS rules apply — use a Connector URL ending in <code>/confluence</code> if the browser is blocked.</p>` },

    { id: "mapping", title: "Test mapping (portfolio / topic / status / automation)", html: `
      <p>How each Jira issue becomes a row in the dashboard. Changes apply on the <b>next pull</b>; the status mapping applies at once.</p>
      <ul>
        <li><b>Portfolio</b> — which portfolio a test belongs to. Default = the Jira <b>project key</b>. Add lines like <code>ABC = Child Benefit</code> so the names match your Excel portfolios (needed for the Weekly Report feed).</li>
        <li><b>Topic</b> — default = first <b>component</b>; or a label, fix version, or a custom field.</li>
        <li><b>Status</b> — after your first pull, every Jira workflow status is listed; set each to <b>Passed / Failed / Blocked / Not run / Draft / Skipped</b>. Statuses the app can't guess are flagged <b>not mapped</b> and counted as Not run until you choose.</li>
        <li><b>Automation</b> — a test is <i>automated</i> when its label (or component / issue type / custom field) is in your list (default <code>automated, automation</code>), a <i>candidate</i> when it matches the candidate list.</li>
      </ul>
      <p><b>Custom fields:</b> press <b>Discover fields</b> in the Jira card, then pick a field by name in any "custom field" box.</p>` },

    { id: "dashboards", title: "Dashboards (several views of your tests)", html: `
      <p>Test cases carry many labels, so Test Management has <b>dashboards</b> — named views, each with its own way of finding tests, its own topic grouping and its own targets.</p>
      <ol>
        <li>On Test Management press <b>+ New dashboard</b>.</li>
        <li>Name it, then either <b>Build from labels, projects and components</b> (tick <i>any</i> or <i>all</i> labels) or <b>Write my own JQL</b>. The exact JQL is shown before you save (see "Query cookbook").</li>
        <li>Not sure of the labels? Type a few letters in <b>Find labels in Jira</b> → <b>Search Jira</b>, or click a label chip from tests you already pulled.</li>
        <li>Set the <b>targets</b> (executed % and pass rate %). The Overview verdict compares each dashboard with its own targets.</li>
        <li><b>Save and pull.</b> Use <b>Pull all</b> to refresh every dashboard at once.</li>
      </ol>
      <p><b>Sharing dashboards</b> (a published page can't save files): press <b>Export dashboards</b> and commit the file as <code>dashboards.json</code> next to <code>index.html</code>, or use <b>Export snapshot</b> (the workbook carries the dashboards and their data).</p>` },

    { id: "sharepoint", title: "Share data with viewers (SharePoint)", html: `
      <p>The dashboard never signs in to SharePoint. Instead the shared folder is <b>synced</b> to each person's computer and the dashboard reads that folder.</p>
      <ol>
        <li>Keep the usual layout in the SharePoint folder: one sub-folder per portfolio with <code>ATS_Weekly_Data.xlsx</code> (and the POAP / RAID files).</li>
        <li>Share it with viewers as <b>View only</b>. They need no Jira access.</li>
        <li>Everyone clicks <b>Sync</b> (or <b>Add shortcut to OneDrive</b>) so it appears on their PC.</li>
        <li>Each person presses <b>Load program folder</b> and picks the synced folder; <b>Refresh data</b> after updates.</li>
      </ol>
      <p><b>Test numbers for viewers without Jira:</b> after a pull press <b>Export snapshot</b> and save <code>ATS_Test_Management.xlsx</code> into that same folder — it loads with everything else.</p>` },
  ];

  const byId = {};
  TOPICS.forEach((t) => (byId[t.id] = t));

  // the "?" button used across the Settings and Test Management pages
  H.btn = function (topic, o) {
    o = o || {};
    const t = byId[topic];
    const label = o.label ? esc(o.label) : '<span aria-hidden="true">?</span>';
    return `<button type="button" class="help-btn${o.label ? " help-btn-text" : ""}" data-help="${esc(topic)}" aria-label="How to set this up: ${esc((t && t.title) || topic)}" title="${esc((t && t.title) || "How to set this up")}">${label}</button>`;
  };

  let modal = null, built = false, lastFocus = null;
  function build() {
    if (built) return;
    built = true;
    modal = document.createElement("div");
    modal.className = "help-modal-back";
    modal.innerHTML = `<div class="help-modal" role="dialog" aria-modal="true" aria-label="Setup help">
      <div class="help-head"><h3>Setup help</h3><button type="button" class="help-close" aria-label="Close help">&times;</button></div>
      <div class="help-body">
        <nav class="help-toc" aria-label="Help topics">${TOPICS.map((t) => `<a href="#help-${t.id}" data-goto="${t.id}">${esc(t.title)}</a>`).join("")}</nav>
        <div class="help-content">${TOPICS.map((t) => `<section id="help-${t.id}" tabindex="-1"><h4>${esc(t.title)}</h4>${t.html}</section>`).join("")}
          <p class="help-foot">Full step-by-step guide: <code>docs/JIRA_SETUP.md</code> · viewers: <code>docs/FOR_VIEWERS.md</code></p></div>
      </div></div>`;
    document.body.appendChild(modal);
    // modal focus trap (#34): keep Tab cycling inside the dialog while it is open (shared helper, as the viewer)
    modal.addEventListener("keydown", (e) => { if (e.key === "Tab" && modal.classList.contains("open") && ATS.ui && ATS.ui.trapTab) ATS.ui.trapTab(e, modal.querySelector(".help-modal")); });
    modal.addEventListener("click", (e) => {
      if (e.target === modal || e.target.closest(".help-close")) return H.close();
      const g = e.target.closest("[data-goto]");
      if (g) { e.preventDefault(); goTo(g.dataset.goto); }
    });
  }
  function goTo(id) {
    const sec = byId[id] && modal.querySelector("#help-" + id.replace(/[^a-z0-9-]/gi, ""));
    if (sec) { sec.scrollIntoView({ behavior: "smooth", block: "start" }); modal.querySelectorAll("[data-goto]").forEach((a) => a.classList.toggle("on", a.dataset.goto === id)); }
  }
  H.open = function (topic) {
    build();
    lastFocus = document.activeElement;
    modal.classList.add("open");
    document.body.classList.add("help-open");
    const close = modal.querySelector(".help-close"); if (close) close.focus();
    if (topic && byId[topic]) setTimeout(() => goTo(topic), 20);
    else modal.querySelector(".help-content").scrollTop = 0;
  };
  H.close = function () {
    if (!modal) return;
    modal.classList.remove("open");
    document.body.classList.remove("help-open");
    if (lastFocus && lastFocus.focus) { try { lastFocus.focus(); } catch (e) {} }
  };

  // one delegated handler for every help button on any page, now or later
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-help]"); if (b) { e.preventDefault(); H.open(b.dataset.help); } });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && modal && modal.classList.contains("open")) H.close(); });
})();
