# Samples

Everything in this folder is **fictional**. It exists so you can see a finished, filled-in example of every file the dashboard reads, and so you can demo the app without any real data. The app itself contains no built-in data: it starts empty.

| What | Where | Use it for |
|---|---|---|
| Five sample portfolios | `ATS_Program_SAMPLE/<portfolio>/ATS_Weekly_Data.xlsx` | A filled weekly workbook per portfolio. They include the **Updates** sheet (Test Execution Progress and other KPI pages), several organisations on the **Resourcing** roster (Customs Declaration Service has more than 14 people), and **Readiness** notes with line breaks. |
| POAP and RAID examples | `ATS_Program_SAMPLE/Self Assessment/ATS_POAP.xlsx`, `ATS_RAID_Log.xlsx` | A filled Plan on a Page and RAID log, with fictional pictures and emails attached. |
| Test management snapshot | `ATS_Program_SAMPLE/ATS_Test_Management.xlsx` | What **Export snapshot** writes: three dashboards (All tests, Regression pack, Smoke and UAT) with five weekly pulls. Loaded with the folder it fills Test Management without Jira. |
| Dashboards file | `dashboards.sample.json` | The format of the dashboards file. Copy it to the repo root as `dashboards.json` to share dashboards with everyone who opens the published site. |
| Pretend Jira | `jira-demo/mock_jira.js` | `node samples/jira-demo/mock_jira.js`, then in Settings use URL `http://localhost:8790` and token `test-token`. 420 fictional test cases, Confluence pages and label search. Also used by the tests. |

**Try it:** open the app, press **Load program folder** and choose `samples/ATS_Program_SAMPLE`. The published site also offers this folder as a zip.

**Blank templates** (to start your own) are in `../templates/`.

## Regenerating

* `node tools/build_sample_tests.js` rewrites the test management snapshot.
* `node tools/build_sample_demo_cells.js` adds the Updates sheet, organisations and notes to the weekly workbooks (safe to re-run; it edits the package in place so formulas, validations and attachments are untouched).

Never put real programme data in this folder: it is committed to the repository and published on the site.
