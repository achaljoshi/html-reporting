#!/usr/bin/env node
/* Adds FICTIONAL demo content to the sample weekly workbooks so every feature has something to show:
     - an "Updates" sheet (the points that appear in the Updates section of Test Execution Progress and other KPI pages)
     - several organisations on the Resourcing roster (so the Resource filters have values) and, for one portfolio, a roster longer than 14
     - notes with line breaks (Alt+Enter) on Readiness
   It edits the .xlsx package in place (XML level), so the cached formula values, validations and the pictures / emails embedded by
   tools/build_sample_attachments.js all stay exactly as they are. Safe to re-run: workbooks that already have an Updates sheet are skipped.
   usage: node tools/build_sample_demo_cells.js */
"use strict";
const fs = require("fs"), path = require("path");
const root = path.resolve(__dirname, "..");
global.window = global;
global.XLSX = require(path.join(root, "assets/lib/xlsx.full.min.js"));
["core.js", "kpi-data.js"].forEach((f) => require(path.join(root, "assets/js", f)));
const { readZip, writeZip } = require("./xlsx_embed.js");
const ATS = global.ATS, K = ATS.kpi;
const DIR = path.join(root, "samples", "ATS_Program_SAMPLE");

const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const serial = (iso) => Math.round((Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) - Date.UTC(1899, 11, 30)) / 86400000);
const istr = (ref, s, text) => `<c r="${ref}"${s != null ? ` s="${s}"` : ""} t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`;
const num = (ref, s, v) => `<c r="${ref}"${s != null ? ` s="${s}"` : ""}><v>${v}</v></c>`;

// replace one cell (keeping its style); the cell must already exist in the row (the templates pre-format rows 6..305)
function setCell(xml, ref, kind, value) {
  const re = new RegExp(`<c r="${ref}"([^>]*?)(/>|>[\\s\\S]*?</c>)`);
  const m = xml.match(re);
  if (!m) throw new Error("cell " + ref + " not found");
  const s = (m[1].match(/\bs="(\d+)"/) || [])[1];
  return xml.replace(re, kind === "num" ? num(ref, s, value) : istr(ref, s, value));
}
function sheetPart(files, name) {
  const wb = files["xl/workbook.xml"].toString(), rels = files["xl/_rels/workbook.xml.rels"].toString();
  const rid = (wb.match(new RegExp(`<sheet name="${name}"[^>]*r:id="([^"]+)"`)) || [])[1];
  const target = rid && (rels.match(new RegExp(`Id="${rid}"[^>]*Target="([^"]+)"`)) || rels.match(new RegExp(`Target="([^"]+)"[^>]*Id="${rid}"`)) || [])[1];
  if (!target) throw new Error("sheet " + name + " not found");
  return "xl/" + target.replace(/^\/?(xl\/)?/, "");
}

const ORGS = ["Delivery Partner", "Northwind Consulting", "Contoso Testing Services"];
const EXTRA_ROLES = [["Performance Test Analyst", 1, "2026-08-03", "Active"], ["Test Data Analyst", 0.5, "2026-08-17", "Active"], ["Environment Coordinator", 1, "2026-09-07", "Active"], ["Automation Engineer", 1, "2026-10-19", "Planned"]];
const ready = {
  notes: ["Waiting on UAT sign-off.\nOwner: Test Manager\nRevisit at the Friday stand-up.", "No change this week.\nData load rescheduled to Tuesday."],
  resources: "Two analysts start Monday\nOne contractor extended to December",
};

function updatesRows(weeks, topic) {
  const [w1, w2, w3, w4] = weeks.slice(-4);
  return [
    [w1, "Test Execution Progress", `SIT cycle started on schedule for ${topic}.\nEnvironment refresh completed on Tuesday.`, "Test Manager"],
    [w2, "Test Execution Progress", "Regression pack agreed with the business; execution starts next week.", "Test Lead"],
    [w2, "Test Execution Progress", "Two blocked scripts waiting for the data load.", "Test Analyst"],
    [w3, "Test Execution Progress", "Daily defect triage now runs at 10:00 with the delivery partner.", "Test Manager"],
    [w3, "Defect Aging", "All P1 defects now have a fix date agreed.", "Defect Manager"],
    [w4, "Test Execution Progress", "Nightly automation pack is running; first full pass expected Monday.\nPayments scenarios still blocked.", "Test Lead"],
    [w4, "Test Execution Progress", "Weekend execution window approved for the final regression cycle.", "Test Manager"],
  ];
}

