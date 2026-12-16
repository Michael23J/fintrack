// Unit tests for the CSV builder used by the transaction export (no database, no HTTP).
const { csvCell, toCsv } = require('../../src/utils/csv');

describe('csvCell (one CSV field)', () => {
  test('UNIT-25 plain text, numbers and empty values are written as they are', () => {
    expect(csvCell('Food & groceries')).toBe('Food & groceries');
    expect(csvCell('45000.00')).toBe('45000.00');
    expect(csvCell(null)).toBe('');
    expect(csvCell(undefined)).toBe('');
  });

  test('UNIT-26 commas, quotes and line breaks are quoted; inner quotes are doubled (RFC 4180)', () => {
    expect(csvCell('Taxi, airport')).toBe('"Taxi, airport"');
    expect(csvCell('The "big" shop')).toBe('"The ""big"" shop"');
    expect(csvCell('line 1\nline 2')).toBe('"line 1\nline 2"');
    expect(csvCell('line 1\r\nline 2')).toBe('"line 1\r\nline 2"');
  });

  test('UNIT-27 text that a spreadsheet would run as a formula gets a leading quote (CSV injection)', () => {
    expect(csvCell('=1+1')).toBe('"\'=1+1"');
    expect(csvCell('+998901234567')).toBe('"\'+998901234567"');
    expect(csvCell('-2+3')).toBe('"\'-2+3"');
    expect(csvCell('@SUM(A1:A2)')).toBe('"\'@SUM(A1:A2)"');
    expect(csvCell('\t=1+1')).toBe('"\'\t=1+1"');
    expect(csvCell('\r=1+1')).toBe('"\'\r=1+1"');
    expect(csvCell('=HYPERLINK("http://evil.example","Click")')).toBe('"\'=HYPERLINK(""http://evil.example"",""Click"")"');
    // Only the FIRST character matters: a formula sign later in the text is harmless.
    expect(csvCell('Lunch = 25000')).toBe('Lunch = 25000');
  });
});

describe('toCsv (whole file)', () => {
  test('UNIT-28 header row, one line per row, CRLF line endings, UTF-8 byte order mark', () => {
    const columns = [{ header: 'Date', value: (r) => r.date }, { header: 'Description', value: (r) => r.text }];
    const csv = toCsv(columns, [{ date: '2026-12-01', text: 'Non, ota' }, { date: '2026-12-02', text: null }]);
    expect(csv).toBe('﻿Date,Description\r\n2026-12-01,"Non, ota"\r\n2026-12-02,\r\n');
    expect(toCsv(columns, [])).toBe('﻿Date,Description\r\n');
  });
});
