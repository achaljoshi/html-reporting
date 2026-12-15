'use strict';
// Readiness sheet: the general Notes column is read, and Alt+Enter line breaks inside any cell survive.
const test = require('node:test');
const assert = require('node:assert/strict');
const { ATS, XLSX, kpiSamples, readWb } = require('../helpers/app');

const K = ATS.kpi;
const cellAt = (ws, header, row) => {
  const range = XLSX.utils.decode_range(ws['!ref']);
  for (let r = range.s.r; r <= range.e.r; r++) for (let c = range.s.c; c <= range.e.c; c++) {
    const v = ws[XLSX.utils.encode_cell({ r, c })]; if (v && String(v.v).trim() === header) return { r, c };
  }
  return null;
};

test('Readiness: Notes column is parsed and cell line breaks are kept', () => {
  const wb = readWb(kpiSamples().find((x) => x.folder === 'PAYE').file), ws = wb.Sheets.Readiness;
  const head = cellAt(ws, 'Week Ending'), notes = cellAt(ws, 'Notes'), res = cellAt(ws, 'Resources – Note'), road = cellAt(ws, 'Road to Green');
  assert.ok(head && notes && res && road, 'sample has the Readiness columns');
  const put = (c, v) => { ws[XLSX.utils.encode_cell({ r: head.r + 1, c })] = { t: 's', v }; };
  put(notes.c, 'First line\nSecond line\n\nAfter a blank line'); put(res.c, 'Two analysts\nstart Monday'); put(road.c, 'Step 1\nStep 2');
  const data = K.parse(wb), row = data.readiness[0];
  assert.equal(row.notes, 'First line\nSecond line\n\nAfter a blank line');
  assert.equal(row.areas.resources.note, 'Two analysts\nstart Monday');
  assert.equal(row.roadToGreen, 'Step 1\nStep 2');
});
