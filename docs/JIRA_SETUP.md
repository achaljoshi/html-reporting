# Jira setup from scratch

This guide takes you from "nothing configured" to test cases from Jira on the **Test Management** page, and (optionally) in the Weekly Report. It is written for **Jira Data Center / Server**. Allow about 30 minutes, plus a wait if your Jira administrator has to allow the dashboard's address (step 7).

Nothing is installed and no server is involved: the dashboard is a web page that reads Jira with **your own token**, in **your own browser**. Test cases read from Jira stay in your browser unless you export them yourself.

> Want to see the whole flow first, with no Jira? Run `node samples/jira-demo/mock_jira.js` and follow the same steps with URL `http://localhost:8790` and token `test-token` (see step 9).

---

## 0. What you need

| You need | Why | If you do not have it |
|---|---|---|
| A Jira Data Center / Server account that can **browse** the projects with your test cases | The dashboard reads as you; it can only see what you can see | Ask the project admin to add you |
| Jira **8.14 or newer** (Personal Access Tokens) | A token is safer than your password | Older Jira: use "Username + password or token" in step 3 |
| The web address of Jira | Step 2 | Copy it from your browser |
| The dashboard open in Chrome or Edge | `index.html`, or the published site | See the main README |
| (Optional) Confluence access | Lists your test strategy and plans (step 8) | Skip step 8 |

The dashboard only ever **reads** (GET requests). It never creates, edits or deletes anything in Jira or Confluence.

---

## 1. Create a Personal Access Token in Jira

1. In Jira click your **profile picture** (top right) → **Profile**.
2. In the left menu choose **Personal Access Tokens** → **Create token**.
3. Name it (for example `ATS dashboard`). Set an **expiry** (30 to 90 days is sensible).
4. Press **Create** and **copy the token now**. Jira shows it only once. Keep it out of emails, chat and the repository.

When it expires, create a new one and paste it again in Settings.

---

## 2. Find the Jira base URL

Use the address you type in the browser **without** the part after the site name.

| You see in the browser | Base URL to enter |
|---|---|
| `https://jira.yourorg.com/browse/ABC-12` | `https://jira.yourorg.com` |
| `https://yourorg.com/jira/secure/Dashboard.jspa` | `https://yourorg.com/jira` (keep the context path `/jira`) |

Quick check: open `<base URL>/rest/api/2/serverInfo` in a new tab. You should see a small block of text with `"version"` and `"serverTitle"`. If you see a login page or "404", the base URL (or its context path) is wrong.

---

## 3. Enter it in Settings

Open the dashboard → **Settings** (Setup) → **Jira** card.

| Field | What to enter |
|---|---|
| **Jira base URL** | From step 2 |
| **Sign in with** | *Personal Access Token (recommended)*. Choose *Username + password or token* only for old Jira versions |
| **Personal Access Token** | The token from step 1 |
| **Remember the token on this device** | Leave **off** on a shared computer. Off = forgotten when you close the tab. On = kept in this browser only |
| **JQL** | Which issues are your test cases (step 5) |
| **Connector URL** | Leave empty (only used in step 7, option B) |

Press **Test connection**. You want a green box: **Signed in as <your name>** with the Jira version.

| Message | Meaning and fix |
|---|---|
| **Token rejected** | Token wrong, expired, or the type does not match. Create a new token (step 1) and paste it again |
| **Not allowed** | The token works but your account cannot read that. Ask for project access |
| **Not found** | Wrong base URL or context path. Redo step 2 |
| **Unexpected answer** | The address returned a sign-in or proxy page instead of Jira. Open it in a tab and check |
| **Timed out** | Not on the network or VPN that reaches Jira |
| **Could not reach the server** | Almost always the browser blocking the call (CORS). Go to step 7 |

Settings are saved in your browser as you type. The token is **never** written to the settings file, the repository or an export.

---

## 4. Know what a "test case" looks like in your Jira

The dashboard works with plain Jira issues. For each issue it uses:

| Jira field | Used for |
|---|---|
| **Status** | Passed / Failed / Blocked / Not run / Draft / Skipped (you map your statuses in step 6) |
| **Project** | Which portfolio the test belongs to (default) |
| **Component** (first one) | The topic (default) |
| **Labels** | Dashboards (step 5) and "automated" / "automation candidate" |
| Priority, Assignee, Summary | Shown in lists |

If your tests are not plain issues (for example Xray or Zephyr test executions stored outside normal issues), use **Export → CSV (all fields)** from a Jira filter and the **Import file** button instead (step 7, option C).

