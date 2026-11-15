/* global process, console */
// EP-025 (D4): every test file the acceptance matrix names for a scenario must carry that
// scenario's id (AT-01 to AT-10, OFFLINE-CHAOS-1), so the matrix and the tests cannot drift
// apart. Reads docs/ep-025/acceptance-matrix.md: each table row starting with a scenario id,
// and each `path` in backticks on that row.
//
//   node scripts/at-matrix-check.mjs
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('..', import.meta.url));
const MATRIX = join(REPO, 'docs/ep-025/acceptance-matrix.md');
const SCENARIOS = [
  ...Array.from({ length: 10 }, (_, i) => `AT-${String(i + 1).padStart(2, '0')}`),
  'OFFLINE-CHAOS-1',
];

const problems = [];
const seen = new Set();
let checked = 0;
for (const line of readFileSync(MATRIX, 'utf8').split('\n')) {
  const id = /^\|\s*\*{0,2}(AT-\d\d|OFFLINE-CHAOS-1)\b/.exec(line)?.[1];
  if (!id) continue;
  seen.add(id);
  for (const [, path] of line.matchAll(/`([\w./-]+\.(?:ts|tsx|yaml|mjs))`/g)) {
    const file = join(REPO, path);
    if (!existsSync(file)) {
      problems.push(`${id}: ${path} does not exist`);
      continue;
    }
    checked++;
    if (!readFileSync(file, 'utf8').includes(id)) problems.push(`${id}: ${path} has no "${id}"`);
  }
}
for (const id of SCENARIOS) if (!seen.has(id)) problems.push(`${id}: no row in the matrix`);

if (problems.length > 0) {
  console.error(`Acceptance matrix check failed:\n${problems.join('\n')}`);
  process.exit(1);
}
console.log(`at-matrix-check: ${SCENARIOS.length} scenarios, ${checked} test files tagged`);
