import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sheetScript } from '../src/sheet-script.js';

/** Just enough of the Google Sheets API to run the pasted script. */
function fakeBook(tabs) {
  const isFormula = (value) => String(value ?? '').startsWith('=');
  const sheet = (grid) => ({
    getLastRow: () => grid.length,
    getMaxRows: () => grid.length,
    insertRowsAfter: () => grid.push([]),
    getRange: (row, col, rows = 1, cols = 1) => {
      const each = (fn) => Array.from({ length: rows }, (_, i) => Array.from({ length: cols }, (__, j) => fn(row - 1 + i, col - 1 + j, i, j)));
      return {
        // A formula shows its result, which is empty on a row without data.
        getDisplayValues: () => each((y, x) => (isFormula(grid[y]?.[x]) ? '' : String(grid[y]?.[x] ?? ''))),
        getFormulas: () => each((y, x) => (isFormula(grid[y]?.[x]) ? grid[y][x] : '')),
        setValues: (values) => each((y, x, i, j) => (grid[y][x] = values[i][j])),
        setNumberFormat: () => {},
      };
    },
  });
  return { getSheetByName: (name) => tabs[name] && sheet(tabs[name]) };
}

test('the pasted script fills the sheet without touching other rows', () => {
  const prints = [['Titlu pagină'], ['', 'Cod Serie'], ['', 'MANUAL', 'a mea'], ['', ''], []];
  const photos = [['', 'Cod Fotografie']];
  prints[3][15] = '=LINK'; // the sheet's own verification link, on an empty row
  const book = fakeBook({ 'Registru Ediții': prints, 'Catalog Fotografii': photos });
  const doPost = new Function('SpreadsheetApp', 'LockService', 'ContentService', `${sheetScript('secret')}; return doPost;`)(
    { getActiveSpreadsheet: () => book },
    { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    { MimeType: {}, createTextOutput: (text) => ({ setMimeType: () => JSON.parse(text) }) },
  );
  const send = (body) => doPost({ postData: { contents: JSON.stringify({ key: 'secret', removed: [], photos: [], prints: [], ...body }) } });
  const row = (serial, title) => [serial, '001', title, ...Array(13).fill('')];

  assert.deepEqual(send({ key: 'wrong', prints: [row('A', 'x')] }), { ok: false, error: 'key' });
  assert.deepEqual(send({ prints: [row('A', '=1+1'), row('B', 'doi')], photos: [['001', 'Pod', ...Array(9).fill('')]] }), { ok: true });
  assert.deepEqual(send({ prints: [row('A', 'nou')] }), { ok: true });
  assert.deepEqual(prints.slice(2).map((r) => [r[1], r[3]]).filter(([key]) => key), [['MANUAL', undefined], ['A', 'nou'], ['B', 'doi']]);
  assert.equal(prints[2][2], 'a mea');
  assert.equal(photos[1][2], 'Pod');
  assert.equal(prints[3][15], '=LINK');
  send({ removed: ['A'] });
  assert.ok(!prints.some((r) => r[1] === 'A'));
  assert.equal(prints[3][15], '=LINK');
});
