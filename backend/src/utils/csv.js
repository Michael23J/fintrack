// Builds CSV text (RFC 4180: comma-separated, CRLF line endings, fields with commas,
// quotes or line breaks wrapped in double quotes, inner quotes doubled).
//
// CSV injection (formula injection): spreadsheet programs treat a cell that starts with
// = + - @ (or a tab / carriage return) as a formula. A description such as
// =HYPERLINK("http://...","Click") would otherwise become a live formula when the file is
// opened. Such cells are prefixed with a single quote, which spreadsheets display as plain
// text, and quoted (OWASP, CSV Injection). Amounts and dates never start with these
// characters (amount > 0 in the database), so the rule can apply to every cell.

const FORMULA_START = /^[=+\-@\t\r]/;
const NEEDS_QUOTES = /[",\r\n]/;

function csvCell(value) {
  if (value === null || value === undefined) return '';
  let text = String(value);
  const formula = FORMULA_START.test(text);
  if (formula) text = `'${text}`;
  return formula || NEEDS_QUOTES.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// columns: [{ header: 'Date', value: (row) => row.occurredOn }, ...]
// The file starts with a UTF-8 byte order mark so that Excel reads non-English text correctly.
function toCsv(columns, rows) {
  const lines = [columns.map((column) => csvCell(column.header)).join(',')];
  for (const row of rows) lines.push(columns.map((column) => csvCell(column.value(row))).join(','));
  return `﻿${lines.join('\r\n')}\r\n`;
}

module.exports = { csvCell, toCsv };
