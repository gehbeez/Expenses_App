// EP-066: the .xlsx writer and the Excel export, checked against the CSV export cell by cell.
import { bytesToUtf8, concatBytes } from '@noble/ciphers/utils.js';
import { describe, expect, it } from 'vitest';
import {
  CSV_COLUMNS,
  columnName,
  crc32,
  dateSerial,
  decodeCsv,
  encodeXlsx,
  exportCsv,
  exportXlsx,
  isExactNumber,
  sheetName,
  xmlText,
  type CsvColumn,
  type XlsxLabels,
} from '../src/index.ts';
import { richProfile } from './exportFixture.ts';

/** Reads a zip of stored entries from its central directory, checking each CRC. */
export function unzipStored(bytes: Uint8Array): Map<string, Uint8Array> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = bytes.length - 22;
  while (v.getUint32(end, true) !== 0x06054b50) end--;
  const count = v.getUint16(end + 10, true);
  let at = v.getUint32(end + 16, true);
  const files = new Map<string, Uint8Array>();
  for (let i = 0; i < count; i++) {
    expect(v.getUint32(at, true)).toBe(0x02014b50);
    expect(v.getUint16(at + 10, true)).toBe(0); // stored
    const crc = v.getUint32(at + 16, true);
    const size = v.getUint32(at + 20, true);
    const nameLength = v.getUint16(at + 28, true);
    const offset = v.getUint32(at + 42, true);
    const name = bytesToUtf8(bytes.subarray(at + 46, at + 46 + nameLength));
    expect(v.getUint32(offset, true)).toBe(0x04034b50);
    const localName = v.getUint16(offset + 26, true);
    const data = bytes.subarray(offset + 30 + localName, offset + 30 + localName + size);
    expect(crc32([data])).toBe(crc);
    files.set(name, data);
    at += 46 + nameLength;
  }
  return files;
}

const unescape = (s: string) =>
  s
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&quot;', '"')
    .replaceAll('&amp;', '&');

interface ReadCell {
  value: string;
  style: number;
  kind: 'text' | 'number';
}

/** The workbook's cells by reference ("A1"), with their style id, shared strings resolved. */
function readSheet(files: Map<string, Uint8Array>): Map<string, ReadCell> {
  const sst = bytesToUtf8(files.get('xl/sharedStrings.xml')!);
  const strings = [...sst.matchAll(/<si><t(?: xml:space="preserve")?>([\s\S]*?)<\/t><\/si>/g)].map(
    (m) => unescape(m[1]!),
  );
  expect(sst).toContain(`uniqueCount="${strings.length}"`);
  const xml = bytesToUtf8(files.get('xl/worksheets/sheet1.xml')!);
  expect(xml).not.toContain('inlineStr');
  const cells = new Map<string, ReadCell>();
  for (const m of xml.matchAll(/<c r="([A-Z]+\d+)"(?: s="(\d+)")?( t="s")?><v>(.*?)<\/v><\/c>/g)) {
    const [, ref, s, shared, v] = m;
    const value = shared ? strings[Number(v)]! : v!;
    cells.set(ref!, { value, style: Number(s ?? 0), kind: shared ? 'text' : 'number' });
  }
  return cells;
}

const LABELS = (locale: 'en' | 'ar'): XlsxLabels => ({
  sheet: locale === 'ar' ? 'المعاملات' : 'Transactions',
  columns: Object.fromEntries(CSV_COLUMNS.map((c) => [c, `${locale}:${c}`])) as Record<
    CsvColumn,
    string
  >,
});

const DATE_STYLE = 2;
const numberStyle = (d: number) => 3 + d;