Useful before you start: pick **one project** and open a handful of its test issues. Note their **issue type**, their **statuses**, and which **labels** or **components** they carry.

---

## 5. Write the JQL

The JQL is the question "which issues are my test cases?". Put the default one in Settings (**JQL** box). Each dashboard can have its own (step 9).

Examples:

```
project = ABC AND issuetype = Test
project in (ABC, DEF, GHI) AND issuetype = Test
project = ABC AND issuetype = Test AND labels = regression
project = ABC AND issuetype = Test AND fixVersion = "R3"
```

Check it first in Jira's own **Issues → Search for issues → Advanced** box. The number of results there is the number the dashboard should show. A pull stops at **10,000** test cases; narrow the JQL if you have more.

---

## 6. Tell the dashboard how to read the issues (Settings → Test mapping)

Open the **Test mapping** card.

1. **Portfolio**: how a test belongs to a portfolio. Default is the Jira **project key**. Add lines such as `ABC = Child Benefit` so the names match the portfolios in your Excel workbooks (this matters for the Weekly Report feed, step 10).
2. **Topic**: default is the first **component**. Alternatives: first label, fix version, or a custom field.
3. **Automation**: a test counts as *automated* when its label (or component, issue type or a custom field) is in your list (default `automated, automation`), and as an *automation candidate* when it is in the candidate list (default `automation-candidate, candidate`).
4. **Custom fields**: press **Discover fields** in the Jira card. Then pick a field by name in any "custom field" box.
5. **Status mapping**: this appears **after your first pull** (step 7). Each Jira status gets a drop-down: *Passed, Failed, Blocked, Not run, Draft, Skipped / retired*. Statuses the dashboard cannot guess are marked **not mapped** and counted as *Not run* until you choose. Changes apply immediately.

---

## 7. Pull your first test cases

Open **Test Management** (Quality) and press **Pull from Jira**. You should see "Pulled N test cases" and the Overview fills in.

If the pull fails with **Could not reach the server**, the browser is blocking the call. There are three ways forward:

### Option A: ask your Jira administrator (best, one-off)

The published page calls Jira directly. Browsers allow that only if Jira allows the page's address (**CORS**). Send your administrator this:

> Please allow cross-origin **read** access from the origin `https://<your dashboard address>` to Jira's REST API (`/rest/api/2/*`, methods GET and OPTIONS), allowing the `Authorization` and `Accept` headers. It is a read-only reporting page that uses each person's own Personal Access Token. No cookies are sent.

