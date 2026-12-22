/* ============================================================
   Jira Data Center / Server and Confluence connectors (REST API v2 / Confluence REST).
   The browser calls the server directly (so it works from the published page) with the user's token.
   Browsers only allow that when the server permits the page's origin (CORS); when it does not, errors explain exactly what to ask for,
   and an optional "connector URL" (see tools/atlassian_connector.js) or a file import can be used instead.
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const S = ATS.settings;
  const A = (ATS.atl = {});

  class AtlError extends Error {
    constructor(kind, message, extra) { super(message); this.name = "AtlError"; this.kind = kind; Object.assign(this, extra || {}); }
  }
  A.AtlError = AtlError;

  const root = (svc) => S.cleanUrl(S.get(svc + ".connectorUrl") || S.get(svc + ".baseUrl"));
  const parseBase = (base) => { try { return new URL(base); } catch (e) { return null; } };
  const isLoopback = (hostname) => { const h = String(hostname || "").toLowerCase(); return h === "localhost" || h.endsWith(".localhost") || h === "127.0.0.1" || h === "::1"; };
  A.host = (svc) => { const u = parseBase(root(svc)); return u ? u.host : ""; };
  const b64 = (s) => btoa(unescape(encodeURIComponent(s)));
  A.headers = (svc) => {
    const c = S.get(svc), tok = S.secret(svc), h = { Accept: "application/json" };
    if (tok) h.Authorization = c.authType === "basic" ? "Basic " + b64((c.username || "") + ":" + tok) : "Bearer " + tok;
    return h;
  };

  // one GET. path starts with "/". Returns parsed JSON.
  A.get = async function (svc, path, params, opts) {
    opts = opts || {};
    const base = root(svc);
    if (!base) throw new AtlError("config", `${svc === "jira" ? "Jira" : "Confluence"} URL is not set. Open Settings and enter it.`);
    const u = parseBase(base);
    if (!u || (u.protocol !== "https:" && u.protocol !== "http:")) throw new AtlError("config", "The URL must start with https://.");
    if (u.protocol === "http:" && !isLoopback(u.hostname)) throw new AtlError("config", "Refusing to send your token over plain http:// to " + u.host + ". Use the https:// address, or run the local connector and put its http://localhost address in Connector URL.");
    if (!S.secret(svc) && !S.get(svc + ".connectorUrl")) throw new AtlError("config", `No token for ${svc === "jira" ? "Jira" : "Confluence"}. Paste a Personal Access Token in Settings.`);
    const q = params ? "?" + Object.keys(params).filter((k) => params[k] != null && params[k] !== "").map((k) => encodeURIComponent(k) + "=" + encodeURIComponent(params[k])).join("&") : "";
    const url = base + path + q;
    const ctl = typeof AbortController !== "undefined" ? new AbortController() : null;
    const timer = ctl ? setTimeout(() => ctl.abort(), (opts.timeoutMs || 30000)) : null;
    let res;
    try {
      res = await fetch(url, { method: "GET", headers: A.headers(svc), credentials: "omit", signal: ctl && ctl.signal });
    } catch (e) {
      throw new AtlError(e && e.name === "AbortError" ? "timeout" : "network", "The request did not reach the server.", { url, svc, mixed: typeof location !== "undefined" && location.protocol === "https:" && /^http:\/\//i.test(base) });
    } finally { if (timer) clearTimeout(timer); }
    if (res.status === 401) throw new AtlError("auth", "The server rejected the token (401).", { url, svc });
    if (res.status === 403) throw new AtlError("forbidden", "The token is valid but not allowed to read this (403).", { url, svc });
    if (res.status === 404) throw new AtlError("notfound", "Not found (404). Check the URL, project or space key.", { url, svc });
    if (!res.ok) throw new AtlError("http", `The server answered ${res.status}.`, { url, svc, status: res.status });
    const ct = res.headers.get("content-type") || "";
    if (!/json/i.test(ct)) throw new AtlError("notjson", "The server did not return JSON. The URL may point at a login page or the wrong context path.", { url, svc });
    // a JSON content-type with an unparseable body must not surface the raw parser error (#38)
    try { return await res.json(); }
    catch (e) { throw new AtlError("badjson", "The server answered, but its reply was not readable JSON.", { url, svc }); }
  };

  // human help for a failed call: what happened and what to do
  A.diagnose = function (err) {
    const svc = err.svc === "confluence" ? "Confluence" : "Jira";
    const here = typeof location !== "undefined" && location.origin && location.origin !== "null" ? location.origin : "this page";
    switch (err.kind) {
      case "config": return { title: "Not set up yet", steps: [err.message] };
      case "auth": return { title: "Token rejected", steps: [`Create a new Personal Access Token in ${svc} (Profile → Personal Access Tokens) and paste it again.`, "Check the token has not expired and that the auth type matches (Bearer for a Personal Access Token, Basic for username + password/token)."] };
      case "forbidden": return { title: "Not allowed", steps: [`Your ${svc} account does not have permission for this project or space. Ask the project admin to add you.`] };
      case "notfound": return { title: "Not found", steps: ["Check the base URL: it must be the address you use in the browser, without /browse or /projects, and include the context path if there is one (for example https://host/jira).", "Check the project key or space key."] };
      case "notjson": return { title: "Unexpected answer", steps: [err.message, "Open the base URL in a new tab and make sure you reach " + svc + ", not a sign-in or proxy page."] };
      case "badjson": return { title: "Unreadable reply", steps: ["The server answered, but its reply was not readable JSON — something may have replaced the API's reply on the way.", "Check the base URL and context path (for example https://host/jira).", "Check whether a proxy or single sign-on page is intercepting the API calls: open the base URL in a new tab and make sure you reach " + svc + " itself.", "Or run the local connector (tools/atlassian_connector.js) and put its address in Connector URL."] };
      case "timeout": return { title: "Timed out", steps: [`${svc} did not answer in time. Check you are on the network that can reach it (VPN?), then try again.`] };
      case "network": {
        const steps = [];
        if (err.mixed) steps.push("This page is secure (https) but the server address starts with http://. Browsers block that. Use the https:// address.");
        steps.push(`Most likely the server is not allowing ${here} to call it (CORS). Ask the ${svc} administrator to allow the origin ${here} for the REST API (for Jira Data Center: a CORS allow-list for this origin on /rest/*, with the Authorization header allowed).`);
        steps.push("Also check you are connected to the network or VPN that reaches the server, and that the address is right.");
        steps.push("If CORS cannot be enabled: run the small connector on your computer (tools/atlassian_connector.js) and put its address in Connector URL, or export the tests from Jira and use Import file on the Test Management page.");
        return { title: "Could not reach the server", steps };
      }
      default: return { title: "Request failed", steps: [err.message] };
    }
  };

  // ------------------------------------------------------------ Jira
  A.jiraTest = async function () {
    const me = await A.get("jira", "/rest/api/2/myself");
    let server = null;
    try { server = await A.get("jira", "/rest/api/2/serverInfo"); } catch (e) { /* serverInfo is optional */ }
    return { user: me.displayName || me.name, email: me.emailAddress || "", server: server ? `${server.serverTitle || "Jira"} ${server.version || ""}`.trim() + (server.deploymentType ? ` (${server.deploymentType})` : "") : "" };
  };
  A.jiraFields = async () => (await A.get("jira", "/rest/api/2/field")).map((f) => ({ id: f.id, name: f.name, custom: !!f.custom })).sort((a, b) => a.name.localeCompare(b.name));
  A.jiraProjects = async () => (await A.get("jira", "/rest/api/2/project")).map((p) => ({ key: p.key, name: p.name }));

  // label names starting with (or containing) the typed text, for the dashboard editor. Jira DC: the JQL autocomplete endpoint.
  A.jiraLabels = async function (text) {
    const r = await A.get("jira", "/rest/api/2/jql/autocompletedata/suggestions", { fieldName: "labels", fieldValue: text || "" });
    return (r.results || []).map((x) => String(x.value || x.displayName || "").replace(/<\/?b>/g, "")).filter(Boolean);
  };

  // all issues for a JQL, 100 at a time. onProgress(done, total)
  A.jiraSearch = async function (jql, fields, onProgress) {
    const out = []; let start = 0, total = null; const LIMIT = 10000;
    for (;;) {
      const r = await A.get("jira", "/rest/api/2/search", { jql, fields: fields.join(","), startAt: start, maxResults: 100 }, { timeoutMs: 60000 });
      const got = r.issues || [];
      out.push.apply(out, got);
      total = r.total != null ? r.total : out.length;
      if (onProgress) onProgress(out.length, total);
      start += got.length;
      if (!got.length || start >= total || out.length >= LIMIT) break;
    }
    return { issues: out, total, truncated: out.length < total };
  };

  // ------------------------------------------------------------ Confluence
  A.confluenceTest = async function () {
    const key = S.get("confluence.spaceKey");
    if (key) { const sp = await A.get("confluence", "/rest/api/space/" + encodeURIComponent(key)); return { space: sp.name, key: sp.key }; }
    const r = await A.get("confluence", "/rest/api/space", { limit: 1 });
    return { space: null, spaces: r.size != null ? r.size : (r.results || []).length };
  };
  // pages in the configured space whose title contains one of the filter words (all when the filter is empty)
  A.confluencePages = async function (onProgress) {
    const key = S.get("confluence.spaceKey");
    if (!key) throw new AtlError("config", "Enter a Confluence space key in Settings first.", { svc: "confluence" });
    const words = S.list(S.get("confluence.pageFilter")).map((w) => w.toLowerCase());
    const pages = []; let start = 0;
    for (;;) {
      const r = await A.get("confluence", "/rest/api/content", { spaceKey: key, type: "page", limit: 100, start, expand: "version" }, { timeoutMs: 60000 });
      const res = r.results || [];
      pages.push.apply(pages, res);
      if (onProgress) onProgress(pages.length);
      start += res.length;
      if (!res.length || res.length < 100 || pages.length >= 2000) break;
    }
    const base = S.cleanUrl(S.get("confluence.baseUrl"));
    return pages
      .filter((p) => !words.length || words.some((w) => String(p.title || "").toLowerCase().includes(w)))
      .map((p) => ({ id: p.id, title: p.title, url: base + ((p._links && p._links.webui) || "/pages/viewpage.action?pageId=" + p.id), updated: p.version && p.version.when || "", by: p.version && p.version.by && (p.version.by.displayName || p.version.by.username) || "", version: p.version && p.version.number || null }))
      .sort((a, b) => (a.updated < b.updated ? 1 : -1));
  };
})();