describe('xlsx parts', () => {
  it('computes CRC-32 over pieces like over the whole', () => {
    const ascii = new TextEncoder().encode('123456789');
    expect(crc32([ascii])).toBe(0xcbf43926);
    expect(crc32([ascii.subarray(0, 4), ascii.subarray(4)])).toBe(0xcbf43926);
    expect(crc32([])).toBe(0);
  });

  it('names columns A to Z, then AA', () => {
    expect([0, 25, 26, 27, 51, 52, 701, 702].map(columnName)).toEqual([
      'A',
      'Z',
      'AA',
      'AB',
      'AZ',
      'BA',
      'ZZ',
      'AAA',
    ]);
  });

  it('escapes XML and drops characters XML cannot hold, keeping Arabic and emoji', () => {
    expect(xmlText(`a & <b> "c" 'd'`)).toBe("a &amp; &lt;b&gt; &quot;c&quot; 'd'");
    expect(xmlText('x\u0000\u0007y\u000Bz￾')).toBe('xyz');
    expect(xmlText('خبز\n\t🙂')).toBe('خبز\n\t🙂');
  });

  it('turns local dates into date serials and refuses invalid ones', () => {
    expect(dateSerial('1900-03-01')).toBe(61);
    expect(dateSerial('2026-11-29')).toBe(46355);
    expect(dateSerial('2026-02-30')).toBeNull();
    expect(dateSerial('29/11/2026')).toBeNull();
    expect(dateSerial('1899-12-31')).toBeNull();
  });

  it('keeps numbers of up to 15 significant digits as numbers (D3)', () => {
    expect(isExactNumber('-12.50')).toBe(true);
    expect(isExactNumber('0.005')).toBe(true);
    expect(isExactNumber('123456789012.345')).toBe(true);
    expect(isExactNumber('1234567890123.456')).toBe(false);
    expect(isExactNumber('9007199254740991')).toBe(false);
    expect(isExactNumber('1e5')).toBe(false);
    expect(isExactNumber('')).toBe(false);
  });

  it('cleans sheet names', () => {
    expect(sheetName('a/b[c]:d*e?f\\g')).toBe('a b c  d e f g');
    expect(sheetName('x'.repeat(40))).toHaveLength(31);
    expect(sheetName("'quoted'")).toBe('quoted');
    expect(sheetName('  ')).toBe('Sheet1');
  });

  it('writes a valid package with one sheet, a frozen header, a filter and the direction', () => {
    const parts = encodeXlsx({
      name: 'المعاملات',
      rightToLeft: true,
      header: ['A', 'B'],
      rows: [
        [
          { kind: 'text', value: '=1+1' },
          { kind: 'number', value: '12.50', decimals: 2 },
        ],
        [null, { kind: 'number', value: '12345678901234567', decimals: 0 }],
      ],
    });
    const files = unzipStored(concatBytes(...parts));
    expect([...files.keys()]).toEqual([
      '[Content_Types].xml',
      '_rels/.rels',
      'xl/workbook.xml',
      'xl/_rels/workbook.xml.rels',
      'xl/styles.xml',
      'xl/worksheets/sheet1.xml',
      'xl/sharedStrings.xml',
    ]);
    expect(bytesToUtf8(files.get('xl/workbook.xml')!)).toContain('name="المعاملات"');
    const sheet = bytesToUtf8(files.get('xl/worksheets/sheet1.xml')!);
    expect(sheet).toContain('rightToLeft="1"');
    expect(sheet).toContain('state="frozen"');
    expect(sheet).toContain('<autoFilter ref="A1:B3"/>');
    const cells = readSheet(files);
    expect(cells.get('A1')).toEqual({ value: 'A', style: 1, kind: 'text' });
    // A text cell is a shared string: never a formula, and no leading ' is added.
    expect(cells.get('A2')).toEqual({ value: '=1+1', style: 0, kind: 'text' });
    expect(cells.get('B2')).toEqual({ value: '12.50', style: numberStyle(2), kind: 'number' });
    expect(cells.has('A3')).toBe(false);
    expect(cells.get('B3')).toEqual({ value: '12345678901234567', style: 0, kind: 'text' });
  });

  it('gives the same bytes for the same data', () => {
    const sheet = { name: 'S', rightToLeft: false, header: ['A'], rows: [] };
    expect(concatBytes(...encodeXlsx(sheet))).toEqual(concatBytes(...encodeXlsx(sheet)));
  });
});

