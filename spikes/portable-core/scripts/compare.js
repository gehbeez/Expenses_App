// Prints a Markdown table comparing probe results from every runtime in results/.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { stdout } from 'node:process';

const dir = join(import.meta.dirname, '..', 'results');
const reports = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .sort()
  .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')));

const ids = [...new Set(reports.flatMap((r) => r.results.map((p) => p.id)))];
const cell = (text) => String(text).replaceAll('|', '\\|');
const lines = [
  `| Probe | ${reports.map((r) => cell(r.runtime)).join(' | ')} |`,
  `| --- | ${reports.map(() => '---').join(' | ')} |`,
];
for (const id of ids) {
  const values = reports.map((r) => r.results.find((p) => p.id === id));
  const kind = values.find(Boolean)?.kind ?? '';
  const row = values.map((p) => (p ? `${p.ok ? '' : '**FAIL** '}\`${cell(p.value)}\`` : 'n/a'));
  const distinct = new Set(values.map((p) => p?.value)).size;
  const flag = kind === 'info' && distinct > 1 ? ' (differs)' : '';
  lines.push(`| ${id}${kind === 'invariant' ? '' : ' [info]'}${flag} | ${row.join(' | ')} |`);
}
stdout.write(`${lines.join('\n')}\n`);