(If you open `index.html` straight from a folder, the browser sends no usable address, so ask for the published site's address instead.) After the change, press **Test connection** again.

### Option B: run the small connector on your computer (no admin needed)

`tools/atlassian_connector.js` is a read-only helper that runs on **your** computer and talks to Jira for the page. It needs Node 18 or newer.

macOS / Linux:

```bash
JIRA_BASE="https://jira.yourorg.com" JIRA_TOKEN="<your token>" node tools/atlassian_connector.js
```

Windows PowerShell:

```powershell
$env:JIRA_BASE="https://jira.yourorg.com"; $env:JIRA_TOKEN="<your token>"
node tools/atlassian_connector.js
```

Leave that window open. In **Settings → Jira** set **Connector URL** to `http://localhost:8787/jira` (it must end in `/jira`) and leave the token box empty: the connector adds the token. Confluence works the same way with `CONFLUENCE_BASE` / `CONFLUENCE_TOKEN` and the URL `http://localhost:8787/confluence`. The connector listens on this computer only.

> If the dashboard is the *published* https page and the connector is `http://localhost`, Chrome and Edge allow that for localhost. Other browsers may not.

### Option C: export a file and import it (always works)

1. In Jira run your search, then **Export → CSV (all fields)**. (Or save the result of `/rest/api/2/search?jql=...&maxResults=1000` as a `.json` file.)
2. On **Test Management** press **Import file…** and choose it.

You lose the one-click refresh but keep every chart. Repeat the export each week.

---

## 8. Confluence (optional)

Settings → **Confluence** card: base URL, token (create one in Confluence the same way as step 1), **Space key** (for example `ATS`), and **Only pages whose title contains** (for example `Test Strategy, Test Plan`). Press **Test connection**, then on **Test Management → Documentation** press **Fetch from Confluence**. The same CORS rules apply (use the connector URL ending in `/confluence` if needed).

---

## 9. Several dashboards (labels, projects, JQL)

Test cases usually carry many labels, so Test Management has **dashboards**: named views with their own way of finding tests, their own topic grouping and their own targets.

1. On **Test Management** press **+ New dashboard**.
2. Name it, then choose **Build from labels, projects and components** (tick *any* or *all* labels) or **Write my own JQL**. The exact JQL is shown before you save.
3. Not sure of the label names? Type a few letters in **Find labels in Jira** and press **Search Jira**, or click one of the label chips offered from tests you already pulled.
4. Set the targets: **executed % of planned** and **pass rate %**. The Overview verdict compares each dashboard with its own targets.
5. **Save and pull**. Use **Pull all** later to refresh every dashboard.

**Where are dashboards saved?** In your browser, automatically. A published page cannot save files, so to share them:

* press **Export dashboards** in the editor and commit the file as `dashboards.json` next to `index.html` (then `npm run pages`): everyone who opens the published site gets them; or
* press **Export snapshot** and keep `ATS_Test_Management.xlsx` in the SharePoint folder: it carries the dashboards and their data.

`samples/dashboards.sample.json` shows the file format.

---

## 10. Share the numbers and feed the weekly report

* **Clients without Jira access:** after a pull press **Export snapshot** (Test Management) and save `ATS_Test_Management.xlsx` into the SharePoint folder with the Excel files. It loads with everything else. See *Settings → SharePoint* for the sharing steps.
* **Weekly Report / Monthly Council:** in **Settings → Test mapping → Weekly Report** switch on *Feed Jira test counts into the Test Execution Progress KPI* (and pick the dashboard to feed from if you have several). Counts appear for portfolios whose name matches, for the week you pulled in; Jira numbers replace Excel rows for the same topic and week, and your Excel rows are never changed. Pull once a week (any day) so the trend builds up.

---

## 11. Security notes

* The token is held in memory (and in tab storage while the tab is open). It is stored longer **only** if you tick *Remember the token on this device*.
* Tokens are **never** exported (settings file, snapshot, dashboards file) and must **never** be committed to the repository or pasted in chat or email.
* Use a token with **read-only** permissions where your Jira allows it, with an expiry date. Revoke it in Jira (*Profile → Personal Access Tokens*) if a computer is lost.
* Do not tick *Remember* on a shared computer. **Settings → Reset everything** clears settings and tokens from this browser.
* Text from Jira is shown as plain text; it cannot run scripts in the page.

---

## 12. Troubleshooting

| Symptom | Likely cause | What to do |
|---|---|---|
| **Could not reach the server** on Test connection | CORS, VPN off, `http://` Jira from an `https://` page, or a wrong address | Step 7. Check the address in a tab. An `https` page cannot call an `http` Jira; use the `https` address or the connector |
| **Token rejected** | Expired or mistyped token; wrong *Sign in with* | New token, paste again, check the *Sign in with* choice |
| Pull works but **0 test cases** | JQL matches nothing for your account | Run the same JQL in Jira's Advanced search; fix project key and issue type |
| Fewer tests than in Jira | Reached the 10,000 limit, or permissions differ | Narrow the JQL; compare using the same account |
| Everything shows as **Not run** | Statuses not mapped | Settings → Test mapping → status table |
| A toast says "N Jira status(es) are not mapped" | New workflow statuses | Map them in the status table |
| Topics all say **Unassigned** | Tests have no component | Choose another *Topic* source (label or fix version) |
| Tests missing from the **Weekly Report** | Portfolio names differ, or the week is not in the workbook | Add `ABC = Portfolio Name` lines (step 6); add that week's row in `Weekly_Snapshot` |
| Label search says it could not search | Your Jira version does not offer label suggestions | Type the label names by hand; they work the same |
| Numbers differ between two people | Different permissions or a different JQL | Compare the JQL on the dashboard (shown under its name) |
| Page looks empty after an update | The app re-reads saved data once after a new version | Press **Load program folder** again |

---

## 13. Setup checklist

- [ ] Token created in Jira (read access, with an expiry)
- [ ] Jira base URL found and checked in a browser tab
- [ ] Settings → Jira filled in; **Test connection** is green
- [ ] JQL checked in Jira's Advanced search
- [ ] Test mapping: portfolio names, topic source, automation labels
- [ ] First **Pull from Jira** done; statuses mapped
- [ ] Dashboards created (labels / JQL) and targets set
- [ ] CORS sorted (administrator, connector, or file import)
- [ ] Snapshot exported to the SharePoint folder (for clients)
- [ ] (Optional) Weekly Report feed switched on, Confluence connected
