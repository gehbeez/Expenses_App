// EP-066 (D1): a small .xlsx writer with no dependency. A workbook is a zip of a few XML parts;
// this one has one sheet, stored (uncompressed) zip entries and a shared string table; a text
// cell is never read as a formula. It runs alike on web and Hermes.
import { utf8ToBytes } from '@noble/ciphers/utils.js';

/** A cell: text, a number written from its decimal text, or a local date (yyyy-mm-dd). */
export type XlsxCell =
  | { kind: 'text'; value: string }
  | { kind: 'number'; value: string; decimals: number }
  | { kind: 'date'; value: string }
  | null;

export interface XlsxSheet {
  /** Up to 31 characters; characters a sheet name cannot hold are replaced. */
  name: string;
  rightToLeft: boolean;
  header: readonly string[];
  rows: readonly (readonly XlsxCell[])[];
  /** Column widths in characters, one per column; absent columns use the default. */
  widths?: readonly number[];
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Most decimals a number format is made for; a cell asking for more is clamped. */
const MAX_DECIMALS = 8;
/** Style ids in styles.xml: 0 default, 1 header, 2 date, 3 + d numbers with d decimals. */
const HEADER_STYLE = 1;
const DATE_STYLE = 2;
const numberStyle = (decimals: number) =>
  3 + Math.min(Math.max(Math.trunc(decimals), 0), MAX_DECIMALS);

// ---------------------------------------------------------------------------------------------
// XML

/** Characters XML 1.0 cannot hold (most control characters, lone surrogates, U+FFFE/F). */
const INVALID_XML = /[^\t\n\r -퟿-�\u{10000}-\u{10FFFF}]/gu;

export function xmlText(value: string): string {
  return value
    .replace(INVALID_XML, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/** "A", "B", ..., "Z", "AA", ... for a zero-based column index. */
export function columnName(index: number): string {
  let name = '';
  for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) {
    name = String.fromCharCode(65 + ((n - 1) % 26)) + name;
  }
  return name;
}

/** Days since 1899-12-30, the spreadsheet date serial, for a valid yyyy-mm-dd; else null. */
export function dateSerial(localDate: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(localDate);
  if (!m) return null;
  const [y, mo, d] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const ms = Date.UTC(y, mo - 1, d);
  const back = new Date(ms);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) {
    return null;
  }
  const serial = Math.round((ms - Date.UTC(1899, 11, 30)) / 86_400_000);
  // Spreadsheets start at 1900-01-01 (serial 1, or 61 after the 1900 leap-year bug).
  return serial >= 61 ? serial : null;
}

/** Digits a spreadsheet keeps exactly in a number cell (IEEE double). */
export const EXACT_DIGITS = 15;

/** A decimal text a number cell holds exactly: "-12.50" yes, "1234567890123456" no. */
export function isExactNumber(value: string): boolean {
  if (!/^-?\d+(\.\d+)?$/.test(value)) return false;
  const digits = value.replace(/[-.]/g, '').replace(/^0+/, '');
  return digits.length <= EXACT_DIGITS;
}

/** Text cells point into one shared string table, so repeated values are stored once. */
class SharedStrings {
  readonly index = new Map<string, number>();
  readonly list: string[] = [];
  /** Cells that point into the table, counted for its header. */
  uses = 0;
  of(value: string): number {
    this.uses++;
    let i = this.index.get(value);
    if (i === undefined) {
      i = this.list.length;
      this.index.set(value, i);
      this.list.push(value);
    }
    return i;
  }
}

function cellXml(ref: string, cell: XlsxCell, strings: SharedStrings, style?: number): string {
  if (cell === null) return '';
  if (cell.kind === 'number' && isExactNumber(cell.value)) {
    return `<c r="${ref}" s="${numberStyle(cell.decimals)}"><v>${cell.value}</v></c>`;
  }
  if (cell.kind === 'date') {
    const serial = dateSerial(cell.value);
    if (serial !== null) return `<c r="${ref}" s="${DATE_STYLE}"><v>${serial}</v></c>`;
  }
  if (cell.value === '') return '';
  const s = style === undefined ? '' : ` s="${style}"`;
  return `<c r="${ref}"${s} t="s"><v>${strings.of(cell.value)}</v></c>`;
}

function rowXml(
  index: number,
  cells: readonly XlsxCell[],
  strings: SharedStrings,
  style?: number,
): string {
  const r = index + 1;
  let xml = `<row r="${r}">`;
  for (let c = 0; c < cells.length; c++) {
    xml += cellXml(`${columnName(c)}${r}`, cells[c]!, strings, style);
  }
  return `${xml}</row>`;
}

/** Text that loses spaces or line breaks unless marked to keep them. */
const NEEDS_PRESERVE = /^\s|\s$|[\t\n\r]| {2}/;

/** The shared string table in pieces of about `pieceStrings` strings. */
function sharedStringPieces(strings: SharedStrings, pieceStrings = 5000): string[] {
  const pieces = [
    XML_HEAD +
      `<sst xmlns="${NS_MAIN}" count="${strings.uses}" uniqueCount="${strings.list.length}">`,
  ];
  let piece = '';
  for (let i = 0; i < strings.list.length; i++) {
    const value = strings.list[i]!;
    const space = NEEDS_PRESERVE.test(value) ? ' xml:space="preserve"' : '';
    piece += `<si><t${space}>${xmlText(value)}</t></si>`;
    if ((i + 1) % pieceStrings === 0) {
      pieces.push(piece);
      piece = '';
    }
  }
  pieces.push(`${piece}</sst>`);
  return pieces;
}

/** The sheet name with what Excel refuses replaced, trimmed to 31 characters. */
export function sheetName(name: string): string {
  const clean = name
    .replace(/[[\]:*?/\\]/g, ' ')
    .replace(INVALID_XML, '')
    .trim();
  return (
    Array.from(clean || 'Sheet1')
      .slice(0, 31)
      .join('')
      .replace(/^'+|'+$/g, '') || 'Sheet1'
  );
}

const XML_HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const NS_PKG_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';

const CONTENT_TYPES =
  XML_HEAD +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
  '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
  '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
  '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/>' +
  '</Types>';

const ROOT_RELS =
  XML_HEAD +
  `<Relationships xmlns="${NS_PKG_REL}">` +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
  '</Relationships>';

const WORKBOOK_RELS =
  XML_HEAD +
  `<Relationships xmlns="${NS_PKG_REL}">` +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
  '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/>' +
  '</Relationships>';

function stylesXml(): string {
  const formats = [`<numFmt numFmtId="164" formatCode="yyyy\\-mm\\-dd"/>`];
  const xfs = [
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>',
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>',
  ];
  for (let d = 0; d <= MAX_DECIMALS; d++) {
    const id = 165 + d;
    const code = d === 0 ? '#,##0' : `#,##0.${'0'.repeat(d)}`;
    formats.push(`<numFmt numFmtId="${id}" formatCode="${code}"/>`);
    xfs.push(
      `<xf numFmtId="${id}" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>`,
    );
  }
  return (
    XML_HEAD +
    `<styleSheet xmlns="${NS_MAIN}">` +
    `<numFmts count="${formats.length}">${formats.join('')}</numFmts>` +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font>' +
    '<font><b/><sz val="11"/><name val="Calibri"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill>' +
    '<fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs>` +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>'
  );
}

function workbookXml(name: string): string {
  return (
    XML_HEAD +
    `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
    `<sheets><sheet name="${xmlText(sheetName(name))}" sheetId="1" r:id="rId1"/></sheets>` +
    '</workbook>'
  );
}

/** The sheet's XML in pieces of about `pieceRows` rows, so it is never one string. */
function sheetPieces(sheet: XlsxSheet, strings: SharedStrings, pieceRows = 2000): string[] {
  const columns = Math.max(sheet.header.length, ...sheet.rows.map((r) => r.length), 1);
  const last = `${columnName(columns - 1)}${sheet.rows.length + 1}`;
  const cols = (sheet.widths ?? [])
    .map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`)
    .join('');
  const pieces = [
    XML_HEAD +
      `<worksheet xmlns="${NS_MAIN}" xmlns:r="${NS_REL}">` +
      `<dimension ref="A1:${last}"/>` +
      `<sheetViews><sheetView workbookViewId="0"${sheet.rightToLeft ? ' rightToLeft="1"' : ''}>` +
      '<pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/>' +
      '<selection pane="bottomLeft" activeCell="A2" sqref="A2"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15"/>' +
      (cols ? `<cols>${cols}</cols>` : '') +
      '<sheetData>' +
      rowXml(
        0,
        sheet.header.map((h) => ({ kind: 'text', value: h })),
        strings,
        HEADER_STYLE,
      ),
  ];
  let piece = '';
  for (let i = 0; i < sheet.rows.length; i++) {
    piece += rowXml(i + 1, sheet.rows[i]!, strings);
    if ((i + 1) % pieceRows === 0) {
      pieces.push(piece);
      piece = '';
    }
  }
  pieces.push(`${piece}</sheetData><autoFilter ref="A1:${last}"/></worksheet>`);
  return pieces;
}

// ---------------------------------------------------------------------------------------------
// Zip (stored entries)

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

/** CRC-32 (zip, PNG) over several pieces. */
export function crc32(pieces: readonly Uint8Array[]): number {
  let crc = 0xffffffff;
  for (const bytes of pieces) {
    for (let i = 0; i < bytes.length; i++) crc = CRC_TABLE[(crc ^ bytes[i]!) & 0xff]! ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function header(size: number, fill: (view: DataView) => void): Uint8Array {
  const bytes = new Uint8Array(size);
  fill(new DataView(bytes.buffer));
  return bytes;
}

/** 1980-01-01 00:00, so the same data gives the same file. */
const DOS_TIME = 0;
const DOS_DATE = (0 << 9) | (1 << 5) | 1;
const UTF8_FLAG = 0x0800;

/** A zip of stored entries, as pieces. Each entry's data is given as pieces too. */
export function zipStored(entries: readonly { name: string; data: readonly Uint8Array[] }[]) {
  const out: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = utf8ToBytes(entry.name);
    const size = entry.data.reduce((n, b) => n + b.length, 0);
    const crc = crc32(entry.data);
    if (size > 0xffffffff || offset > 0xffffffff) throw new Error('xlsx: file too large');
    const local = header(30, (v) => {
      v.setUint32(0, 0x04034b50, true);
      v.setUint16(4, 20, true);
      v.setUint16(6, UTF8_FLAG, true);
      v.setUint16(8, 0, true);
      v.setUint16(10, DOS_TIME, true);
      v.setUint16(12, DOS_DATE, true);
      v.setUint32(14, crc, true);
      v.setUint32(18, size, true);
      v.setUint32(22, size, true);
      v.setUint16(26, name.length, true);
      v.setUint16(28, 0, true);
    });
    central.push(
      header(46, (v) => {
        v.setUint32(0, 0x02014b50, true);
        v.setUint16(4, 20, true);
        v.setUint16(6, 20, true);
        v.setUint16(8, UTF8_FLAG, true);
        v.setUint16(10, 0, true);
        v.setUint16(12, DOS_TIME, true);
        v.setUint16(14, DOS_DATE, true);
        v.setUint32(16, crc, true);
        v.setUint32(20, size, true);
        v.setUint32(24, size, true);
        v.setUint16(28, name.length, true);
        v.setUint32(42, offset, true);
      }),
      name,
    );
    out.push(local, name, ...entry.data);
    offset += local.length + name.length + size;
  }
  const centralSize = central.reduce((n, b) => n + b.length, 0);
  out.push(
    ...central,
    header(22, (v) => {
      v.setUint32(0, 0x06054b50, true);
      v.setUint16(8, entries.length, true);
      v.setUint16(10, entries.length, true);
      v.setUint32(12, centralSize, true);
      v.setUint32(16, offset, true);
    }),
  );
  return out;
}

// ---------------------------------------------------------------------------------------------

/** The workbook as pieces of bytes, in order; join them (or write them one by one) for the file. */
export function encodeXlsx(sheet: XlsxSheet): Uint8Array[] {
  const text = (s: string) => [utf8ToBytes(s)];
  const strings = new SharedStrings();
  const sheetXml = sheetPieces(sheet, strings).map((p) => utf8ToBytes(p));
  return zipStored([
    { name: '[Content_Types].xml', data: text(CONTENT_TYPES) },
    { name: '_rels/.rels', data: text(ROOT_RELS) },
    { name: 'xl/workbook.xml', data: text(workbookXml(sheet.name)) },
    { name: 'xl/_rels/workbook.xml.rels', data: text(WORKBOOK_RELS) },
    { name: 'xl/styles.xml', data: text(stylesXml()) },
    { name: 'xl/worksheets/sheet1.xml', data: sheetXml },
    { name: 'xl/sharedStrings.xml', data: sharedStringPieces(strings).map((p) => utf8ToBytes(p)) },
  ]);
}
