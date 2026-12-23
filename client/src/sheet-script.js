// The script the user pastes into the Google Sheet (Extensions > Apps Script).
// It only writes rows of the two data tabs, matched by serial or photo code; other rows are left alone.
const SCRIPT = `const REGISTRU_KEY = '__KEY__';

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    const data = JSON.parse(e.postData.contents);
    if (data.key !== REGISTRU_KEY) return registruReply({ ok: false, error: 'key' });
    const book = SpreadsheetApp.getActiveSpreadsheet();
    registruWrite(book, 'Registru Ediții', 'Cod Serie', 16, data.prints, data.removed, [0, 1, 5, 6, 11, 13]);
    registruWrite(book, 'Catalog Fotografii', 'Cod Fotografie', 11, data.photos, [], [0]);
    return registruReply({ ok: true });
  } catch (error) {
    return registruReply({ ok: false, error: String(error.message || error) });
  } finally {
    lock.releaseLock();
  }
}

function registruReply(value) {
  return ContentService.createTextOutput(JSON.stringify(value)).setMimeType(ContentService.MimeType.JSON);
}

// Data starts under the header cell in column B. A row is found by its column B value.
function registruWrite(book, tab, header, width, rows, removed, asText) {
  const sheet = book.getSheetByName(tab);
  if (!sheet) throw new Error('Lipsește tabul: ' + tab);
  const used = sheet.getRange(1, 2, Math.max(sheet.getLastRow(), 1), width);
  const values = used.getDisplayValues();
  // Read once, before any write: reading between writes makes a long send very slow.
  const own = used.getFormulas();
  const head = values.findIndex(function (row) { return row[0].trim() === header; });
  if (head < 0) throw new Error('Lipsește capul de tabel "' + header + '" în ' + tab);

  const found = {};
  const free = [];
  for (let i = head + 1; i < values.length; i++) {
    const key = values[i][0].trim();
    if (key) found[key] = i + 1;
    else if (values[i].join('') === '') free.push(i + 1);
  }
  let end = values.length;

  // Cells that hold a formula of the sheet's own (the verification link) keep it.
  function put(at, row) {
    const range = sheet.getRange(at, 2, 1, width);
    const formulas = own[at - 1] || [];
    asText.forEach(function (i) { if (!formulas[i]) sheet.getRange(at, 2 + i).setNumberFormat('@'); });
    range.setValues([row.map(function (v, i) {
      if (formulas[i]) return formulas[i];
      // Typed text must never run as a formula.
      return typeof v === 'string' && /^[=+@-]/.test(v) ? "'" + v : v;
    })]);
  }

  removed.forEach(function (key) {
    if (found[key]) put(found[key], Array(width).fill(''));
  });
  rows.forEach(function (row) {
    let at = found[row[0]] || free.shift();
    if (!at) {
      at = ++end;
      if (at > sheet.getMaxRows()) sheet.insertRowsAfter(sheet.getMaxRows(), 1);
    }
    put(at, row);
  });
}
`;

export const sheetScript = (key) => SCRIPT.replace('__KEY__', key);
