# Settings, Jira / Confluence and Test Management

> **New to this? Start with [JIRA_SETUP.md](JIRA_SETUP.md)**, a step-by-step guide from an empty setup to your first pull.
>
> **In-app help:** every item on Settings and Test Management has a small **?** button, and a **Setup help** button opens the same guide inside the app (where to find the Jira/Confluence token, how to write the JQL, a query cookbook, mapping, dashboards, sharing).

The dashboard has two extra pages: **Settings** (Setup) and **Test Management** (Quality). Everything runs in the browser; nothing is stored on a server. Your tokens stay in your browser.

## 1. SharePoint folder (Settings → SharePoint)
The dashboard does not sign in to SharePoint. Instead the SharePoint folder is *synced* to each person's computer and the dashboard reads that folder.
1. Put the Excel files in one SharePoint folder, one subfolder per portfolio (same layout as `ATS_Program/`).
2. Share the folder with clients as **View only**.
3. Everyone clicks **Sync** (or **Add shortcut to OneDrive**) at the top of the folder.
4. In the dashboard press **Load program folder** and pick the synced folder; press **Refresh data** after updates.
5. Fill in the Settings → SharePoint boxes (folder link, name, notes). **Open folder** and **Copy link for clients** use them.

Clients need no Jira access: after a Jira pull press **Export snapshot** (Test Management) and save `ATS_Test_Management.xlsx` into the same folder. It loads with everything else.

## 2. Jira Data Center / Server (Settings → Jira)
1. In Jira: *Profile → Personal Access Tokens → Create token* (read access is enough). Copy it.
2. In Settings enter the **Jira base URL** (what you type in the browser, with the context path if any, for example `https://host/jira`) and paste the token. Press **Test connection**.
3. Enter the **JQL** that finds your test cases, for example `project in (ABC, DEF) AND issuetype = Test`.
4. Tick **Remember the token** only on your own computer. Otherwise it is forgotten when the tab closes.

### If the connection test says "Could not reach the server"
The published page calls Jira directly, and browsers only allow that if Jira allows the page's address (CORS). Send your Jira administrator this:

> Please allow cross-origin read access for the origin `https://<your Pages address>` on `/rest/api/2/*` (GET and OPTIONS), allowing the `Authorization` and `Accept` headers. It is a read-only dashboard using Personal Access Tokens.

Until then, either:
* run the small connector on your computer (`tools/atlassian_connector.js`, instructions at the top of that file) and put `http://localhost:8787/jira` in **Connector URL**; or
* in Jira use *Export → CSV (all fields)* (or save the `/rest/api/2/search` JSON) and use **Import file** on Test Management.

You can try the whole flow without Jira: `node samples/jira-demo/mock_jira.js` starts a pretend Jira with fictional test cases (URL `http://localhost:8790`, token `test-token`).

## 3. Test mapping (Settings → Test mapping)
* **Portfolio**: by Jira project key (default), first component, a label, a custom field, or one portfolio for everything. Add lines `ABC = Child Benefit` so names match the dashboard's portfolios.
* **Topic**: first component (default), label, fix version or a custom field.
* **Status**: the workflow status (default) or a custom field. After the first pull every Jira status is listed; choose whether it counts as Passed, Failed, Blocked, Not run, Draft or Skipped. Statuses the dashboard cannot guess are marked *not mapped*. Changes apply immediately.
* **Automation**: a test is *automated* when its label (or component / issue type / custom field) matches your list, a *candidate* when it matches the candidate list. **Discover fields** (Jira card) lets you pick custom fields by name.

## 4. Test Management page
**Pull from Jira** reads the test cases and statuses. Then:
* **Overview**: totals, executed %, pass rate, automation %, status doughnut, status by topic and by portfolio/priority, trend.
* **Execution**: heat-map of topic x status, planned vs executed over your pulls.
* **Automation**: automated / manual / candidate, automation % by topic, pass rate automated vs manual, trend, and a "next to automate" list.
* **Test cases**: search, filters, sort, Download CSV. **Documentation**: Confluence pages (Settings → Confluence: space key and a title filter such as `Test Strategy, Test Plan`).

Click any tile, slice, bar or heat-map cell: the panel below shows **how many test cases match** and lists them with links to Jira.
Each pull adds a point to the trends (one per day is kept), so pull weekly.

## 4a. Dashboards (many views of your test cases)

Test cases carry many labels, so Test Management has **dashboards**: named views, each with its own way of finding test cases, its own topic grouping and its own targets. Use the chips under the title to switch; **+ New dashboard** makes another; **Edit dashboard** changes the current one.

- **How its tests are found:** build it from projects, issue types, labels (any of / all of), components and an optional extra JQL clause, or write your own JQL. The exact JQL is shown before you save. Leave "Write my own JQL" empty to use the default JQL from Settings.
- **Find labels:** type a few letters and press Search Jira to list matching labels (needs the connection to allow it); labels already seen in pulled tests are offered as chips.
- **Pull:** *Pull from Jira* reads the current dashboard, *Pull all* reads every dashboard. Each dashboard keeps its own data and its own history for the trend.
- **Targets:** "executed % of planned" and "pass rate %". The Overview verdict compares against them: **On track** when both are met, **At risk** when one is short by up to 15 points, **Off track** when further away, **Not started** when nothing has run. The ring shows passed / planned.
- **Weekly Report feed:** fed from one dashboard only (Settings → Test mapping → Feed it from the dashboard; default the first), so overlapping labels never double count.

### Where dashboards are saved when the app is published

A published page (GitLab Pages) is static: nothing can be written back to it. Dashboard definitions therefore live in three places, from most to least convenient for a team:

| Where | How | Who sees it |
|---|---|---|
| This browser | automatic (localStorage) | only you, on this computer |
| `dashboards.json` in the repo | Edit dashboard → *Export dashboards*, save the file as `dashboards.json` in the repo root (next to `index.html`), commit, run `npm run pages`. The build copies it into `public/` and the app loads it on start-up | everyone who opens the published site |
| The snapshot workbook | *Export snapshot* writes one `ATS_Test_Management.xlsx` with every dashboard's data **and** its definition; keep it in the SharePoint folder | everyone who loads that folder |

Shared dashboards show a "shared" badge. If someone edits one, the edit becomes their own copy and later shared updates no longer overwrite it. Tokens are never part of any of these files.

## 5. Feeding the Weekly Report / Monthly Council
Settings → Test mapping → **Feed Jira test counts into the Test Execution Progress KPI**.
* For each portfolio whose name matches, per topic and week: planned = all tests except skipped, designed = planned minus drafts, passed / failed / blocked from the statuses.
* The counts are dated to the Friday of the week you pulled. They show in a report week only if that week exists in the portfolio's `Weekly_Snapshot` sheet, so add the week's row as usual and pull in that week.
* A Jira number replaces an Excel row for the **same topic and week**; Excel rows are never changed. Switch the option off and the Excel numbers are back.
* The KPI page says when numbers came from Jira. Topic names must match between Jira and Excel to replace a row; otherwise they are added as extra topics.

## 6. Settings file
Download / load a settings file to move your configuration to another computer. It never contains tokens.

## Samples
`samples/ATS_Program_SAMPLE/ATS_Test_Management.xlsx` is a fictional snapshot (420 test cases, 5 weekly pulls). Load the sample folder to see Test Management filled in; rebuild it with `node tools/build_sample_tests.js`.