function addStyles(files) {
  let st = files["xl/styles.xml"].toString();
  const bump = (tag, add) => { const m = st.match(new RegExp(`<${tag} count="(\\d+)"`)); const n = +m[1]; st = st.replace(m[0], `<${tag} count="${n + add.length}"`); st = st.replace(`</${tag}>`, add.join("") + `</${tag}>`); return n; };
  const font = bump("fonts", ['<font><b val="true"/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Calibri"/></font>', '<font><b val="true"/><sz val="14"/><color rgb="FF1B2A4A"/><name val="Calibri"/></font>']);
  const fill = bump("fills", ['<fill><patternFill patternType="solid"><fgColor rgb="FF1B2A4A"/><bgColor indexed="64"/></patternFill></fill>']);
  const x0 = bump("cellXfs", [
    `<xf numFmtId="0" fontId="${font}" fillId="${fill}" borderId="0" xfId="0" applyFont="true" applyFill="true" applyAlignment="true"><alignment vertical="center" wrapText="true"/></xf>`,
    `<xf numFmtId="0" fontId="${font + 1}" fillId="0" borderId="0" xfId="0" applyFont="true"/>`,
    `<xf numFmtId="15" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="true" applyAlignment="true"><alignment vertical="top"/></xf>`,
    `<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0" applyAlignment="true"><alignment vertical="top" wrapText="true"/></xf>`,
  ]);
  files["xl/styles.xml"] = Buffer.from(st);
  return { head: x0, title: x0 + 1, date: x0 + 2, body: x0 + 3 };
}

