// RFC 4180 CSV for EP-027: comma-separated, CRLF line ends, fields quoted when they contain a
// comma, quote or line break, and quotes doubled. Export starts with a byte-order mark so
// spreadsheet apps read Arabic as UTF-8.

export const CSV_BOM = '﻿';

/** A number as written by export: optional minus, digits, optional decimals. */
const NUMBER = /^-?\d+(\.\d+)?$/;

/**
 * A cell a spreadsheet could run as a formula (`=`, `+`, `-`, `@`, or a leading tab or carriage
 * return) gets a leading `'` (OWASP CSV injection). Plain numbers such as "-12.50" stay as they
 * are; import removes the `'` again.
 */
export function protectCell(value: string): string {
  if (value === '' || NUMBER.test(value)) return value;
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

/** Undoes `protectCell`. */
export function unprotectCell(value: string): string {
  return /^'[=+\-@\t\r]/.test(value) ? value.slice(1) : value;
}

function quote(value: string): string {
  return /[",\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** Rows to CSV text, with a byte-order mark and CRLF line ends. */
export function encodeCsv(rows: readonly (readonly string[])[]): string {
  return (
    CSV_BOM +
    rows.map((row) => row.map((c) => quote(protectCell(c))).join(',')).join('\r\n') +
    '\r\n'
  );
}

export class CsvSyntaxError extends Error {
  constructor(
    readonly line: number,
    message: string,
  ) {
    super(message);
    this.name = 'CsvSyntaxError';
  }
}

/**
 * CSV text to rows. Accepts a byte-order mark, CRLF or LF, and quoted fields with commas, quotes
 * and line breaks. Blank lines are dropped. An unterminated quote is a syntax error.
 */
export function decodeCsv(text: string): string[][] {
  const input = text.startsWith(CSV_BOM) ? text.slice(1) : text;
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let line = 1;
  let startLine = 1;
  for (let i = 0; i < input.length; i++) {
    const c = input[i] as string;
    if (quoted) {
      if (c === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        if (c === '\n') line++;
        field += c;
      }
      continue;
    }
    if (c === '"' && field === '') {
      quoted = true;
      startLine = line;
    } else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(field);
      if (row.length > 1 || row[0] !== '') rows.push(row);
      row = [];
      field = '';
      line++;
    } else {
      field += c;
    }
  }
  if (quoted) throw new CsvSyntaxError(startLine, 'a quoted field is not closed');
  row.push(field);
  if (row.length > 1 || row[0] !== '') rows.push(row);
  return rows.map((r) => r.map(unprotectCell));
}
