// EP-048 (D7): the `split` column of the CSV export and import. One cell holds every line of a
// split transaction: `Food › Groceries=30.00; Household=12.00`, and a line with a note adds it after
// a second `=`: `Household=12.00=batteries`. A backslash escapes `\`, `;` and `=` inside a
// category path or a note, so any name survives the round trip.

export interface SplitTextLine {
  path: string;
  amount: string;
  note: string;
}

const escape = (text: string) => text.replace(/[\\;=]/g, (c) => `\\${c}`);

/** The cell text of a split's lines. */
export function splitToText(lines: readonly SplitTextLine[]): string {
  return lines
    .map((l) => {
      const head = `${escape(l.path)}=${l.amount}`;
      return l.note === '' ? head : `${head}=${escape(l.note)}`;
    })
    .join('; ');
}

/**
 * The lines of a `split` cell, or null when the text is not in that form (a line without an amount,
 * more than one note, or a dangling backslash). Paths and notes are trimmed and unescaped; amounts
 * are returned as typed, for the caller to parse in the wallet's currency.
 */
export function splitFromText(text: string): SplitTextLine[] | null {
  const lines: SplitTextLine[] = [];
  let fields: string[] = [''];
  const finishLine = (): boolean => {
    if (fields.length < 2 || fields.length > 3) return false;
    const [path = '', amount = '', note = ''] = fields.map((f) => f.trim());
    if (path === '' || amount === '') return false;
    lines.push({ path, amount, note });
    fields = [''];
    return true;
  };
  for (let i = 0; i < text.length; i += 1) {
    const c = text.charAt(i);
    if (c === '\\') {
      if (i + 1 >= text.length) return null;
      i += 1;
      fields[fields.length - 1] += text.charAt(i);
    } else if (c === '=') {
      fields.push('');
    } else if (c === ';') {
      if (!finishLine()) return null;
    } else {
      fields[fields.length - 1] += c;
    }
  }
  if (!finishLine()) return null;
  return lines;
}
