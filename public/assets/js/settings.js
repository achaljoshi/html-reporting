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
  const merge = (base, over) => { Object.keys(over || {}).forEach((k) => { if (base[k] && typeof base[k] === "object" && !Array.isArray(base[k]) && over[k] && typeof over[k] === "object") merge(base[k], over[k]); else if (k in base || base === DEFAULTS) base[k] = over[k]; }); return base; };

  let cfg = clone(DEFAULTS), secrets = {};
  // storage can be missing (Node tests) or blocked (private mode): then settings simply last for this page view
  const area = (n) => { try { return window[n] || null; } catch (e) { return null; } };
  const LS = { getItem: (k) => (area("localStorage") ? area("localStorage").getItem(k) : null), setItem: (k, v) => area("localStorage") && area("localStorage").setItem(k, v), removeItem: (k) => area("localStorage") && area("localStorage").removeItem(k) };
  const SS = { getItem: (k) => (area("sessionStorage") ? area("sessionStorage").getItem(k) : null), setItem: (k, v) => area("sessionStorage") && area("sessionStorage").setItem(k, v), removeItem: (k) => area("sessionStorage") && area("sessionStorage").removeItem(k) };
  const read = (store, key) => { try { return JSON.parse(store.getItem(key) || "null"); } catch (e) { return null; } };
  const write = (store, key, val) => { try { if (val == null) store.removeItem(key); else store.setItem(key, JSON.stringify(val)); } catch (e) { /* storage blocked */ } };
  const load = () => {
    cfg = merge(clone(DEFAULTS), read(LS, KEY) || {});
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
  S.set = (path, val) => {
    const parts = path.split("."), last = parts.pop();
    const obj = parts.reduce((o, k) => o[k], cfg);
    obj[last] = val;
    write(LS, KEY, cfg);
    if (/\.remember$/.test(path)) persistSecrets();
    ATS.emit("settings", path);
  };
  S.secret = (svc) => secrets[svc] || "";
  S.setSecret = (svc, v) => { if (v) secrets[svc] = v; else delete secrets[svc]; persistSecrets(); };
  S.reset = () => { cfg = clone(DEFAULTS); secrets = {}; write(LS, KEY, null); write(LS, SKEY, null); write(SS, SKEY, null); ATS.emit("settings", "*"); };

  // settings file (no secrets) so the same configuration can be kept next to the Excel files and loaded on another machine
  S.exportObject = () => ({ app: "ats-dashboard-settings", version: 1, exportedAt: new Date().toISOString(), settings: clone(cfg) });
  S.importObject = (o) => {
    if (!o || o.app !== "ats-dashboard-settings" || !o.settings) throw new Error("This is not an ATS settings file.");
    cfg = merge(clone(DEFAULTS), o.settings);
    write(LS, KEY, cfg);
    persistSecrets();
    ATS.emit("settings", "*");
  };
  S.isConfigured = (svc) => { const c = cfg[svc]; return !!(c && (c.connectorUrl || c.baseUrl) && secrets[svc]); };

  // normalise a user-typed base URL: trim, drop trailing slashes and a trailing /secure/... or /jira? left as typed except the slashes
  S.cleanUrl = (u) => String(u || "").trim().replace(/\/+$/, "");
  S.list = (s) => String(s || "").split(/[,;\n]/).map((x) => x.trim()).filter(Boolean);

  load();
})();
