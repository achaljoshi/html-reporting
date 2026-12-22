/* ============================================================
   Settings: SharePoint folder, Jira and Confluence connections, and how Jira test cases map onto the dashboard.
   Non-secret settings live in localStorage (this browser only). Tokens are held in memory and, only if the user ticks
   "Remember on this device", in localStorage. Nothing is ever written to the repository or uploaded anywhere.
   ATS.settings.get("jira.baseUrl")  ATS.settings.set("jira.baseUrl", v)  ATS.settings.secret("jira") / setSecret("jira", v)
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const KEY = "ats_settings_v1", SKEY = "ats_secrets_v1";

  const DEFAULTS = {
    sharepoint: { siteUrl: "", folderUrl: "", libraryName: "", folderLabel: "", notes: "" },
    jira: { baseUrl: "", authType: "bearer", username: "", connectorUrl: "", jql: "project = KEY AND issuetype = Test", remember: false },
    confluence: { baseUrl: "", authType: "bearer", username: "", connectorUrl: "", spaceKey: "", pageFilter: "Test Strategy, Test Plan", remember: false },
    tests: {
      statusBy: "status", statusField: "", statusMap: {},
      portfolioBy: "project", portfolioField: "", portfolioMap: "",
      topicBy: "component", topicField: "",
      autoBy: "label", autoField: "", autoValues: "automated, automation", candidateValues: "automation-candidate, candidate",
      feedKpi: false, feedDashboard: "",
    },
  };
  const clone = (o) => JSON.parse(JSON.stringify(o));
  const cleanUrl = (u) => String(u || "").trim().replace(/\/+$/, "");
  const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n || 400) : "");
  const bool = (v, d) => (typeof v === "boolean" ? v : d);
  const oneOf = (v, allowed, d) => (allowed.includes(v) ? v : d);
  const sec = (v) => (v && typeof v === "object" && !Array.isArray(v) ? v : {});
  const cleanMap = (v) => {
    const out = {};
    if (v && typeof v === "object" && !Array.isArray(v)) Object.keys(v).slice(0, 200).forEach((k) => {
      const key = k.trim().toLowerCase().slice(0, 120);
      if (!key || key === "__proto__" || key === "constructor" || key === "prototype") return;
      if (typeof v[k] === "string") out[key] = v[k].trim().slice(0, 40);
    });
    return out;
  };
  // settings from a file (or storage) are untrusted: rebuild them field by field, like ATS.dash.clean does for dashboards
  const cleanSettings = (input) => {
    const o = sec(input), sp = sec(o.sharepoint), j = sec(o.jira), c = sec(o.confluence), t = sec(o.tests);
    return {
      sharepoint: { siteUrl: cleanUrl(str(sp.siteUrl, 500)), folderUrl: cleanUrl(str(sp.folderUrl, 500)), libraryName: str(sp.libraryName, 200), folderLabel: str(sp.folderLabel, 200), notes: str(sp.notes, 2000) },
      jira: { baseUrl: cleanUrl(str(j.baseUrl, 500)), authType: oneOf(j.authType, ["bearer", "basic"], "bearer"), username: str(j.username, 200), connectorUrl: cleanUrl(str(j.connectorUrl, 500)), jql: typeof j.jql === "string" ? str(j.jql, 4000) : DEFAULTS.jira.jql, remember: bool(j.remember, false) },
      confluence: { baseUrl: cleanUrl(str(c.baseUrl, 500)), authType: oneOf(c.authType, ["bearer", "basic"], "bearer"), username: str(c.username, 200), connectorUrl: cleanUrl(str(c.connectorUrl, 500)), spaceKey: str(c.spaceKey, 200), pageFilter: typeof c.pageFilter === "string" ? str(c.pageFilter, 500) : DEFAULTS.confluence.pageFilter, remember: bool(c.remember, false) },
      tests: {
        statusBy: oneOf(t.statusBy, ["status", "field"], "status"), statusField: str(t.statusField, 200), statusMap: cleanMap(t.statusMap),
        portfolioBy: oneOf(t.portfolioBy, ["project", "component", "label", "field", "none"], "project"), portfolioField: str(t.portfolioField, 200), portfolioMap: str(t.portfolioMap, 4000),
        topicBy: oneOf(t.topicBy, ["component", "label", "fixVersion", "field", "none"], "component"), topicField: str(t.topicField, 200),
        autoBy: oneOf(t.autoBy, ["label", "component", "issuetype", "field", "none"], "label"), autoField: str(t.autoField, 200),
        autoValues: typeof t.autoValues === "string" ? str(t.autoValues, 500) : DEFAULTS.tests.autoValues, candidateValues: typeof t.candidateValues === "string" ? str(t.candidateValues, 500) : DEFAULTS.tests.candidateValues,
        feedKpi: bool(t.feedKpi, false), feedDashboard: str(t.feedDashboard, 80),
      },
    };
  };
  // the destination a token would be sent to: scheme + host + port + path of the effective URL (the connector URL when one is set, else the base URL).
  // The URL parser normalises scheme/host case and drops default ports; trailing slashes are stripped and the path stays case-sensitive.
  const destOf = (u) => { const s = cleanUrl(u); if (!s) return ""; try { const p = new URL(s); return p.protocol + "//" + p.host + p.pathname.replace(/\/+$/, ""); } catch (e) { return s.toLowerCase(); } };
  const svcDest = (c, svc) => destOf((c[svc] && (c[svc].connectorUrl || c[svc].baseUrl)) || "");
  // a stored token must never be silently redirected: one shared check, used by the settings-file import and by typed edits alike,
  // so the two paths can never drift. A change counts when a token exists and the destination it would be sent to actually differs.
  const destChanges = (from, to) => ["jira", "confluence"].map((svc) => ({ svc, from: svcDest(from, svc), to: svcDest(to, svc) })).filter((h) => secrets[h.svc] && h.to && h.to !== h.from);
  const destChangeError = (changes, what) => { const err = new Error(what + changes.map((h) => (h.svc === "jira" ? "Jira" : "Confluence") + " " + (h.from || "(none)") + " → " + h.to).join("; ") + ". Confirm to continue; the stored token for that service will be removed."); err.hostChanges = changes; return err; };
  const URL_FIELD_SVC = { "jira.baseUrl": "jira", "jira.connectorUrl": "jira", "confluence.baseUrl": "confluence", "confluence.connectorUrl": "confluence" };

  let cfg = clone(DEFAULTS), secrets = {};
  // storage can be missing (Node tests) or blocked (private mode): then settings simply last for this page view
  const area = (n) => { try { return window[n] || null; } catch (e) { return null; } };
  const LS = { getItem: (k) => (area("localStorage") ? area("localStorage").getItem(k) : null), setItem: (k, v) => area("localStorage") && area("localStorage").setItem(k, v), removeItem: (k) => area("localStorage") && area("localStorage").removeItem(k) };
  const SS = { getItem: (k) => (area("sessionStorage") ? area("sessionStorage").getItem(k) : null), setItem: (k, v) => area("sessionStorage") && area("sessionStorage").setItem(k, v), removeItem: (k) => area("sessionStorage") && area("sessionStorage").removeItem(k) };
  const read = (store, key) => { try { return JSON.parse(store.getItem(key) || "null"); } catch (e) { return null; } };
  const write = (store, key, val) => { try { if (val == null) store.removeItem(key); else store.setItem(key, JSON.stringify(val)); } catch (e) { /* storage blocked */ } };
  const load = () => {
    cfg = cleanSettings(read(LS, KEY));
    secrets = Object.assign({}, read(SS, SKEY) || {}, read(LS, SKEY) || {});
  };
  const persistSecrets = () => {
    // a secret is kept across visits only for a service whose "Remember on this device" box is ticked
    const keep = {}, session = {};
    Object.keys(secrets).forEach((k) => { (cfg[k] && cfg[k].remember ? keep : session)[k] = secrets[k]; });
    write(LS, SKEY, Object.keys(keep).length ? keep : null);
    write(SS, SKEY, Object.keys(session).length ? session : null);
  };

  const S = (ATS.settings = {});
  S.DEFAULTS = clone(DEFAULTS);
  S.all = () => cfg;
  S.get = (path) => path.split(".").reduce((o, k) => (o == null ? o : o[k]), cfg);
  S.set = (path, val, opts) => {
    const svc = URL_FIELD_SVC[path];
    let changes = [];
    if (svc && secrets[svc]) {
      // typed edit: work out the destination with the candidate value applied, before anything is mutated or persisted.
      // A first URL typed under an already-pasted token (from empty) is a legitimate setup order and never prompts.
      const next = clone(cfg), pp = path.split(".");
      next[pp[0]][pp[1]] = val;
      changes = destChanges(cfg, next).filter((h) => h.svc === svc && h.from);
      if (changes.length && !(opts && opts.allowHostChange)) throw destChangeError(changes, "This change alters where your stored token will be sent: ");
    }
    const parts = path.split("."), last = parts.pop();
    const obj = parts.reduce((o, k) => o[k], cfg);
    obj[last] = val;
    write(LS, KEY, cfg);
    if (/\.remember$/.test(path)) persistSecrets();
    if (changes.length) { delete secrets[svc]; persistSecrets(); }   // the token was issued for the old destination
    ATS.emit("settings", path);
    if (changes.length) return { droppedSecrets: [svc] };
  };
  S.secret = (svc) => secrets[svc] || "";
  S.setSecret = (svc, v) => { if (v) secrets[svc] = v; else delete secrets[svc]; persistSecrets(); };
  S.reset = () => { cfg = clone(DEFAULTS); secrets = {}; write(LS, KEY, null); write(LS, SKEY, null); write(SS, SKEY, null); ATS.emit("settings", "*"); };

  // settings file (no secrets) so the same configuration can be kept next to the Excel files and loaded on another machine
  S.exportObject = () => ({ app: "ats-dashboard-settings", version: 1, exportedAt: new Date().toISOString(), settings: clone(cfg) });
  S.importObject = (o, opts) => {
    if (!o || o.app !== "ats-dashboard-settings" || !o.settings) throw new Error("This is not an ATS settings file.");
    const next = cleanSettings(o.settings);
    // a stored token must never be silently redirected: if the file changes the destination a token would be sent to, the user confirms first
    const hostChanges = destChanges(cfg, next);
    if (hostChanges.length && !(opts && opts.allowHostChange)) throw destChangeError(hostChanges, "This settings file changes where your stored token will be sent: ");
    const droppedSecrets = hostChanges.map((h) => h.svc);
    droppedSecrets.forEach((svc) => delete secrets[svc]);   // the token was issued for the old host
    cfg = next;
    write(LS, KEY, cfg);
    persistSecrets();
    ATS.emit("settings", "*");
    return { hostChanges, droppedSecrets };
  };
  S.isConfigured = (svc) => { const c = cfg[svc]; return !!(c && (c.connectorUrl || c.baseUrl) && secrets[svc]); };

  // normalise a user-typed base URL: trim, drop trailing slashes and a trailing /secure/... or /jira? left as typed except the slashes
  S.cleanUrl = cleanUrl;
  S.list = (s) => String(s || "").split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);

  load();
})();