describe('Excel export (EP-066)', () => {
  it('matches the CSV export figure for figure, in every column and row (D2, D3, D5)', async () => {
    const a = await richProfile();
    const csv = decodeCsv((await exportCsv(a.deps, a.active)).text);
    const book = await exportXlsx(a.deps, a.active, LABELS);
    expect(book.fileName).toMatch(/^expense-planner-\d{4}-\d{2}-\d{2}\.xlsx$/);
    expect(book.size).toBe(book.parts.reduce((n, p) => n + p.length, 0));
    expect(book.rows).toBe(csv.length - 1);

    const files = unzipStored(concatBytes(...book.parts));
    const cells = readSheet(files);
    const [header, ...rows] = csv;
    expect(header).toEqual([...CSV_COLUMNS]);
    CSV_COLUMNS.forEach((c, i) => expect(cells.get(`${columnName(i)}1`)?.value).toBe(`en:${c}`));
    let numbers = 0;
    rows.forEach((row, r) => {
      CSV_COLUMNS.forEach((column, i) => {
        const csvValue = row[i]!;
        const cell = cells.get(`${columnName(i)}${r + 2}`);
        if (csvValue === '') {
          expect(cell, `${column} row ${r + 2}`).toBeUndefined();
        } else if (column === 'local_date') {
          expect(cell).toEqual({
            value: String(dateSerial(csvValue)),
            style: DATE_STYLE,
            kind: 'number',
          });
        } else if (['amount', 'to_amount', 'fee', 'applied_amount'].includes(column)) {
          const decimals = csvValue.split('.')[1]?.length ?? 0;
          expect(cell).toEqual({ value: csvValue, style: numberStyle(decimals), kind: 'number' });
          numbers++;
        } else {
          expect(cell, `${column} row ${r + 2}`).toEqual({
            value: csvValue,
            style: 0,
            kind: 'text',
          });
        }
      });
    });
    expect(numbers).toBeGreaterThan(rows.length);
    // SAR, KWD and JPY amounts keep their own decimals.
    const styles = new Set([...cells.values()].map((c) => c.style));
    expect(styles).toContain(numberStyle(0));
    expect(styles).toContain(numberStyle(2));
    expect(styles).toContain(numberStyle(3));
  });

  it('writes Arabic headers and a right-to-left sheet for an Arabic profile (D4)', async () => {
    const a = await richProfile();
    const profile = (await a.active.session.profiles.get())!;
    await a.active.session.profiles.update({ locale: 'ar' }, profile.version);
    const book = await exportXlsx(a.deps, a.active, LABELS);
    const files = unzipStored(concatBytes(...book.parts));
    expect(bytesToUtf8(files.get('xl/workbook.xml')!)).toContain('name="المعاملات"');
    const sheet = bytesToUtf8(files.get('xl/worksheets/sheet1.xml')!);
    expect(sheet).toContain('rightToLeft="1"');
    expect(readSheet(files).get('A1')?.value).toBe('ar:id');
  });

  it('marks the export, which restarts the reminder count (D6)', async () => {
    const a = await richProfile();
    expect((await a.active.session.settings.exportStatus()).sinceExport).toBeGreaterThan(0);
    await exportXlsx(a.deps, a.active, LABELS);
    expect((await a.active.session.settings.exportStatus()).sinceExport).toBe(0);
  });
});

// Verification only (docs/ep-066/verification.md): with EP066_XLSX_OUT set to a folder, writes the
// fixture's CSV and workbook there for LibreOffice to open.
describe.runIf(process.env.EP066_XLSX_OUT)('LibreOffice files', () => {
  it('writes the CSV and the workbook', async () => {
    const { writeFileSync } = await import('node:fs');
    const out = process.env.EP066_XLSX_OUT!;
    const a = await richProfile();
    writeFileSync(`${out}/export.csv`, (await exportCsv(a.deps, a.active)).text);
    const book = await exportXlsx(a.deps, a.active, LABELS);
    writeFileSync(`${out}/export.xlsx`, concatBytes(...book.parts));
  });
});
