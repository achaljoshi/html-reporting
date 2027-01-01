/* ============================================================
   ATS KPI engine — parses ATS_Weekly_Data workbook and computes every KPI
   for ANY week or month ("as of" that period). Schema: tools/SCHEMA_KPI_WORKBOOK.md
   ============================================================ */
(function () {
  "use strict";
  const ATS = (window.ATS = window.ATS || {});
  const D = ATS.date, N = ATS.num, R = ATS.rag, X = ATS.xl;
  const K = (ATS.kpi = ATS.kpi || {});

  K.PRIORITIES = ["P1 High", "P2 Medium", "P3 Low"];
  // Defects closed without a fix — rejected after investigation, or cancelled (duplicate / won't-fix) —
  // never count as open anywhere; every open-count filter goes through this one helper.
  K.isExcluded = (d) => d.status === "Rejected" || d.status === "Cancelled";
  K.KPI_META = [
    { key: "coverage", name: "Risk Based Coverage", cadence: "Monthly", group: "Monthly" },
    { key: "leakage", name: "Production Defect Leakage", cadence: "Quarterly", group: "Quarterly" },
    { key: "dde", name: "Defect Detection Effectiveness", cadence: "Monthly", group: "Monthly" },
    { key: "aging", name: "Defect Aging", cadence: "Monthly", group: "Monthly" },
    { key: "automation", name: "Automation Coverage", cadence: "Quarterly", group: "Quarterly" },
    { key: "milestones", name: "Milestone Delivery", cadence: "Monthly", group: "Monthly" },
    { key: "environment", name: "Environment Availability", cadence: "Monthly", group: "Monthly" },
    { key: "tsr", name: "TSR Impact Assessment", cadence: "Monthly", group: "Monthly" },
    { key: "csat", name: "Customer Satisfaction (CSAT)", cadence: "Quarterly", group: "Quarterly" },
    { key: "resource", name: "Resource Position", cadence: "Monthly", group: "Commercial" },
    { key: "demand", name: "Demand Forecast", cadence: "Monthly", group: "Commercial" },
    { key: "commercial", name: "Commercial Performance", cadence: "Monthly", group: "Commercial" },
    { key: "raid", name: "RAID Health", cadence: "Monthly", group: "RAID" },
    { key: "execution", name: "Test Execution Progress", cadence: "Weekly", group: "Delivery", extra: true },
    { key: "readiness", name: "SIT Readiness", cadence: "Weekly", group: "Delivery", extra: true },
  ];
  K.READINESS_AREAS = [
    { key: "req", label: "Requirements & Arch Intent" }, { key: "blockers", label: "Blockers" }, { key: "resources", label: "Resources" },
    { key: "env", label: "Environments" }, { key: "scripts", label: "Test Scripts & Test Data" }, { key: "kt", label: "Knowledge Transfer" },
  ];
  K.metaByKey = {};
  K.KPI_META.forEach((m) => (K.metaByKey[m.key] = m));
  K.metaByName = {};
  K.KPI_META.forEach((m) => (K.metaByName[N.norm(m.name)] = m));

  const TH_DEFAULTS = {
    hoursPerTestDay: 8, tsrSla: 10, turnSla: 5, turnGreen: 0.8, turnAmber: 0.6, rejGreen: 0.05, rejAmber: 0.1,
    dtMGreen: 24, dtMAmber: 48, dtWGreen: 6, dtWAmber: 12, covHigh: 0.98, covMed: 0.95, covLow: 0, covTol: 0.02,
    msWindow: 5, msAmberShare: 0.2, autoTarget: 0.95, csatPass: 3, resAmber: 0.9, comAmber: 0.05, exAmber: 0.05, exRed: 0.2,
  };
  const TH_KEYS = [
    [/^hourspertestday/, "hoursPerTestDay", "n"], [/^tsrsla/, "tsrSla", "n"], [/^defectturnaroundslaworkingdays/, "turnSla", "n"],
    [/^defectturnaroundgreen/, "turnGreen", "r"], [/^defectturnaroundamber/, "turnAmber", "r"],
    [/^defectrejectiongreen/, "rejGreen", "r"], [/^defectrejectionamber/, "rejAmber", "r"],
    [/^downtimemonthlygreen/, "dtMGreen", "n"], [/^downtimemonthlyamber/, "dtMAmber", "n"],
    [/^downtimeweeklygreen/, "dtWGreen", "n"], [/^downtimeweeklyamber/, "dtWAmber", "n"],
    [/^coveragetargethigh/, "covHigh", "r"], [/^coveragetargetmedium/, "covMed", "r"], [/^coveragetargetlow/, "covLow", "r"],
    [/^coverageambertolerance/, "covTol", "r"], [/^milestoneamberwindow/, "msWindow", "n"], [/^milestoneamberifshare/, "msAmberShare", "r"],
    [/^automationtarget/, "autoTarget", "r"], [/^csatpassmark/, "csatPass", "n"], [/^resourceamber/, "resAmber", "r"],
    [/^commercialamber/, "comAmber", "r"], [/^executionamber/, "exAmber", "r"], [/^executionred/, "exRed", "r"],
  ];

  // ============================================================
  // PARSE
  // ============================================================
  K.detect = (wb) => wb.SheetNames.includes("Weekly_Snapshot") && wb.SheetNames.includes("Defect_Log");

  function normPriority(v) {
    const s = N.str(v).toLowerCase();
    if (!s) return "";
    if (/p1|high|critical|urgent/.test(s)) return "P1 High";
    if (/p2|medium|med/.test(s)) return "P2 Medium";
    if (/p3|low/.test(s)) return "P3 Low";
    return N.str(v);
  }
  function normStatus(v) {
    const s = N.str(v).toLowerCase();
    if (!s) return "";
    if (s.startsWith("reject")) return "Rejected";
    if (s.startsWith("cancel") || s.startsWith("duplicat")) return "Cancelled";
    if (s.replace(/[^a-z]/g, "") === "wontfix") return "Cancelled"; // "Won't Fix", "Wont Fix", "Wontfix"
    if (s.startsWith("clos")) return "Closed";
    if (s.startsWith("resol")) return "Resolved";
    if (/re.?open/.test(s)) return "Re-Open";
    if (s.includes("progress")) return "In Progress";
    if (s.startsWith("defer")) return "Deferred";
    if (s.startsWith("open")) return "Open";
    return N.str(v);
  }
  function normTsrStatus(v) {
    const s = N.str(v).toLowerCase();
    if (!s) return "Open";
    if (s.startsWith("withdraw") || s.startsWith("cancel")) return "Withdrawn";
    if (s.startsWith("open")) return "Open";
    if (s.startsWith("return")) return "Returned";
    if (s.startsWith("clos")) return "Closed";
    if (s.includes("progress")) return "In Progress";
    return N.str(v);
  }
  function normResStatus(v) {
    const s = N.str(v).toLowerCase();
    if (!s) return "Active";
    if (s.startsWith("left") || s === "leaver" || s.startsWith("resign")) return "Left";
    if (s.startsWith("inactiv")) return "Inactive";
    if (s.startsWith("plan")) return "Planned";
    if (s.startsWith("activ")) return "Active";
    return N.str(v);
  }
  const yes = (v) => /^(y|yes|true|1)$/i.test(N.str(v));
  // Found In dominates: it says where the defect was actually found, so Test Type is only a
  // fallback for rows where Found In is blank (a Production Test Type must not turn a defect
  // found in SIT into production leakage, nor the other way round).
  // "Pre-Production", "Non-production" and "Prod-like" are testing environments, not production
  // leakage: the exclusions must be tested before the production word match
  // ("pre-production" and "non-production" both contain "production").
  function foundInOf(found, type) {
    const classify = (v) => {
      const s = N.str(v).toLowerCase();
      if (!s) return null;
      if (/non[- ]?prod|pre[- ]?prod|prod(?:uction)?[- ]?like/.test(s)) return "Testing";
      return /\b(production|prod|live)\b/.test(s) ? "Production" : "Testing";
    };
    const f = classify(found);
    return f != null ? f : classify(type) || "Testing";
  }

  function readConfig(wb) {
    const ws = wb.Sheets["Config"];
    const out = { raw: {}, th: Object.assign({}, TH_DEFAULTS) };
    if (!ws) return out;
    const aoa = X.aoa(ws);
    for (const row of aoa) {
      const key = N.norm(row[0]);
      if (!key || key === "setting") continue;
      const val = row[1];
      out.raw[key] = val;
      for (const [re, name, type] of TH_KEYS) {
        if (re.test(key)) {
          const v = type === "r" ? N.ratio(val, null) : N.num(val);
          if (v != null) out.th[name] = v;
          break;
        }
      }
    }
    const g = (re) => { for (const k in out.raw) if (re.test(k)) return out.raw[k]; return null; };
    out.programName = N.str(g(/^programname/)) || "ATS Program";
    out.project = N.str(g(/^projectphase/));
    out.tsrRef = N.str(g(/^tsrreference/));
    out.ptm = N.str(g(/^programmetestmanager/));
    out.tm = N.str(g(/^testmanager/));
    out.startDate = D.toIso(g(/^programmestartdate/));
    out.endDate = D.toIso(g(/^programmeenddate/));
    out.budget = N.num(g(/^totalbudget/));
    out.goLive = D.toIso(g(/^productiongolivedate/));
    out.mode = N.str(g(/^datamode/)).toUpperCase() || "LIVE";
    out.portfolio = N.str(g(/^portfolioname/)).replace(/^<.*>$/, "");
    out.programme = N.str(g(/^programme$/));
    return out;
  }

  K.parse = function (wb) {
    if (!K.detect(wb)) return null;
    const cfg = readConfig(wb);

    // ---- Weekly snapshots
    const snapsRaw = X.table(wb, "Weekly_Snapshot", ["Week Ending", "Planned Test Days", "Downtime Hours", "Overall RAG"]);
    const snapMap = {}, warnings = [];
    const NUMCOLS = [["plannedtestdays", "Planned Test Days"], ["downtimehours", "Downtime Hours"], ["highriskrequirements", "High Risk – Requirements"], ["highrisktestcases", "High Risk – Test Cases"], ["highriskcoveredreqs", "High Risk – Covered Reqs"],
      ["mediumriskrequirements", "Medium Risk – Requirements"], ["mediumrisktestcases", "Medium Risk – Test Cases"], ["mediumriskcoveredreqs", "Medium Risk – Covered Reqs"], ["lowriskrequirements", "Low Risk – Requirements"], ["lowrisktestcases", "Low Risk – Test Cases"], ["lowriskcoveredreqs", "Low Risk – Covered Reqs"],
      ["automatabletestdatasetups", "Automatable Test Data Setups"], ["automatedtestdatasetups", "Automated Test Data Setups"], ["automatabletestcases", "Automatable Test Cases"], ["automatedtestcases", "Automated Test Cases"], ["csatscore", "CSAT Score"], ["csatresponses", "CSAT Responses"],
      ["resourcesplanned", "Resources Planned"], ["resourcesactual", "Resources Actual"], ["cumulativespend", "Cumulative Spend"], ["forecastatcompletion", "Forecast at Completion"]];
    snapsRaw.forEach((r) => {
      const we = D.toIso(X.field(r, "weekending"));
      if (!we) { const raw = X.field(r, "weekending"); warnings.push({ sheet: "Weekly_Snapshot", msg: `Row ${r._row}: Week Ending ${raw == null || raw === "" ? "is empty" : `"${String(raw).trim().slice(0, 20)}" is not a valid date`} — this row is not counted.` }); return; }
      NUMCOLS.forEach(([k, label]) => { const raw = X.field(r, k); if (raw != null && String(raw).trim() !== "" && N.num(raw) == null) warnings.push({ sheet: "Weekly_Snapshot", msg: `W/E ${we}: "${String(raw).trim().slice(0, 20)}" in ${label} is not a number, so it was ignored.` }); });
      if (snapMap[we]) warnings.push({ sheet: "Weekly_Snapshot", msg: `W/E ${we} appears twice (rows ${snapMap[we].row} and ${r._row}) — only the later row is counted; delete the duplicate.` });
      snapMap[we] = {
        weekEnding: we, row: r._row,
        testDays: N.num(X.field(r, "plannedtestdays")),
        downtime: N.num(X.field(r, "downtimehours")),
        highReqs: N.num(X.field(r, "highriskrequirements")), highTcs: N.num(X.field(r, "highrisktestcases")), highCov: N.num(X.field(r, "highriskcoveredreqs")),
        medReqs: N.num(X.field(r, "mediumriskrequirements")), medTcs: N.num(X.field(r, "mediumrisktestcases")), medCov: N.num(X.field(r, "mediumriskcoveredreqs")),
        lowReqs: N.num(X.field(r, "lowriskrequirements")), lowTcs: N.num(X.field(r, "lowrisktestcases")), lowCov: N.num(X.field(r, "lowriskcoveredreqs")),
        tdTotal: N.num(X.field(r, "automatabletestdatasetups")), tdDone: N.num(X.field(r, "automatedtestdatasetups")),
        tcTotal: N.num(X.field(r, "automatabletestcases")), tcDone: N.num(X.field(r, "automatedtestcases")),
        csat: N.num(X.field(r, "csatscore")), csatResp: N.num(X.field(r, "csatresponses")),
        resPlan: N.num(X.field(r, "resourcesplanned")), resAct: N.num(X.field(r, "resourcesactual")),
        spend: N.num(X.field(r, "cumulativespend")), forecast: N.num(X.field(r, "forecastatcompletion")),
        rag: R.norm(X.field(r, "overallrag")), summary: N.str(X.field(r, "overallexecutivesummary")),
      };
    });
    const snapshots = Object.keys(snapMap).sort().map((k) => snapMap[k]);

    // rows that would otherwise vanish silently because their ID or date cannot be read
    const dropCheck = (sheet, wanted, idKey, idLabel, dateKey, dateLabel) => X.table(wb, sheet, wanted).forEach((r) => {
      const id = N.str(X.field(r, idKey)), raw = X.field(r, dateKey);
      if (id && D.toIso(raw)) return;
      warnings.push({ sheet, msg: !id ? `Row ${r._row}: ${idLabel} is empty — this row is not counted.` : `Row ${r._row}: ${dateLabel} ${raw == null || raw === "" ? "is empty" : `"${String(raw).trim().slice(0, 20)}" is not a valid date`}, so "${id.slice(0, 40)}" is not counted.` });
    });
    dropCheck("Defect_Log", ["Defect ID", "Summary", "Priority", "Raised Date", "Status"], "defectid", "Defect ID", "raiseddate", "Raised Date");
    dropCheck("TSR_Log", ["TSR Ref", "Description", "Received Date", "Returned Date"], "tsrref", "TSR Ref", "receiveddate", "Received Date");
    dropCheck("Milestones", ["Milestone", "Due Date", "Completed Date", "Critical?"], "milestone", "Milestone name", "duedate", "Due Date");
    dropCheck("Topic_Progress", ["Week Ending", "Topic", "Phase", "TCs Planned"], "topic", "Topic", "weekending", "Week Ending");

    // ---- Topic progress
    const topicProgress = X.table(wb, "Topic_Progress", ["Week Ending", "Topic", "Phase", "TCs Planned"])
      .map((r) => ({
        row: r._row, weekEnding: D.toIso(X.field(r, "weekending")), topic: N.str(X.field(r, "topic")), phase: N.str(X.field(r, "phase")),
        planned: N.num(X.field(r, "tcsplanned")) || 0, designed: N.num(X.field(r, "tcsdesigned")) || 0,
        passed: N.num(X.field(r, "passed")) || 0, failed: N.num(X.field(r, "failed")) || 0, blocked: N.num(X.field(r, "blocked")) || 0,
        comments: N.str(X.field(r, "comments")),
      }))
      .filter((r) => r.weekEnding && r.topic)
      .sort((a, b) => (a.weekEnding < b.weekEnding ? -1 : a.weekEnding > b.weekEnding ? 1 : 0));

    // ---- Defects
    const defects = X.table(wb, "Defect_Log", ["Defect ID", "Summary", "Priority", "Raised Date", "Status"])
      .map((r) => {
        const sev = N.str(X.field(r, "severity"));
        return {
          row: r._row, id: N.str(X.field(r, "defectid")), summary: N.str(X.field(r, "summary")), topic: N.str(X.field(r, "topic")),
          testType: N.str(X.field(r, "testtype")) || "SIT", priority: normPriority(X.field(r, "priority")), severity: sev,
          sevNum: parseInt(sev, 10) || null, raised: D.toIso(X.field(r, "raiseddate")), resolved: D.toIso(X.field(r, "resolveddate")),
          status: normStatus(X.field(r, "status")), foundIn: foundInOf(X.field(r, "foundin"), X.field(r, "testtype")),
          owner: N.str(X.field(r, "ownerdg", "owner")), blocked: N.num(X.field(r, "tcsblocked")) || 0, triage: N.str(X.field(r, "triagecomments")),
        };
      })
      .filter((d) => d.id && d.raised);

    // ---- TSRs
    const tsrs = X.table(wb, "TSR_Log", ["TSR Ref", "Description", "Received Date", "Returned Date"])
      .map((r) => ({
        row: r._row, ref: N.str(X.field(r, "tsrref")), desc: N.str(X.field(r, "description")), topic: N.str(X.field(r, "topic")),
        received: D.toIso(X.field(r, "receiveddate")), returned: D.toIso(X.field(r, "returneddate")),
        hold: N.num(X.field(r, "holddays")) || 0, status: normTsrStatus(X.field(r, "status")), value: N.num(X.field(r, "value")),
      }))
      .filter((t) => t.ref && t.received);
    // Sheet presence is recorded on the parsed data: downstream, "no TSR_Log sheet" must not
    // look the same as "sheet present, no TSRs" (the first is Grey, the second Green).
    const hasTsrSheet = wb.SheetNames.includes("TSR_Log");
    if (!hasTsrSheet) warnings.push({ sheet: "TSR_Log", msg: "This workbook has no TSR_Log sheet — the TSR scorecard shows \"No TSR sheet\" (Grey) rather than assuming there were no TSRs." });

    // ---- Milestones
    // Forecast/Completed dates that are typed but unreadable vanish silently downstream
    // (D.toIso returns null for blank and invalid alike), so they are reported here at parse time.
    const milestones = X.table(wb, "Milestones", ["Milestone", "Due Date", "Completed Date", "Critical?"])
      .map((r) => {
        const name = N.str(X.field(r, "milestone"));
        [["forecastdate", "Forecast Date"], ["completeddate", "Completed Date"]].forEach(([k, label]) => {
          const raw = X.field(r, k);
          if (raw != null && String(raw).trim() !== "" && !D.toIso(raw)) warnings.push({ sheet: "Milestones", msg: `Row ${r._row}: ${label} "${String(raw).trim().slice(0, 20)}" is not a valid date — it is ignored for milestone "${name.slice(0, 40)}".` });
        });
        // Baseline Due Date is optional (older workbooks do not have it): an unreadable value is
        // reported like the other milestone dates, and the milestone falls back to Due as its baseline.
        const rawBaseline = X.field(r, "baselineduedate", "baselinedate");
        if (rawBaseline != null && String(rawBaseline).trim() !== "" && !D.toIso(rawBaseline)) warnings.push({ sheet: "Milestones", msg: `Row ${r._row}: Baseline Due Date "${String(rawBaseline).trim().slice(0, 20)}" is not a valid date — it is ignored for milestone "${name.slice(0, 40)}", whose Due Date is used as the baseline instead.` });
        return {
          row: r._row, name, topic: N.str(X.field(r, "topic")), due: D.toIso(X.field(r, "duedate")),
          forecast: D.toIso(X.field(r, "forecastdate")), completed: D.toIso(X.field(r, "completeddate")),
          baseline: D.toIso(rawBaseline),
          owner: N.str(X.field(r, "owner")), critical: yes(X.field(r, "critical")),
        };
      })
      .filter((m) => m.name && m.due);

    // ---- Readiness
    const AREAS = [
      ["req", "Requirements & Arch Intent", "requirementsarchintent"], ["blockers", "Blockers", "blockers"], ["resources", "Resources", "resources"],
      ["env", "Environments", "environments"], ["scripts", "Test Scripts & Test Data", "testscriptstestdata"], ["kt", "Knowledge Transfer", "knowledgetransfer"],
    ];
    const readiness = X.table(wb, "Readiness", ["Week Ending", "Topic", "Planned SIT Start", "Overall RAG"])
      .map((r) => {
        const areas = {};
        AREAS.forEach(([k, , p]) => {
          areas[k] = { rag: R.norm(r[N.norm(p + "rag")]), note: N.str(r[N.norm(p + "note")]) };
        });
        return {
          row: r._row, weekEnding: D.toIso(X.field(r, "weekending")), topic: N.str(X.field(r, "topic")), sitStart: D.toIso(X.field(r, "plannedsitstart")),
          overall: R.norm(X.field(r, "overallrag")), areas, roadToGreen: N.str(X.field(r, "roadtogreen")), notes: N.str(r[N.norm("notes")]),
        };
      })
      .filter((r) => r.weekEnding && r.topic);

    // ---- Commentary
    const commentary = X.table(wb, "Commentary", ["Week Ending", "KPI", "Key Highlights", "Executive Commentary"])
      .map((r) => ({
        row: r._row, weekEnding: D.toIso(X.field(r, "weekending")), kpi: N.str(X.field(r, "kpi")), highlights: N.str(X.field(r, "keyhighlights")),
        concern: N.str(X.field(r, "areaofconcern")), actions: N.str(X.field(r, "actionsunderway")), goToGreen: N.str(X.field(r, "gotogreen", "roadtogreen")), exec: N.str(X.field(r, "executivecommentary")),
        ragOverride: R.norm(X.field(r, "ragoverride")), positionOverride: N.str(X.field(r, "currentpositionoverride")),
      }))
      .filter((c) => c.weekEnding && c.kpi);

    // Updates: your own points per KPI per week (optional sheet, older workbooks do not have it)
    const updates = X.table(wb, "Updates", ["Week Ending", "KPI", "Update"])
      .map((r) => ({ row: r._row, weekEnding: D.toIso(X.field(r, "weekending")), kpi: N.str(X.field(r, "kpi")), text: N.str(X.field(r, "update")), owner: N.str(X.field(r, "owner")) }))
      .filter((r) => r.weekEnding && r.text);

    const resourcing = X.table(wb, "Resourcing", ["Role", "Name", "Organisation", "Allocation"])
      .map((r) => ({
        row: r._row, role: N.str(X.field(r, "role")), name: N.str(X.field(r, "name")), org: N.str(X.field(r, "organisation")),
        alloc: N.ratio(X.field(r, "allocation"), 1), start: D.toIso(X.field(r, "startdate")), end: D.toIso(X.field(r, "enddate")),
        status: normResStatus(X.field(r, "status")),
      }))
      .filter((r) => r.role);
    const demand = X.table(wb, "Demand_Forecast", ["Month", "Planned FTE", "Available FTE"])
      .map((r) => ({ row: r._row, month: D.toIso(X.field(r, "month")), planned: N.num(X.field(r, "plannedfte")), available: N.num(X.field(r, "availablefte")), notes: N.str(r.notes) }))
      .filter((r) => r.month)
      .sort((a, b) => (a.month < b.month ? -1 : 1));
    const lessons = X.table(wb, "Lessons_Learned", ["Date", "Category", "Lesson Learned", "Improvement Action"])
      .map((r) => ({
        row: r._row, date: D.toIso(X.field(r, "date")), category: N.str(X.field(r, "category")), lesson: N.str(X.field(r, "lessonlearned")),
        action: N.str(X.field(r, "improvementaction")), owner: N.str(X.field(r, "owner")), status: N.str(X.field(r, "status")),
      }))
      .filter((r) => r.lesson);
    const holidays = [], holSeen = new Set();
    const hws = wb.Sheets["Bank_Holidays"];
    // Dates may sit in column A or column B (the other column holds the holiday name); the
    // ^20\d\d- guard keeps a name cell from ever being read as a date, and each date counts once.
    if (hws) X.aoa(hws).forEach((row) => { [row[0], row[1]].forEach((cell) => { const iso = D.toIso(cell); if (iso && /^20\d\d-/.test(iso) && !holSeen.has(iso)) { holSeen.add(iso); holidays.push(iso); } }); });
    if (!holidays.length) warnings.push({ sheet: "Bank_Holidays", msg: "No bank holidays were read (sheet missing or empty) — working-day calculations (defect aging, TSR SLA) treat every weekday as a working day." });

    return {
      kind: "kpi", config: { portfolio: cfg.portfolio, programme: cfg.programme, programName: cfg.programName, project: cfg.project, tsrRef: cfg.tsrRef, ptm: cfg.ptm, tm: cfg.tm, startDate: cfg.startDate, endDate: cfg.endDate, budget: cfg.budget, goLive: cfg.goLive, mode: cfg.mode },
      th: cfg.th, warnings, sheets: { tsr: hasTsrSheet }, snapshots, topicProgress, defects, tsrs, milestones, readiness, commentary, updates, resourcing, demand, lessons, holidays,
    };
  };

  K.describe = (d) => `${d.snapshots.length} weeks · ${d.defects.length} defects · ${d.tsrs.length} TSRs · ${d.milestones.length} milestones`;

  // ============================================================
  // Periods
  // ============================================================
  K.weeks = (data) => data.snapshots.map((s) => s.weekEnding);
  K.months = function (data) {
    const set = new Set();
    data.snapshots.forEach((s) => set.add(s.weekEnding.slice(0, 7)));
    return Array.from(set).sort();
  };
  K.weekPeriod = (we) => ({ type: "week", key: we, start: D.add(we, -6), end: we, label: "Week ending " + D.fmt(we), short: "W/E " + D.fmt(we, false) });
  K.monthPeriod = (key) => ({ type: "month", key, start: D.monthStart(key), end: D.monthEnd(key), label: D.fmtMonth(key), short: D.fmtMonth(key, false) });
  // Several weeks or months ticked together: one period spanning from the first start to the last end. Flow measures add up over
  // it, cumulative ones are read at its end. (Weeks you did not tick that sit between two ticked ones are inside the span.)
  const monthsBetween = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
  K.combinePeriod = function (type, keys) {
    keys = Array.from(new Set(keys)).sort();
    const one = (k) => (type === "week" ? K.weekPeriod(k) : K.monthPeriod(k));
    if (keys.length <= 1) return one(keys[0]);
    const first = one(keys[0]), last = one(keys[keys.length - 1]);
    const units = type === "week" ? Math.round((D.diff(first.start, last.end) + 1) / 7) : monthsBetween(keys[0], keys[keys.length - 1]) + 1;
    const gaps = units - keys.length, n = keys.length;
    const list = (f) => keys.map(f).join(", ");
    const baseLabel = type === "week"
      ? (n <= 3 ? "Weeks ending " + list((k) => D.fmt(k, false)) + " " + last.end.slice(0, 4) : `${n} weeks: ${D.fmt(first.end, false)} to ${D.fmt(last.end)}`)
      : (n <= 3 ? keys.map((k) => D.fmtMonth(k, false)).join(" + ") : `${n} months: ${D.fmtMonth(keys[0], false)} to ${D.fmtMonth(keys[n - 1], false)}`);
    // unticked periods between the picks are inside the span — say so, so nobody reads the label as only the ticked ones
    const label = gaps > 0 ? `${baseLabel} (incl. ${gaps} unticked ${type === "week" ? "week" : "month"}${gaps > 1 ? "s" : ""} between)` : baseLabel;
    const short = type === "week" ? `${n} weeks to ${D.fmt(last.end, false)}` : `${n} months to ${D.fmtMonth(keys[n - 1], false)}`;
    return { type, key: keys[n - 1], keys, multi: true, units, gaps, start: first.start, end: last.end, label, short };
  };
  K.prevPeriod = function (p) {
    if (p.multi) {
      const u = p.units, ks = [];
      if (p.type === "week") for (let i = u; i >= 1; i--) ks.push(D.add(p.keys[0], -7 * i));
      else { let k = p.keys[0]; for (let i = 0; i < u; i++) { k = D.prevMonthKey(k); ks.unshift(k); } }
      return K.combinePeriod(p.type, ks);
    }
    return p.type === "week" ? K.weekPeriod(D.add(p.key, -7)) : K.monthPeriod(D.prevMonthKey(p.key));
  };
  // "this week" / "this month" in a sentence; "this selection" when several are combined
  K.noun = (p) => (p.multi ? "selection" : p.type);

  function holSet(data) { return data._hols || (data._hols = new Set(data.holidays)); }
  function snapAt(data, end) { let s = null; for (const x of data.snapshots) { if (x.weekEnding <= end) s = x; else break; } return s; }
  function snapsIn(data, a, b) { return data.snapshots.filter((x) => x.weekEnding >= a && x.weekEnding <= b); }
  K.snapAt = snapAt;

  const bucket = (days) => (days <= 2 ? "0-2 Days" : days <= 5 ? "3-5 Days" : days <= 10 ? "6-10 Days" : ">10 Days");
  K.BUCKETS = ["0-2 Days", "3-5 Days", "6-10 Days", ">10 Days"];

  // ============================================================
  // KPI computations
  // ============================================================
  function empty(key, msg, extra) {
    const m = K.metaByKey[key];
    return Object.assign({ key, name: m.name, cadence: m.cadence, group: m.group, rag: "Grey", autoRag: "Grey", position: msg || "No data", empty: true, metric: null, highlights: [], concern: [], actions: [], exec: "", detail: {} }, extra || {});
  }
  function base(key, p) {
    const m = K.metaByKey[key];
    return { key, name: m.name, cadence: m.cadence, group: m.group, empty: false, highlights: [], concern: [], actions: [], exec: "", detail: {}, metric: null, rag: "Grey" };
  }
  const pctS = (v) => (v == null ? "—" : Math.round(v * 100) + "%");
  const pct1S = (v) => (v == null ? "—" : (v * 100).toFixed(1) + "%");
  const plural = N.plural;

  function covLevel(s, lvl, th) {
    const reqs = s[lvl + "Reqs"], tcs = s[lvl + "Tcs"], cov = s[lvl + "Cov"];
    const target = { high: th.covHigh, med: th.covMed, low: th.covLow }[lvl];
    const pct = reqs > 0 && cov != null ? Math.min(1, cov / reqs) : null; // a share of a whole cannot exceed 100% (over-coverage is warned in K.quality)
    let rag = "Grey";
    if (pct != null) rag = target <= 0 ? "Green" : pct >= target ? "Green" : pct >= target - th.covTol ? "Amber" : "Red";
    return { reqs, tcs, cov, pct, target, variance: pct != null ? pct - target : null, tpr: reqs > 0 && tcs != null ? tcs / reqs : null, rag };
  }

  function latestTopicRows(data, end) {
    const m = {};
    data.topicProgress.forEach((r) => { if (r.weekEnding <= end) m[r.topic] = r; });
    return Object.values(m);
  }

  function kCoverage(data, p, ctx) {
    const s = snapAt(data, p.end);
    if (!s || s.highReqs == null) return empty("coverage", "No coverage data");
    const th = data.th, lv = { high: covLevel(s, "high", th), med: covLevel(s, "med", th), low: covLevel(s, "low", th) };
    const r = base("coverage", p);
    const rags = [lv.high.rag, lv.med.rag].filter((x) => x !== "Grey");
    r.autoRag = r.rag = rags.length ? R.worst(rags) : "Grey";
    r.position = `${pctS(lv.high.pct)} High / ${pctS(lv.med.pct)} Medium`;
    r.metric = { value: lv.high.pct, text: pctS(lv.high.pct), label: "High-risk coverage", better: "up", fmt: "pct" };
    const totReqs = (lv.high.reqs || 0) + (lv.med.reqs || 0) + (lv.low.reqs || 0), totTcs = (lv.high.tcs || 0) + (lv.med.tcs || 0) + (lv.low.tcs || 0);
    const scope = latestTopicRows(data, p.end).filter((t) => t.planned > 0).sort((a, b) => b.planned - a.planned);
    const scopeTotal = scope.reduce((a, t) => a + t.planned, 0);
    r.detail = { levels: lv, snapWeek: s.weekEnding, totReqs, totTcs, scope, scopeTotal,
      series: data.snapshots.filter((x) => x.weekEnding <= p.end && x.highReqs != null).map((x) => ({ we: x.weekEnding, high: covLevel(x, "high", th).pct, med: covLevel(x, "med", th).pct, low: covLevel(x, "low", th).pct })) };
    r.highlights.push(`The test portfolio comprises ${N.int(totTcs)} test cases covering ${N.int(totReqs)} requirements.`);
    r.highlights.push(`High risk coverage is ${pct1S(lv.high.pct)} (target ${pctS(lv.high.target)}), Medium ${pct1S(lv.med.pct)} (target ${pctS(lv.med.target)}), Low ${pct1S(lv.low.pct)}.`);
    if (scope.length > 1 && scopeTotal > 0) {
      const t = scope[0];
      r.highlights.push(`${t.topic} is the largest area of scope with ${N.int(t.planned)} test cases (${pct1S(t.planned / scopeTotal)}).`);
    }
    if (lv.high.rag === "Amber" || lv.high.rag === "Red") r.concern.push(`High risk coverage is ${Math.abs(lv.high.variance * 100).toFixed(1)} points below the ${pctS(lv.high.target)} target.`);
    if (lv.med.rag === "Amber" || lv.med.rag === "Red") r.concern.push(`Medium risk coverage is ${Math.abs(lv.med.variance * 100).toFixed(1)} points below the ${pctS(lv.med.target)} target.`);
    if (lv.low.pct != null && lv.low.pct < 0.8) r.concern.push(`Low risk coverage is ${pctS(lv.low.pct)} and will continue to build through the test phase.`);
    r.exec = r.rag === "Green"
      ? `Risk-based coverage is on track: ${pctS(lv.high.pct)} of High and ${pctS(lv.med.pct)} of Medium risk requirements are covered, so testing effort is concentrated on the areas of greatest business risk.`
      : `Coverage of ${r.rag === "Red" ? "business-critical" : "higher-risk"} requirements is below target (High ${pctS(lv.high.pct)}, Medium ${pctS(lv.med.pct)}); closing this gap is the priority to protect assurance of the highest-risk functionality.`;
    return r;
  }

  const ofP = (list, pri) => list.filter((d) => d.priority === pri);

  function kDde(data, p, ctx) {
    const all = data.defects.filter((d) => d.raised <= p.end);
    const inPer = all.filter((d) => d.raised >= p.start);
    if (!all.length) return empty("dde", "No defects raised", { detail: { empty: true } });
    const th = data.th, r = base("dde", p);
    const valid = all.filter((d) => !K.isExcluded(d));
    const ft = valid.filter((d) => d.foundIn === "Testing").length, fp = valid.filter((d) => d.foundIn === "Production").length;
    const dde = ft + fp > 0 ? ft / (ft + fp) : null;
    const byPri = K.PRIORITIES.map((pri) => {
      const raised = ofP(inPer, pri), rej = raised.filter((d) => d.status === "Rejected");
      return { pri, raised: raised.length, rejected: rej.length, rejPct: raised.length ? rej.length / raised.length : 0, cumul: ofP(valid, pri).length };
    });
    const totRaised = inPer.length, totRej = inPer.filter((d) => d.status === "Rejected").length;
    const rejPct = totRaised ? totRej / totRaised : 0;
    const rejRag = (x) => (x <= th.rejGreen ? "Green" : x <= th.rejAmber ? "Amber" : "Red");
    r.autoRag = r.rag = rejRag(rejPct);
    // Escapes also cap the RAG, by escape share: escapes as a share of the defects DDE
    // classifies (found in Testing or Production — the complement of the DDE ratio above),
    // on the same bands as the rejection rate. The cap only ever lowers the RAG.
    const escShare = ft + fp > 0 ? fp / (ft + fp) : null;
    const escCap = escShare == null || escShare <= th.rejGreen ? null : escShare <= th.rejAmber ? "Amber" : "Red";
    const ragBeforeCap = r.rag;
    if (escCap) r.autoRag = r.rag = R.worst([r.rag, escCap]);
    const capBinds = r.rag !== ragBeforeCap;
    const phases = Array.from(new Set(valid.map((d) => d.testType))).join("/") || "testing";
    r.position = `${ft} defect${ft === 1 ? "" : "s"} found in ${phases}` + (fp ? ` · ${fp} escaped to production` : "");
    r.metric = { value: ft, text: String(ft), label: "Defects found in testing", better: null, fmt: "int" };
    const openD = valid.filter((d) => !(d.resolved && d.resolved <= p.end));
    const sev = {}; valid.forEach((d) => { const k = d.severity || "Unclassified"; sev[k] = (sev[k] || 0) + 1; });
    const raisedByWeek = {};
    all.forEach((d) => { const we = D.weekEnding(d.raised); raisedByWeek[we] = (raisedByWeek[we] || 0) + 1; });
    r.detail = { byPri, totRaised, totRej, rejPct, ft, fp, dde, escShare, escCap, capBinds, open: openD, sev, rejRag: rejRag(rejPct),
      raisedByWeek, cumulTotal: valid.length, perPeriod: inPer.length };
    const breakdown = K.PRIORITIES.map((pri, i) => ({ pri, n: byPri[i].cumul })).filter((x) => x.n).map((x) => `${x.n} ${x.pri.split(" ")[1]}`).join(", ");
    r.highlights.push(`${plural(ft, "defect")} identified during ${phases} to date (${breakdown || "none"}); ${plural(inPer.length, "defect")} raised in ${p.multi ? "the selected " + p.type + "s" : p.type === "week" ? "the week" : "the month"}.`);
    r.highlights.push(`${totRej} rejected after investigation (${pct1S(rejPct)} rejection rate)${fp ? `; ${plural(fp, "defect")} escaped to production (${pct1S(escShare)} of classified defects)` : "; no defects have escaped to production"}.`);
    const openP1 = openD.filter((d) => d.priority === "P1 High");
    if (openD.length) r.concern.push(`${plural(openD.length, "defect")} remain open${openP1.length ? ` (${openP1.length} High priority)` : ""}, blocking ${N.int(openD.reduce((a, d) => a + d.blocked, 0))} test cases: ${openD.slice(0, 4).map((d) => d.id).join(", ")}.`);
    if (escCap) r.concern.push(`${plural(fp, "defect")} escaped to production — an escape share of ${pct1S(escShare)}, above the ${pctS(th.rejGreen)} tolerance — so DDE can show no better than ${escCap} whatever the rejection rate says.`);
    const owners = Array.from(new Set(openD.map((d) => d.owner).filter(Boolean)));
    if (owners.length) r.actions.push(`Awaiting resolution / fix confirmation from ${owners.join(", ")}.`);
    r.exec = !fp
      ? `Defect identification remains effective: ${plural(ft, "defect")} found in testing and none in production, giving a detection effectiveness of ${dde == null ? "n/a" : pctS(dde)}. The rejection rate is ${pct1S(rejPct)}, which is ${r.rag === "Green" ? "within" : "above"} tolerance.`
      : capBinds
        ? `Defect detection is capped by production escapes: ${plural(ft, "defect")} found in testing but ${plural(fp, "defect")} escaped to production (${pct1S(escShare)} of classified defects), which caps DDE at ${r.rag} even though the rejection rate is ${pct1S(rejPct)}.`
        : `Defect identification remains effective on the rejection measure (${pct1S(rejPct)}), but ${plural(fp, "defect")} escaped to production (${pct1S(escShare)} of classified defects), giving a detection effectiveness of ${dde == null ? "n/a" : pctS(dde)}.`;
    return r;
  }

  function agingList(data, p, asOf) {
    const hols = holSet(data);
    return data.defects.filter((d) => d.raised <= asOf && !K.isExcluded(d)).map((d) => {
      const done = d.resolved && d.resolved <= asOf;
      const end = done ? d.resolved : asOf;
      let days = D.networkdays(d.raised, end, hols);
      if (days < 1) days = 0;
      return { d, days, done: !!done, bucket: bucket(days), met: days <= data.th.turnSla };
    });
  }
  K.agingList = agingList;

  function kAging(data, p, ctx) {
    const asOf = ctx.asOf, list = agingList(data, p, asOf), th = data.th;
    if (!list.length) return empty("aging", "No defects to age");
    const r = base("aging", p);
    const met = list.filter((x) => x.met).length, compliance = met / list.length;
    const resolved = list.filter((x) => x.done), open = list.filter((x) => !x.done);
    const avg = resolved.length ? resolved.reduce((a, x) => a + x.days, 0) / resolved.length : null;
    const counts = {}; K.BUCKETS.forEach((b) => (counts[b] = list.filter((x) => x.bucket === b).length));
    const openOver10 = open.filter((x) => x.days > 10);
    r.autoRag = r.rag = compliance >= th.turnGreen ? "Green" : compliance >= th.turnAmber ? "Amber" : "Red";
    if (openOver10.length && r.rag === "Green") r.autoRag = r.rag = "Amber";
    r.position = `${Math.round(compliance * 100)}% within ${th.turnSla}-day SLA`;
    r.metric = { value: compliance, text: pctS(compliance), label: "Within SLA", better: "up", fmt: "pct" };
    const top = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0];
    r.detail = { list: list.slice().sort((a, b) => b.days - a.days), counts, met, compliance, avg, open, resolved, openOver10, mostCommon: top, sla: th.turnSla };
    r.highlights.push(`${plural(list.length, "defect")} in scope: ${resolved.length} resolved, ${open.length} open. ${met} (${pctS(compliance)}) are within the ${th.turnSla} working-day SLA.`);
    r.highlights.push(`Aging profile — ${K.BUCKETS.map((b) => `${counts[b]} in ${b}`).join(", ")}${avg != null ? `; average turnaround of resolved defects ${avg.toFixed(1)} working days` : ""}.`);
    if (openOver10.length) r.concern.push(`${plural(openOver10.length, "open defect")} aged beyond 10 working days: ${openOver10.map((x) => `${x.d.id} (${x.days}d)`).join(", ")}.`);
    r.exec = r.rag === "Green"
      ? `The defect backlog is well managed: ${pctS(compliance)} of defects sit within the ${th.turnSla}-day SLA${top ? ` and the largest group is ${top}` : ""}.`
      : `Defect turnaround needs attention: only ${pctS(compliance)} of defects are within the ${th.turnSla}-day SLA${openOver10.length ? `, with ${openOver10.length} open beyond 10 days` : ""}.`;
    return r;
  }

  function kLeakage(data, p, ctx) {
    const q = D.quartersOf ? D.quartersOf(p.end) : D.quarterOf(p.end);
    const qEnd = D.minIso(q.end, p.end);
    const inProd = data.config.goLive && data.config.goLive <= p.end;
    const prod = data.defects.filter((d) => d.foundIn === "Production" && d.raised >= q.start && d.raised <= qEnd && !K.isExcluded(d));
    const c = K.PRIORITIES.map((pri) => ofP(prod, pri).length);
    // a production defect whose Priority could not be read as P1/P2/P3 (blank or free text) falls in no band:
    // it still counts towards the total, is reported as unbanded, and leakage cannot be Green while any exist
    const unbanded = prod.filter((d) => !K.PRIORITIES.includes(d.priority));
    const r = base("leakage", p);
    r.detail = { quarter: q.label, counts: c, unbanded: unbanded.length, unbandedList: unbanded, inProd: !!inProd, list: prod };
    if (!inProd && !prod.length) {
      r.autoRag = r.rag = "Green"; r.notInProd = true;
      r.position = "Not in Production";
      r.metric = { value: 0, text: "0", label: "Production defects", better: "down", fmt: "int" };
      r.highlights.push("The solution has not yet been deployed to production, so there are no production defects to report.");
      r.exec = "Not yet in production — no defect leakage data exists for the quarter.";
      return r;
    }
    const [p1, p2, p3] = c;
    const banded = p1 >= 1 || p2 >= 5 || p3 >= 6 ? "Red" : (p2 >= 1 && p2 <= 4) || (p3 >= 1 && p3 <= 5) ? "Amber" : "Green";
    r.autoRag = r.rag = unbanded.length && banded === "Green" ? "Amber" : banded;
    r.position = `${prod.length} in production (${q.label})`;
    r.metric = { value: prod.length, text: String(prod.length), label: "Production defects", better: "down", fmt: "int" };
    r.highlights.push(`${plural(prod.length, "defect")} found in production in ${q.label}: P1 ${p1}, P2 ${p2}, P3 ${p3}${unbanded.length ? `, plus ${plural(unbanded.length, "defect")} with an unreadable priority` : ""}.`);
    if (unbanded.length) {
      const vals = Array.from(new Set(unbanded.map((d) => (d.priority ? `"${d.priority}"` : "(blank)")))).join(", ");
      const ragNote = banded === "Green" ? "leakage is held at Amber" : "leakage cannot be Green";
      r.concern.push(`${plural(unbanded.length, "production defect")} ${unbanded.length === 1 ? "is" : "are"} unbanded: Priority ${vals} cannot be read as P1/P2/P3, so ${ragNote} until the ${unbanded.length === 1 ? "priority is" : "priorities are"} corrected.`);
    }
    if (banded !== "Green") r.concern.push(`Leakage thresholds breached (Red: P1 ≥ 1, P2 ≥ 5 or P3 ≥ 6; Amber: any P2/P3).`);
    r.exec = `${prod.length} production defect(s) in ${q.label} → ${r.rag}.`;
    return r;
  }

  function kAutomation(data, p, ctx) {
    const s = snapAt(data, p.end);
    if (!s || (!s.tdTotal && !s.tcTotal)) return empty("automation", "No automation data");
    const th = data.th, r = base("automation", p);
    const ps = snapAt(data, ctx.prevEnd);
    // a blank "done" count is no data for that measure (null), never 0%; ratios clamp at 100%
    const ratioOf = (done, total) => (total > 0 ? (done == null ? null : Math.min(1, done / total)) : null);
    const td = ratioOf(s.tdDone, s.tdTotal), tc = ratioOf(s.tcDone, s.tcTotal);
    const ptd = ps ? ratioOf(ps.tdDone, ps.tdTotal) : null, ptc = ps ? ratioOf(ps.tcDone, ps.tcTotal) : null;
    // rated on the lower of the two measures when both are reported, so strong test-data automation
    // cannot mask weak test-case automation (and vice versa)
    const lowerOf = (a, b) => (a != null && b != null ? Math.min(a, b) : a != null ? a : b);
    const main = lowerOf(td, tc);
    const pmain = lowerOf(ptd, ptc);
    const both = td != null && tc != null;
    const binding = both ? (td <= tc ? "test data" : "test cases") : td != null ? "test data" : "test cases";
    const improved = main != null && pmain != null && main > pmain;
    if (main == null) return empty("automation", "No automation data"); // totals recorded but nothing counted as done or not done
    r.autoRag = r.rag = main != null && (main >= th.autoTarget || improved) ? "Green" : main != null && main < th.autoTarget / 2 ? "Red" : "Amber";
    // Green can be earned two ways: meeting the target, or improving while below it (the documented
    // rule). The narrative must say which — a Green earned on improvement is not coverage at target.
    const greenOnImprovement = r.rag === "Green" && improved && main < th.autoTarget;
    r.position = `${pctS(td)} test data / ${pctS(tc)} test cases`;
    r.metric = { value: main, text: pctS(main), label: both ? "Automation (lower of data / cases)" : td != null ? "Test data automation" : "Test case automation", better: "up", fmt: "pct" };
    r.detail = { td, tc, main, binding, tdTotal: s.tdTotal, tdDone: s.tdDone, tcTotal: s.tcTotal, tcDone: s.tcDone, ptd, ptc, improved, greenOnImprovement, target: th.autoTarget,
      series: data.snapshots.filter((x) => x.weekEnding <= p.end && (x.tdTotal || x.tcTotal)).map((x) => ({ we: x.weekEnding, td: ratioOf(x.tdDone, x.tdTotal), tc: ratioOf(x.tcDone, x.tcTotal) })) };
    const tdTxt = s.tdDone == null ? `Test data setup automation is not recorded against ${N.int(s.tdTotal)} automatable scenarios` : `Test data setup automation covers ${N.int(s.tdDone)} of ${N.int(s.tdTotal)} automatable scenarios (${pct1S(td)})`;
    const tcTxt = s.tcDone == null ? `test-case execution automation is not recorded against ${N.int(s.tcTotal)} automatable cases` : `test-case execution automation covers ${N.int(s.tcDone)} of ${N.int(s.tcTotal)} (${pct1S(tc)})`;
    r.highlights.push(`${tdTxt}; ${tcTxt}.`);
    if (improved) r.highlights.push(`Automation (${binding}, the lower measure) has improved by ${((main - pmain) * 100).toFixed(1)} points since the previous period.`);
    if (main != null && main < th.autoTarget) r.concern.push(`Automation is ${((th.autoTarget - main) * 100).toFixed(0)} points short of the ${pctS(th.autoTarget)} target; ${pctS(1 - main)} of ${binding === "test data" ? "test data preparation" : "test case execution"} remains manual.`);
    r.exec = greenOnImprovement
      ? both
        ? `Automation stands at ${pct1S(main)} on the lower of its two measures (test data ${pct1S(td)}, test cases ${pct1S(tc)}) — below the ${pctS(th.autoTarget)} target, but improving, so it shows Green under the agreed rule that an improving trend earns Green, not on coverage against target. Increasing automation is the main lever to cut preparation effort, accelerate test cycles and improve repeatability.`
        : `${td != null ? "Test data" : "Test case"} automation stands at ${pct1S(main)} — below the ${pctS(th.autoTarget)} target, but improving, so it shows Green under the agreed rule that an improving trend earns Green, not on coverage against target. Increasing automation is the main lever to cut preparation effort, accelerate test cycles and improve repeatability.`
      : both
        ? `Automation stands at ${pct1S(main)} on the lower of its two measures (test data ${pct1S(td)}, test cases ${pct1S(tc)})${improved ? " and is improving" : ""}. Increasing automation is the main lever to cut preparation effort, accelerate test cycles and improve repeatability.`
        : `${td != null ? "Test data" : "Test case"} automation stands at ${pct1S(main)}${improved ? " and is improving" : ""}. Increasing automation is the main lever to cut preparation effort, accelerate test cycles and improve repeatability.`;
    return r;
  }

  function msEval(m, asOf, th) {
    if (m.completed && m.completed <= asOf) {
      const late = m.completed > m.due;
      return { m, status: late ? "Completed Late" : "Completed", rag: late ? "Red" : "Green", delay: late ? D.diff(m.due, m.completed) : 0 };
    }
    if (asOf > m.due) return { m, status: "Overdue", rag: "Red", delay: D.diff(m.due, asOf) };
    const dd = D.diff(asOf, m.due);
    // a forecast date that has already passed without completion can no longer be met as
    // stated — it is not "On Schedule", whatever the due date says
    if (m.forecast && m.forecast < asOf) return { m, status: "Forecast Passed", rag: m.critical ? "Red" : "Amber", delay: D.diff(m.forecast, asOf), forecastPassed: true, daysTo: dd };
    if (m.forecast && m.forecast > m.due) {
      const slip = D.diff(m.due, m.forecast);
      return { m, status: "Forecast Late", rag: m.critical || slip > th.msWindow ? "Red" : "Amber", delay: slip, slip, daysTo: dd };
    }
    return { m, status: "On Schedule", rag: dd <= th.msWindow ? "Amber" : "Green", delay: 0, daysTo: dd };
  }
  K.msEval = msEval;

  function kMilestones(data, p, ctx) {
    if (!data.milestones.length) return empty("milestones", "No milestones");
    const th = data.th, asOf = ctx.asOf, r = base("milestones", p);
    const ev = data.milestones.map((m) => msEval(m, asOf, th)).sort((a, b) => (a.m.due < b.m.due ? -1 : 1));
    const c = (s) => ev.filter((e) => e.status === s).length;
    const total = ev.length, completed = c("Completed"), late = c("Completed Late"), overdue = c("Overdue"), onSched = c("On Schedule"), forecastLate = c("Forecast Late"), forecastPassed = c("Forecast Passed");
    const amber = ev.filter((e) => e.rag === "Amber").length;
    const adherence = (total - overdue - late - forecastLate - forecastPassed) / total;
    r.autoRag = r.rag = ev.some((e) => e.rag === "Red") ? "Red" : amber / total > th.msAmberShare ? "Amber" : "Green";
    const critDelay = Math.max(0, ...ev.filter((e) => e.m.critical).map((e) => e.delay));
    r.position = `${Math.round(adherence * 100)}% on schedule · ${overdue} overdue${forecastLate ? ` · ${forecastLate} forecast late` : ""}${forecastPassed ? ` · ${forecastPassed} forecast passed` : ""}`;
    r.metric = { value: adherence, text: pctS(adherence), label: "Milestone adherence", better: "up", fmt: "pct" };
    r.detail = { ev, total, completed, late, overdue, onSched, forecastLate, forecastPassed, amber, adherence, critDelay };
    r.highlights.push(`${completed + late} of ${total} milestones completed${late ? ` (${late} late)` : ", none completed late"}; ${onSched} on schedule; ${overdue} overdue${forecastLate ? `; ${forecastLate} forecast late` : ""}${forecastPassed ? `; ${forecastPassed} past their forecast date` : ""}.`);
    const next = ev.filter((e) => e.status === "On Schedule" || e.status === "Forecast Late").slice(0, 3);
    if (next.length) r.highlights.push(`Next due: ${next.map((e) => `${e.m.name} (${D.fmt(e.m.due, false)}${e.status === "Forecast Late" ? ", forecast " + D.fmt(e.m.forecast, false) : ""})`).join("; ")}.`);
    ev.filter((e) => e.status === "Overdue").forEach((e) => r.concern.push(`${e.m.name} is ${plural(e.delay, "day")} overdue against the planned date of ${D.fmt(e.m.due)}${e.m.forecast ? `; recovery forecast ${D.fmt(e.m.forecast)}` : ""}.`));
    ev.filter((e) => e.status === "Forecast Late").forEach((e) => r.concern.push(`${e.m.name} is forecast to complete ${plural(e.slip, "day")} after its planned date of ${D.fmt(e.m.due)} (forecast ${D.fmt(e.m.forecast)}).`));
    ev.filter((e) => e.status === "Forecast Passed").forEach((e) => r.concern.push(`${e.m.name}'s forecast date of ${D.fmt(e.m.forecast)} has passed without completion (${plural(e.delay, "day")} ago) — a fresh forecast is needed.`));
    // the variance wording counts every kind of lateness, not just overdue milestones
    const variance = overdue + forecastLate + forecastPassed + late;
    const vparts = [];
    if (overdue) vparts.push(`${overdue} overdue`);
    if (forecastLate) vparts.push(`${forecastLate} forecast late`);
    if (forecastPassed) vparts.push(`${forecastPassed} past their forecast date`);
    if (late) vparts.push(`${late} completed late`);
    r.exec = overdue
      ? `${Math.round(adherence * 100)}% milestone adherence. Schedule variance is concentrated in ${variance === 1 ? "a single milestone" : variance + " milestones"} (${vparts.join(", ")}) rather than being systemic; focused recovery attention is required.`
      : forecastLate || forecastPassed
        ? `${Math.round(adherence * 100)}% milestone adherence. No milestone is overdue yet, but ${vparts.join(" and ")}; recovery action now can still protect the plan.`
        : late
          ? `${Math.round(adherence * 100)}% milestone adherence. ${late === 1 ? "One milestone completed" : late + " milestones completed"} late; nothing is currently overdue or forecast late.`
          : `All milestones are completed or progressing to plan (${Math.round(adherence * 100)}% adherence).`;
    return r;
  }

  function kEnvironment(data, p, ctx) {
    const snaps = snapsIn(data, p.start, p.end).filter((s) => s.testDays != null);
    if (!snaps.length) return empty("environment", "No environment data");
    const th = data.th, r = base("environment", p);
    const days = snaps.reduce((a, s) => a + (s.testDays || 0), 0), down = snaps.reduce((a, s) => a + (s.downtime || 0), 0);
    const req = days * th.hoursPerTestDay, avail = req > 0 ? Math.max(0, 1 - down / req) : null; // availability floors at 0% (excess downtime is warned in K.quality)
    const u = p.units || 1, g = (p.type === "week" ? th.dtWGreen : th.dtMGreen) * u, a = (p.type === "week" ? th.dtWAmber : th.dtMAmber) * u;
    r.autoRag = r.rag = down <= g ? "Green" : down <= a ? "Amber" : "Red";
    r.position = `${pct1S(avail)}`;
    r.metric = { value: avail, text: pct1S(avail), label: "Availability", better: "up", fmt: "pct1" };
    const series = data.snapshots.filter((x) => x.weekEnding <= p.end && x.testDays != null).map((x) => ({ we: x.weekEnding, down: x.downtime || 0, avail: x.testDays > 0 ? Math.max(0, 1 - (x.downtime || 0) / (x.testDays * th.hoursPerTestDay)) : null }));
    r.detail = { days, down, req, avail, greenAt: g, amberAt: a, series, weeks: snaps };
    r.highlights.push(`${N.round1(down)} hours of test environment downtime across ${days} planned test days (${N.round1(req)} required hours) — ${pct1S(avail)} availability.`);
    r.highlights.push(`Downtime thresholds for the ${p.multi ? p.units + " " + p.type + "s" : p.type}: Green ≤ ${g}h, Amber ≤ ${a}h.`);
    if (r.rag !== "Green") r.concern.push(`Downtime of ${N.round1(down)}h exceeds the ${g}h Green threshold.`);
    r.exec = `Test environment availability was ${pct1S(avail)}, with ${N.round1(down)}h of downtime — ${r.rag === "Green" ? "within" : "outside"} the agreed tolerance and ${r.rag === "Green" ? "supporting delivery of planned testing" : "putting test execution at risk"}.`;
    return r;
  }

  function kTsr(data, p, ctx) {
    const hols = holSet(data), th = data.th, asOf = ctx.asOf;
    const rel = data.tsrs.filter((t) => t.status !== "Withdrawn" && t.received <= asOf && (!t.returned || t.returned > asOf || (t.returned >= p.start && t.returned <= asOf)));
    const items = rel.map((t) => {
      const open = !t.returned || t.returned > asOf;
      const wd = Math.max(0, D.networkdays(t.received, open ? asOf : t.returned, hols) - (t.hold || 0));
      return { t, open, wd, over: wd > th.tsrSla };
    });
    const r = base("tsr", p);
    if (data.sheets && data.sheets.tsr === false) {
      r.autoRag = r.rag = "Grey"; r.position = "No TSR sheet"; r.empty = true;
      r.detail = { items: [], recvIn: 0, sla: th.tsrSla };
      r.highlights.push("This workbook has no TSR_Log sheet, so TSR performance cannot be reported."); r.exec = "No TSR data — the workbook has no TSR_Log sheet.";
      return r;
    }
    const recvIn = data.tsrs.filter((t) => t.received >= p.start && t.received <= asOf).length;
    if (!items.length) {
      r.autoRag = r.rag = "Green"; r.position = "No TSRs in period";
      r.detail = { items: [], recvIn, sla: th.tsrSla };
      r.highlights.push("No TSRs required impact assessment during the period."); r.exec = "No service impact attributable to ATS delivery activity.";
      return r;
    }
    const over = items.filter((x) => x.over).length, avg = items.reduce((a, x) => a + x.wd, 0) / items.length;
    r.autoRag = r.rag = over ? "Red" : "Green";
    r.position = over ? `${over} of ${items.length} over ${th.tsrSla}-day SLA` : `${plural(items.length, "TSR")} within SLA`;
    r.metric = { value: avg, text: avg.toFixed(1) + "d", label: "Avg working days", better: "down", fmt: "days" };
    r.detail = { items, over, avg, recvIn, sla: th.tsrSla };
    r.highlights.push(`${plural(items.length, "TSR")} assessed or in progress (${recvIn} received in the period); average ${avg.toFixed(1)} working days against a ${th.tsrSla}-day limit.`);
    items.forEach((x) => r.highlights.push(`${x.t.ref}: ${x.wd} working day${x.wd === 1 ? "" : "s"}${x.open ? " so far (open)" : ""}${x.t.hold ? `, ${x.t.hold} hold day${x.t.hold === 1 ? "" : "s"} excluded` : ""}.`));
    if (over) r.concern.push(`${plural(over, "TSR")} exceeded the ${th.tsrSla} working-day limit: ${items.filter((x) => x.over).map((x) => `${x.t.ref} (${x.wd}d)`).join(", ")}.`);
    r.exec = over ? `${over} TSR(s) breached the ${th.tsrSla}-day assessment limit and need review.` : `All TSRs were assessed within the ${th.tsrSla}-day limit — no service impact attributable to ATS.`;
    return r;
  }

  function kCsat(data, p, ctx) {
    const scored = data.snapshots.filter((s) => s.csat != null && s.weekEnding <= p.end);
    const r = base("csat", p);
    if (!scored.length) {
      r.autoRag = r.rag = "Grey"; r.position = "Not requested"; r.empty = true; r.detail = { scores: [] };
      r.highlights.push("No customer satisfaction score has been requested yet."); r.exec = "No feedback received yet.";
      return r;
    }
    const cur = scored[scored.length - 1], prev = scored.length > 1 ? scored[scored.length - 2] : null, pass = data.th.csatPass;
    const c = cur.csat, pv = prev ? prev.csat : null;
    r.autoRag = r.rag = pv == null ? (c >= pass ? "Green" : "Amber")
      : (c > pv && c >= pass) || (c === pv && c >= pass) ? "Green"
      : (c < pv && c < pass) || (c === pv && c < pass) ? "Red" : "Amber";
    r.position = `${c.toFixed(1)} / 5` + (pv != null ? ` (prev ${pv.toFixed(1)})` : "");
    r.metric = { value: c, text: c.toFixed(1), label: "CSAT score", better: "up", fmt: "num1" };
    r.detail = { cur, prev, pass, scores: scored.map((s) => ({ we: s.weekEnding, score: s.csat, n: s.csatResp })) };
    r.highlights.push(`Current CSAT score ${c.toFixed(1)}/5${cur.csatResp ? ` from ${cur.csatResp} responses` : ""}${pv != null ? `, previous ${pv.toFixed(1)}` : ""}; pass mark ${pass}.`);
    r.exec = `Customer satisfaction is ${c.toFixed(1)}/5 — ${c >= pass ? "above" : "below"} the pass mark${pv != null ? " and " + (c > pv ? "improving" : c < pv ? "declining" : "stable") : ""}.`;
    return r;
  }

  function kResource(data, p, ctx) {
    const s = snapAt(data, p.end);
    if (!s || s.resPlan == null || s.resAct == null) return empty("resource", "No resourcing data"); // a blank Actual is no data, not 0 of plan
    const th = data.th, r = base("resource", p);
    const ratio = s.resPlan > 0 ? s.resAct / s.resPlan : null;
    r.autoRag = r.rag = ratio == null ? "Grey" : ratio >= 1 ? "Green" : ratio >= th.resAmber ? "Amber" : "Red";
    r.position = `${s.resAct} of ${s.resPlan} FTE in place`;
    r.metric = { value: ratio, text: pctS(ratio), label: "Resourced vs plan", better: "up", fmt: "pct" };
    const roster = data.resourcing.filter((x) => x.status !== "Left" && x.status !== "Inactive" && (!x.start || x.start <= p.end) && (!x.end || x.end >= p.end) && x.status !== "Planned");
    const orgs = {}; roster.forEach((x) => { orgs[x.org || "Unassigned"] = (orgs[x.org || "Unassigned"] || 0) + (x.alloc == null ? 1 : x.alloc); });
    r.detail = { asOf: p.end, plan: s.resPlan, act: s.resAct, ratio, roster, orgs, series: data.snapshots.filter((x) => x.weekEnding <= p.end && x.resPlan != null).map((x) => ({ we: x.weekEnding, plan: x.resPlan, act: x.resAct })), planned: data.resourcing.filter((x) => x.status === "Planned") };
    r.highlights.push(`${s.resAct} of ${s.resPlan} planned FTE are in place (${pctS(ratio)}).`);
    if (roster.length) r.highlights.push(`Active team: ${roster.length} roles${data.config.ptm ? `, led by ${data.config.ptm} (Programme Test Manager)` : ""}${data.config.tm ? ` and ${data.config.tm} (Test Manager)` : ""}.`);
    if (ratio != null && ratio < 1) r.concern.push(`${N.round1(s.resPlan - s.resAct)} FTE gap against plan.`);
    r.exec = ratio != null && ratio >= 1 ? "The team is fully resourced against plan, with clear governance and ownership across SIT execution, defect management and stakeholder engagement." : "Resourcing is below plan; backfill is required to protect delivery.";
    return r;
  }

  function kDemand(data, p, ctx) {
    const m0 = D.monthStart(D.monthKey(p.end));
    const rows = data.demand.filter((d) => d.month >= m0 && d.planned != null).slice(0, 6);
    if (!rows.length) return empty("demand", "No forecast data");
    const r = base("demand", p);
    const next3 = rows.slice(0, 3);
    // planned demand with no availability recorded anywhere in the window is no-data (Grey):
    // substituting plan for missing availability would otherwise read Green "Capacity aligned"
    if (next3.every((d) => d.available == null)) {
      const peak0 = rows.reduce((a, d) => (d.planned > a.planned ? d : a), rows[0]);
      r.autoRag = r.rag = "Grey"; r.empty = true;
      r.position = "Availability not recorded";
      r.metric = { value: null, text: "—", label: "Max gap (next 3 months)", better: "down", fmt: "fte" };
      r.detail = { rows: data.demand.filter((d) => d.month >= D.add(m0, -92)), upcoming: rows, maxGap: null, peak: peak0 };
      r.highlights.push(`Resource visibility through ${D.fmtMonth(rows[rows.length - 1].month.slice(0, 7))}; peak planned demand ${peak0.planned} FTE in ${D.fmtMonth(peak0.month.slice(0, 7), false)}.`);
      r.exec = "Planned demand is forecast for the next three months, but available capacity has not been recorded, so the gap against demand cannot be assessed.";
      return r;
    }
    const gap = (d) => (d.planned || 0) - (d.available == null ? d.planned : d.available);
    const maxGap = Math.max(0, ...next3.map(gap));
    r.autoRag = r.rag = maxGap > 1 ? "Red" : maxGap > 0 ? "Amber" : "Green";
    const peak = rows.reduce((a, d) => (d.planned > a.planned ? d : a), rows[0]);
    r.position = maxGap > 0 ? `Gap of ${N.round1(maxGap)} FTE within 3 months` : "Capacity aligned";
    r.metric = { value: maxGap, text: N.round1(maxGap) + " FTE", label: "Max gap (next 3 months)", better: "down", fmt: "fte" };
    r.detail = { rows: data.demand.filter((d) => d.month >= D.add(m0, -92)), upcoming: rows, maxGap, peak };
    r.highlights.push(`Resource visibility through ${D.fmtMonth(rows[rows.length - 1].month.slice(0, 7))}; peak planned demand ${peak.planned} FTE in ${D.fmtMonth(peak.month.slice(0, 7), false)}.`);
    rows.filter((d) => gap(d) > 0).slice(0, 3).forEach((d) => r.concern.push(`${D.fmtMonth(d.month.slice(0, 7), false)}: ${d.planned} FTE needed vs ${d.available} available (gap ${N.round1(gap(d))}).`));
    r.exec = maxGap > 0 ? "Demand is forecast to exceed available capacity; early recruitment/onboarding decisions are needed to avoid slippage." : "Capacity is aligned to the forecast demand pipeline.";
    return r;
  }

  function kCommercial(data, p, ctx) {
    const s = snapAt(data, p.end), budget = data.config.budget;
    if (!s || (s.spend == null && s.forecast == null)) return empty("commercial", "No commercial data");
    const th = data.th, r = base("commercial", p);
    const fc = s.forecast != null ? s.forecast : null;
    let rag = "Grey";
    if (fc != null && budget) rag = fc <= budget ? "Green" : fc <= budget * (1 + th.comAmber) ? "Amber" : "Red";
    r.autoRag = r.rag = rag;
    const spendPct = budget && s.spend != null ? s.spend / budget : null;
    r.position = fc != null && budget ? (fc <= budget ? "On track to budget" : `Forecast ${pct1S(fc / budget - 1)} over budget`) : "Spend recorded";
    r.metric = { value: fc != null && budget ? fc - budget : null, text: fc != null && budget ? N.gbpK(fc - budget) : "—", label: "Forecast vs budget", better: "down", fmt: "gbp" };
    r.detail = { spend: s.spend, forecast: fc, budget, spendPct, series: data.snapshots.filter((x) => x.weekEnding <= p.end && x.spend != null).map((x) => ({ we: x.weekEnding, spend: x.spend, forecast: x.forecast })) };
    r.highlights.push(`${N.gbp(s.spend)} spent to date${spendPct != null ? ` (${pctS(spendPct)} of the ${N.gbp(budget)} budget)` : ""}; forecast at completion ${N.gbp(fc)}.`);
    if (rag === "Amber" || rag === "Red") r.concern.push(`Forecast exceeds budget by ${N.gbp(fc - budget)} (${pct1S(fc / budget - 1)}).`);
    r.exec = rag === "Green"
      ? "Commercials are on track: forecast and delivery commitments remain aligned to budget."
      : fc == null
        ? "Commercials cannot be assessed yet: spend is recorded, but no forecast at completion has been provided to compare with the budget."
        : !budget
          ? "Commercials cannot be assessed yet: a forecast exists, but no budget is set in the Config sheet to compare it with."
          : "The forecast at completion is above budget — a commercial review is recommended.";
    return r;
  }

  function kExecution(data, p, ctx) {
    const rows = latestTopicRows(data, p.end);
    if (!rows.length) return empty("execution", "No execution data");
    const th = data.th, r = base("execution", p);
    const sum = (arr) => ({ planned: arr.reduce((a, x) => a + x.planned, 0), designed: arr.reduce((a, x) => a + x.designed, 0), passed: arr.reduce((a, x) => a + x.passed, 0), failed: arr.reduce((a, x) => a + x.failed, 0), blocked: arr.reduce((a, x) => a + x.blocked, 0) });
    const t = sum(rows); t.executed = t.passed + t.failed;
    const execPct = t.planned ? t.executed / t.planned : null, passRate = t.executed ? t.passed / t.executed : null, blockedShare = t.planned ? t.blocked / t.planned : 0;
    r.autoRag = r.rag = t.executed === 0 && t.blocked === 0 ? "Grey" : blockedShare <= th.exAmber ? "Green" : blockedShare <= th.exRed ? "Amber" : "Red";
    r.position = `${N.int(t.executed)} of ${N.int(t.planned)} executed (${pctS(execPct)})`;
    r.metric = { value: execPct, text: pctS(execPct), label: "Executed", better: "up", fmt: "pct" };
    const weeks = Array.from(new Set(data.topicProgress.filter((x) => x.weekEnding <= p.end).map((x) => x.weekEnding))).sort();
    const series = weeks.map((we) => { const s2 = sum(latestTopicRows(data, we)); s2.executed = s2.passed + s2.failed; s2.we = we; return s2; });
    const prevRows = latestTopicRows(data, ctx.prevEnd); const pt = sum(prevRows); pt.executed = pt.passed + pt.failed;
    r.detail = { total: t, prevTotal: pt, execPct, passRate, blockedShare, rows: rows.sort((a, b) => b.planned - a.planned), series };
    r.highlights.push(`${N.int(t.executed)} of ${N.int(t.planned)} test cases executed (${pctS(execPct)}): ${N.int(t.passed)} passed, ${N.int(t.failed)} failed${passRate != null ? ` (${pctS(passRate)} pass rate)` : ""}; ${N.int(t.blocked)} blocked.`);
    const jira = rows.filter((x) => x.source === "jira"); if (jira.length) r.highlights.push(`Test counts for ${jira.length} topic${jira.length === 1 ? "" : "s"} come from Jira (latest pull for the week ending ${D.fmt(jira.reduce((m, x) => (x.weekEnding > m ? x.weekEnding : m), ""))}).`);
    const d = t.executed - pt.executed; if (d > 0) r.highlights.push(`${N.int(d)} additional test cases executed since the previous period.`);
    if (t.blocked > 0) r.concern.push(`${N.int(t.blocked)} test cases (${pctS(blockedShare)} of plan) are blocked${data.defects.filter((x) => !x.resolved).length ? " by open defects and dependencies" : ""}.`);
    r.exec = `Execution is ${pctS(execPct)} complete with a ${passRate != null ? pctS(passRate) : "—"} pass rate; ${t.blocked ? `${N.int(t.blocked)} blocked test cases are the main drag on progress.` : "no blockers are impacting execution."}`;
    return r;
  }

  function kReadiness(data, p, ctx) {
    const latest = {};
    data.readiness.forEach((x) => { if (x.weekEnding <= p.end && (!latest[x.topic] || x.weekEnding >= latest[x.topic].weekEnding)) latest[x.topic] = x; });
    const rows = Object.values(latest);
    if (!rows.length) return empty("readiness", "No readiness data");
    const r = base("readiness", p);
    r.autoRag = r.rag = R.worst(rows.map((x) => x.overall));
    const nonGreen = rows.filter((x) => x.overall === "Amber" || x.overall === "Red").length;
    r.position = `${rows.length} topics · ${nonGreen} Amber/Red`;
    r.detail = { rows, prev: data.readiness.filter((x) => x.weekEnding < p.start) };
    rows.forEach((x) => r.highlights.push(`${x.topic}: ${x.overall || "n/a"}${x.sitStart ? ` — planned SIT start ${D.fmt(x.sitStart)}` : ""}.`));
    rows.filter((x) => x.roadToGreen).forEach((x) => r.actions.push(`${x.topic}: ${x.roadToGreen}`));
    r.exec = `${nonGreen} of ${rows.length} topics are not yet Green for SIT readiness; the road-to-green actions above are the focus for the coming period.`;
    return r;
  }

  function kRaid(data, p, ctx) {
    const raid = ctx.raid;
    if (!raid || !ATS.raid) return empty("raid", "RAID log not loaded");
    const r = base("raid", p), s = ATS.raid.summary(raid, ctx.asOf, p);
    r.autoRag = r.rag = s.veryHigh ? "Red" : s.high ? "Amber" : "Green";
    r.position = `${s.openRisks} risks · ${s.openIssues} issues · ${s.openDeps} dependencies open`;
    r.metric = { value: s.veryHigh + s.high, text: String(s.veryHigh + s.high), label: "High / Very High items", better: "down", fmt: "int" };
    r.detail = s;
    r.highlights.push(`${s.openRisks} open risks (${s.riskBands.map((b) => b.n + " " + b.label).filter((x, i) => s.riskBands[i].n).join(", ") || "none rated"}); ${s.openIssues} open issues; ${s.openDeps} open dependencies; ${s.unconfirmedAssumptions} unconfirmed assumptions${s.decisionsTotal ? `; ${s.decisionsPending} decision(s) pending` : ""}.`);
    if (s.decisionsInPeriod) r.highlights.push(`${s.decisionsInPeriod} decision(s) taken in the period.`);
    if (s.decisionsPending) r.actions.push(`${s.decisionsPending} decision(s) awaiting approval: ${s.pendingDecisions.slice(0, 2).map((d) => d.id).join(", ")}${s.decisionsPending > 2 ? "…" : ""}.`);
    if (s.newInPeriod) r.highlights.push(`${s.newInPeriod} RAID item(s) logged and ${s.closedInPeriod} closed/resolved in the period.`);
    if (s.high || s.veryHigh) r.concern.push(`${s.veryHigh + s.high} open risk/issue item(s) rated High or Very High need daily/immediate attention.`);
    r.exec = r.rag === "Green" ? "No High or Very High rated risks or issues are open; the RAID log is under control." : "High-rated risks/issues are open and require active management.";
    return r;
  }

  const FN = { coverage: kCoverage, leakage: kLeakage, dde: kDde, aging: kAging, automation: kAutomation, milestones: kMilestones, environment: kEnvironment, tsr: kTsr, csat: kCsat, resource: kResource, demand: kDemand, commercial: kCommercial, execution: kExecution, readiness: kReadiness, raid: kRaid };

  // ============================================================
  // Commentary merge (manual text from Excel beats auto-draft)
  // ============================================================
  function lines(s) { return String(s || "").split(/\r?\n/).map((x) => x.replace(/^[\s•\-–*]+/, "").trim()).filter(Boolean); }
  function manualFor(data, kpiName, p) {
    const key = N.norm(kpiName);
    let best = null;
    data.commentary.forEach((c) => { if (N.norm(c.kpi) === key && c.weekEnding >= p.start && c.weekEnding <= p.end && (!best || c.weekEnding >= best.weekEnding)) best = c; });
    return best;
  }
  K.manualFor = manualFor;

  // every Commentary row of this KPI inside the period, oldest first (several weeks ticked = several rows)
  function manualRows(data, kpiName, p) {
    const key = N.norm(kpiName);
    return data.commentary.filter((c) => N.norm(c.kpi) === key && c.weekEnding >= p.start && c.weekEnding <= p.end).sort((a, b) => (a.weekEnding < b.weekEnding ? -1 : a.weekEnding > b.weekEnding ? 1 : a.row - b.row));
  }
  // the points typed on the Updates sheet for this KPI in the period, oldest first
  K.updatesFor = function (data, kpiName, p) {
    const key = N.norm(kpiName);
    return (data.updates || []).filter((u) => N.norm(u.kpi) === key && u.weekEnding >= p.start && u.weekEnding <= p.end).sort((a, b) => (a.weekEnding < b.weekEnding ? -1 : a.weekEnding > b.weekEnding ? 1 : a.row - b.row));
  };
  const uniqLines = (rows, f) => { const seen = new Set(), out = []; rows.forEach((c) => lines(c[f]).forEach((l) => { if (!seen.has(l)) { seen.add(l); out.push(l); } })); return out; };

  function applyManual(res, data, p) {
    res.src = { highlights: "auto", concern: "auto", actions: "auto", exec: "auto", goToGreen: "auto" };
    res.goToGreen = [];
    res.updates = K.updatesFor(data, res.name, p);
    const c = manualFor(data, res.name, p);
    if (!c) return res;
    res.manual = c;
    const all = p.multi ? manualRows(data, res.name, p) : [c];             // several weeks: every week's points, joined
    if (all.some((x) => x.highlights)) { res.highlights = uniqLines(all, "highlights"); res.src.highlights = "excel"; }
    if (all.some((x) => x.concern)) { res.concern = uniqLines(all, "concern"); res.src.concern = "excel"; }
    if (all.some((x) => x.actions)) { res.actions = uniqLines(all, "actions"); res.src.actions = "excel"; }
    if (all.some((x) => x.goToGreen)) { res.goToGreen = uniqLines(all, "goToGreen"); res.src.goToGreen = "excel"; }
    if (c.exec) { res.exec = p.multi ? all.filter((x) => x.exec).map((x) => x.exec).join("\n\n") : c.exec; res.src.exec = "excel"; }
    if (c.ragOverride) { res.ragOverridden = res.rag !== c.ragOverride; res.rag = c.ragOverride; }
    if (c.positionOverride) { res.position = c.positionOverride; res.positionOverridden = true; }
    return res;
  }

  // ============================================================
  // computeAll
  // ============================================================
  K.computeAll = function (data, period, ext) {
    ext = ext || {};
    const today = ext.today || D.todayIso();
    const asOf = D.minIso(period.end, today);
    const prevP = K.prevPeriod(period);
    const ctx = { asOf, prevEnd: prevP.end, raid: ext.raid || null, today };
    const items = [], byKey = {};
    K.KPI_META.forEach((m) => {
      let res;
      try { res = FN[m.key](data, period, ctx); } catch (e) { console.error("KPI failed", m.key, e); res = empty(m.key, "Error computing"); res.errored = true; }
      applyManual(res, data, period);
      items.push(res); byKey[m.key] = res;
    });
    const sc = items.filter((x) => !K.metaByKey[x.key].extra);
    // a scorecard KPI that failed to compute must not let the overall stay Green:
    // floor the computed (and declared) overall at Amber. Only a manual Overall override wins over the floor.
    const errored = sc.filter((x) => x.errored).map((x) => x.key);
    const computed = errored.length ? R.worst([R.worst(sc.map((x) => x.rag)), "Amber"]) : R.worst(sc.map((x) => x.rag));
    const snap = snapAt(data, period.end);
    const declared = snap && snap.rag ? snap.rag : "";
    const ov = manualFor(data, "Overall", period);
    const rag = (ov && ov.ragOverride) || (errored.length ? R.worst([declared || computed, "Amber"]) : declared || computed);
    const ovGtg = period.multi ? uniqLines(manualRows(data, "Overall", period), "goToGreen") : ov ? lines(ov.goToGreen) : [];
    const out = { period, prevPeriod: prevP, asOf, items, byKey, scorecard: sc, overall: { att: [].concat((snap && snap.att) || [], (ov && ov.att) || []), rag, computed, declared: (ov && ov.ragOverride) || declared, summary: (ov && ov.exec) || (snap && snap.summary) || "", manual: ov, goToGreen: ovGtg, snapWeek: snap ? snap.weekEnding : null, errored } };
    if (ext.withPrev !== false) {
      const prevOut = K.computeAll(data, prevP, Object.assign({}, ext, { withPrev: false }));
      out.prev = prevOut;
      items.forEach((it) => { it.prev = prevOut.byKey[it.key]; });
    }
    return out;
  };

  // ============================================================
  // Weekly series for trend sparklines
  // ============================================================
  K.weeklySeries = function (data, endWe, n, ext) {
    const weeks = K.weeks(data).filter((w) => w <= endWe).slice(-n);
    return weeks.map((we) => {
      const p = K.weekPeriod(we);
      const res = K.computeAll(data, p, Object.assign({}, ext, { withPrev: false }));
      return { we, res };
    });
  };

  // ============================================================
  // Data-quality checks (accuracy matters — fines!)
  // ============================================================
  // Which period to open by default: the latest one that has actually started (rows pre-filled for future Fridays
  // are ignored), and for months, step back one when the latest month has fewer than 3 weeks of data.
  // list = ascending period keys; snapLists = one snapshots array per portfolio. Falls back to the plain latest.
  K.defaultKey = function (list, kind, snapLists) {
    if (!list.length) return null;
    const today = D.todayIso(), past = (s) => s.weekEnding <= today;
    const wks = [].concat.apply([], snapLists.map((a) => a.filter(past).map((s) => s.weekEnding)));
    if (!wks.length) return list[list.length - 1];
    if (kind !== "month") { const c = list.filter((k) => k <= today); return c.length ? c[c.length - 1] : list[list.length - 1]; }
    const months = Array.from(new Set(wks.map((w) => w.slice(0, 7)))).sort();
    const cand = list.filter((k) => months.includes(k)); if (!cand.length) return list[list.length - 1];
    let key = cand[cand.length - 1];
    if (cand.length > 1) { const n = snapLists.reduce((m, a) => Math.max(m, a.filter((s) => past(s) && s.weekEnding.slice(0, 7) === key).length), 0); if (n < 3) key = cand[cand.length - 2]; }
    return key;
  };

  K.quality = function (data, today) {
    today = today || D.todayIso();
    const w = (data.warnings || []).slice();
    data.defects.forEach((d) => {
      if (d.foundIn === "Production" && !K.isExcluded(d) && !K.PRIORITIES.includes(d.priority)) w.push({ sheet: "Defect_Log", msg: `${d.id}: Priority ${d.priority ? `"${d.priority}"` : "is blank"} — not a recognised P1/P2/P3 value, so this production defect is unbanded in Production Defect Leakage for the quarter it was raised in (which cannot show Green while it is unbanded).` });
      if ((d.status === "Closed" || d.status === "Resolved") && !d.resolved) w.push({ sheet: "Defect_Log", msg: `${d.id} is ${d.status} but has no Resolved Date — aging cannot be measured.` });
      if (d.resolved && d.resolved < d.raised) w.push({ sheet: "Defect_Log", msg: `${d.id}: Resolved Date is before Raised Date.` });
      if (d.resolved && (d.status === "Open" || d.status === "Re-Open" || d.status === "In Progress")) w.push({ sheet: "Defect_Log", msg: `${d.id} has a Resolved Date but status is ${d.status}.` });
    });
    data.tsrs.forEach((t) => {
      if (t.returned && t.returned < t.received) w.push({ sheet: "TSR_Log", msg: `${t.ref}: Returned Date is before Received Date.` });
      if (t.returned && t.status === "Open") w.push({ sheet: "TSR_Log", msg: `${t.ref} has a Returned Date but status is Open.` });
      if (t.status === "Returned" && !t.returned) w.push({ sheet: "TSR_Log", msg: `${t.ref} has status Returned but no Returned Date — it still counts as open and keeps ageing against the SLA.` });
    });
    data.snapshots.forEach((s) => {
      ["high", "med", "low"].forEach((l) => { if (s[l + "Cov"] != null && s[l + "Reqs"] != null && s[l + "Cov"] > s[l + "Reqs"]) w.push({ sheet: "Weekly_Snapshot", msg: `W/E ${s.weekEnding}: ${l} risk covered requirements exceed total requirements.` }); });
      if (s.tdDone != null && s.tdTotal != null && s.tdDone > s.tdTotal) w.push({ sheet: "Weekly_Snapshot", msg: `W/E ${s.weekEnding}: automated test-data setups exceed automatable.` });
      if (s.tcDone != null && s.tcTotal != null && s.tcDone > s.tcTotal) w.push({ sheet: "Weekly_Snapshot", msg: `W/E ${s.weekEnding}: automated test cases exceed total test cases.` });
      if (s.testDays != null && s.downtime != null && data.th && s.downtime > s.testDays * data.th.hoursPerTestDay) w.push({ sheet: "Weekly_Snapshot", msg: `W/E ${s.weekEnding}: downtime (${N.round1(s.downtime)}h) exceeds the planned test time (${s.testDays} test days × ${data.th.hoursPerTestDay}h = ${N.round1(s.testDays * data.th.hoursPerTestDay)}h) — availability is shown as 0%.` });
      if (D.dow(s.weekEnding) !== 5) w.push({ sheet: "Weekly_Snapshot", msg: `W/E ${s.weekEnding} is not a Friday.` });
      if (s.weekEnding > D.todayIso()) w.push({ sheet: "Weekly_Snapshot", msg: `W/E ${s.weekEnding} is in the future — it looks pre-filled. Reports open on the latest week that has already started, but this row still counts if you select it.` });
    });
    const last = data.snapshots[data.snapshots.length - 1]; // staleness is judged against the real clock
    if (last) { const age = D.diff(last.weekEnding, D.todayIso()); if (age > 9) w.push({ sheet: "Weekly_Snapshot", msg: `Latest weekly snapshot is ${age} days old (W/E ${last.weekEnding}) — add this week's row.` }); }
    data.milestones.forEach((m) => { if (m.completed && m.completed < D.add(m.due, -365)) w.push({ sheet: "Milestones", msg: `${m.name}: completed date looks wrong.` }); });
    // Duplicated IDs: every parsed row counts, so a repeated Defect ID / TSR Ref silently
    // double-counts until the sheet is fixed. One warning per duplicated ID, naming the rows.
    const dupIds = (rows, keyOf, sheet, label) => {
      const groups = new Map();
      rows.forEach((r) => { const k = keyOf(r); if (!k) return; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(r.row); });
      groups.forEach((rowsN, k) => { if (rowsN.length > 1) w.push({ sheet, msg: `${label} "${k}" appears ${rowsN.length} times (rows ${rowsN.join(", ")}) — all rows are counted, so it is counted more than once; delete the duplicate.` }); });
    };
    dupIds(data.defects, (d) => d.id, "Defect_Log", "Defect ID");
    dupIds(data.tsrs, (t) => t.ref, "TSR_Log", "TSR Ref");
    // Duplicate topic-week rows: the consumer keeps only the later row per (week, topic).
    const twGroups = new Map();
    data.topicProgress.forEach((r) => { const k = r.weekEnding + "|" + r.topic; if (!twGroups.has(k)) twGroups.set(k, []); twGroups.get(k).push(r); });
    twGroups.forEach((rowsN) => { if (rowsN.length > 1) w.push({ sheet: "Topic_Progress", msg: `Topic "${rowsN[0].topic}" has ${rowsN.length} rows for W/E ${rowsN[0].weekEnding} (rows ${rowsN.map((r) => r.row).join(", ")}) — only the later row is counted; delete the duplicate.` }); });
    // Statuses the normalisers did not recognise pass through as typed and count as open /
    // live / active without anyone noticing. One warning per distinct value per sheet.
    const KNOWN_STATUS = {
      Defect_Log: ["Rejected", "Cancelled", "Closed", "Resolved", "Re-Open", "In Progress", "Deferred", "Open"],
      TSR_Log: ["Open", "Withdrawn", "Returned", "Closed", "In Progress"],
      Resourcing: ["Active", "Left", "Inactive", "Planned"],
    };
    const unknownStatus = (rows, sheet, label, consequence) => {
      const counts = new Map();
      rows.forEach((r) => { if (!KNOWN_STATUS[sheet].includes(r.status)) counts.set(r.status, (counts.get(r.status) || 0) + 1); });
      counts.forEach((n, s) => {
        if (s === "") w.push({ sheet, msg: `Status is blank on ${plural(n, label)} — ${n === 1 ? "it counts" : "they count"} as ${consequence}.` });
        else w.push({ sheet, msg: `Status "${s}" is not a recognised ${label} status (${plural(n, "row")}) — ${n === 1 ? "it counts" : "they count"} as ${consequence}.` });
      });
    };
    unknownStatus(data.defects, "Defect_Log", "defect", "open");
    unknownStatus(data.tsrs, "TSR_Log", "TSR", "live");
    unknownStatus(data.resourcing, "Resourcing", "resourcing", "active");
    return w;
  };

  // ============================================================
  // Go to Green helpers (shared by pages, checks and exports)
  // ============================================================
  const RAG_RANK = { Grey: 0, Green: 1, Amber: 2, Red: 3 };
  // a status "worsened" only when it moved to a worse band than the previous period;
  // moves to/from Grey are not changes (no data is not a change) — the scorecard's rule
  K.worsened = function (rag, prevRag) {
    if (!prevRag || rag === "Grey" || prevRag === "Grey") return false;
    return RAG_RANK[rag] > RAG_RANK[prevRag];
  };
  // every Amber/Red KPI (plus the Overall) with no Go to Green plan recorded — the
  // Data Quality page turns each of these into a warning
  K.goToGreenGaps = function (all) {
    const gaps = [];
    (all.items || []).forEach((it) => { if ((it.rag === "Amber" || it.rag === "Red") && !(it.goToGreen && it.goToGreen.length)) gaps.push({ name: it.name, rag: it.rag }); });
    const ov = all.overall;
    if (ov && (ov.rag === "Amber" || ov.rag === "Red") && !(ov.goToGreen && ov.goToGreen.length)) gaps.push({ name: "Overall", rag: ov.rag });
    return gaps;
  };

  // ============================================================
  // Narrative helpers shared by pages
  // ============================================================
  K.delta = function (res) {
    if (!res.prev || !res.metric || !res.prev.metric || res.metric.value == null || res.prev.metric.value == null) return null;
    const diff = res.metric.value - res.prev.metric.value;
    const f = res.metric.fmt;
    const mag = f === "pct" || f === "pct1" ? Math.abs(diff * 100).toFixed(1) + " pts" : f === "gbp" ? N.gbpK(Math.abs(diff)) : f === "days" ? Math.abs(diff).toFixed(1) + "d" : f === "num1" ? Math.abs(diff).toFixed(1) : f === "fte" ? Math.abs(diff).toFixed(1) + " FTE" : String(Math.abs(Math.round(diff * 10) / 10));
    if (Math.abs(diff) < 1e-9) return { dir: 0, text: "no change", good: null };
    const up = diff > 0;
    const better = res.metric.better;
    const good = better == null ? null : better === "up" ? up : !up;
    return { dir: up ? 1 : -1, text: (up ? "▲ " : "▼ ") + mag, good };
  };
})();
