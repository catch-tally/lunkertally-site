// CSV for the Download CSV buttons. Plain functions with no imports, so the jest test can read
// this file and run it as is (scripts/__tests__/admin-page.test.js).
//
// A cell that starts with = + - @ (or a tab or carriage return) could run as a formula when the
// file is opened in a spreadsheet, so it gets a leading single quote. Text comes from people
// (Missing Lakes names, Other answers), so this matters. Numbers stay numbers.

/** One cell, quoted when it needs to be and guarded against formulas. */
export function csvCell(value) {
  if (value == null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'yes' : 'no';
  let text = Array.isArray(value) ? value.join('; ') : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text) || /^\s|\s$/.test(text)) text = `"${text.replace(/"/g, '""')}"`;
  return text;
}

/** One row of cells. */
export function csvRow(cells) {
  return cells.map(csvCell).join(',');
}

/**
 * Several tables in one file: each starts with its title on its own line, then its columns and
 * rows, with a blank line between tables.
 */
export function toCsv(tables) {
  const blocks = tables.map((t) => [csvRow([t.title]), csvRow(t.columns), ...t.rows.map(csvRow)].join('\r\n'));
  return `${blocks.join('\r\n\r\n')}\r\n`;
}