function addUpdatesSheet(files, rows) {
  const S = addStyles(files);
  const nums = Object.keys(files).map((k) => (k.match(/^xl\/worksheets\/sheet(\d+)\.xml$/) || [])[1]).filter(Boolean).map(Number), n = Math.max.apply(null, nums) + 1;
  const part = `xl/worksheets/sheet${n}.xml`;
  const head = ["Week Ending", "KPI", "Update", "Owner", "Notes"];
  const data = rows.map((r, i) => `<row r="${6 + i}">${num("A" + (6 + i), S.date, serial(r[0]))}${istr("B" + (6 + i), S.body, r[1])}${istr("C" + (6 + i), S.body, r[2])}${istr("D" + (6 + i), S.body, r[3])}</row>`).join("");
  const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><tabColor rgb="FF2E5E8C"/></sheetPr><dimension ref="A1:E${5 + rows.length}"/><sheetViews><sheetView workbookViewId="0" zoomScale="90"><pane xSplit="2" ySplit="5" topLeftCell="C6" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/><cols><col min="1" max="1" width="13" customWidth="1"/><col min="2" max="2" width="28" customWidth="1"/><col min="3" max="3" width="80" customWidth="1"/><col min="4" max="4" width="22" customWidth="1"/><col min="5" max="5" width="30" customWidth="1"/></cols><sheetData>`
    + `<row r="1">${istr("A1", S.title, "Updates")}</row>`
    + `<row r="2">${istr("A2", null, "Free-form points per KPI per week. Each row shows as one bullet in the Updates section of that KPI's page (Test Execution Progress has one).")}</row>`
    + `<row r="3">${istr("A3", null, "HOW TO FILL: add one row per point: Week Ending (a Friday), KPI from the dropdown, then the Update text. Use Alt+Enter for line breaks inside a point. Weekly and monthly views show every point whose week falls in the selected period(s).")}</row>`
    + `<row r="5" ht="22" customHeight="1">${head.map((h, i) => istr("ABCDE"[i] + "5", S.head, h)).join("")}</row>${data}</sheetData>`
    + `<dataValidations count="1"><dataValidation type="list" allowBlank="1" showErrorMessage="1" sqref="B6:B305"><formula1>Lists!$M$2:$M$40</formula1></dataValidation></dataValidations><pageMargins left="0.75" right="0.75" top="1" bottom="1" header="0.5" footer="0.5"/></worksheet>`;
  files[part] = Buffer.from(xml);
  // register it at the END of the workbook (other sheets keep their position, so the defined names that point at them stay valid)
  let wb = files["xl/workbook.xml"].toString(), rels = files["xl/_rels/workbook.xml.rels"].toString(), ct = files["[Content_Types].xml"].toString();
  const rid = "rId" + (Math.max.apply(null, (rels.match(/Id="rId(\d+)"/g) || []).map((x) => +x.match(/\d+/)[0])) + 1);
  const sheetId = Math.max.apply(null, (wb.match(/sheetId="(\d+)"/g) || []).map((x) => +x.match(/\d+/)[0])) + 1;
  wb = wb.replace("</sheets>", `<sheet name="Updates" sheetId="${sheetId}" state="visible" r:id="${rid}"/></sheets>`);
  rels = rels.replace("</Relationships>", `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${n}.xml"/></Relationships>`);
  ct = ct.replace("</Types>", `<Override PartName="/${part}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
  files["xl/workbook.xml"] = Buffer.from(wb); files["xl/_rels/workbook.xml.rels"] = Buffer.from(rels); files["[Content_Types].xml"] = Buffer.from(ct);
}

fs.readdirSync(DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).forEach((d) => {
  const file = path.join(DIR, d.name, "ATS_Weekly_Data.xlsx");
  if (!fs.existsSync(file)) return;
  const bytes = fs.readFileSync(file), files = readZip(bytes);
  if (/<sheet name="Updates"/.test(files["xl/workbook.xml"].toString())) { console.log("skip (already has Updates):", d.name); return; }
  const data = K.parse(XLSX.read(new Uint8Array(bytes), { type: "array", cellDates: true }));
  const weeks = K.weeks(data), last = weeks[weeks.length - 1];

  // Resourcing: several organisations; Customs Declaration Service also gets a longer roster (more than 14 people)
  const resPart = sheetPart(files, "Resourcing");
  let rx = files[resPart].toString();
  const rows = data.resourcing.slice();
  rows.forEach((r, i) => { rx = setCell(rx, "C" + r.row, "str", ORGS[i % ORGS.length]); });
  if (d.name === "Customs Declaration Service") {
    EXTRA_ROLES.forEach((e, i) => {
      const r = 6 + rows.length + i;
      rx = setCell(rx, "A" + r, "str", e[0]); rx = setCell(rx, "B" + r, "str", "TBC"); rx = setCell(rx, "C" + r, "str", ORGS[(rows.length + i) % ORGS.length]);
      rx = setCell(rx, "D" + r, "num", e[1]); rx = setCell(rx, "E" + r, "num", serial(e[2])); rx = setCell(rx, "G" + r, "str", e[3]); rx = setCell(rx, "H" + r, "str", "Added for the sample: a roster longer than 14.");
    });
  }
  files[resPart] = Buffer.from(rx);

  // Readiness: notes with line breaks on the latest week's rows
  const rdPart = sheetPart(files, "Readiness");
  let dx = files[rdPart].toString(), k = 0;
  data.readiness.filter((r) => r.weekEnding === last).forEach((r) => {
    dx = setCell(dx, "R" + r.row, "str", ready.notes[k % ready.notes.length]);
    if (k === 0) dx = setCell(dx, "J" + r.row, "str", ready.resources);
    k++;
  });
  files[rdPart] = Buffer.from(dx);

  addUpdatesSheet(files, updatesRows(weeks, d.name));
  fs.writeFileSync(file, writeZip(files));
  console.log("updated", d.name, "·", rows.length + (d.name === "Customs Declaration Service" ? EXTRA_ROLES.length : 0), "roster rows ·", k, "readiness notes ·", 7, "updates");
});
