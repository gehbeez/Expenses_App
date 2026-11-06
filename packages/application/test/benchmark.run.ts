import { mkdirSync, writeFileSync } from 'node:fs';
import { it } from 'vitest';
import { runBenchmark } from '../src/testing/benchmark.ts';
import { nodeHost } from './benchmark.test.ts';

// `pnpm --filter @expense-planner/application bench`. A quick repeatable comparison on node:sqlite,
// with no encryption and no phone storage: not evidence for the blueprint targets.
for (const entries of [10_000, 50_000]) {
  it(`node:sqlite at ${String(entries)} entries`, { timeout: 1_800_000 }, async () => {
    const report = await runBenchmark(
      await nodeHost(entries, { log: (line) => console.log(line) }),
    );
    mkdirSync('bench-results', { recursive: true });
    writeFileSync(
      `bench-results/${process.env.BENCH_LABEL ?? 'node'}-${String(entries)}.json`,
      `${JSON.stringify(report, null, 2)}\n`,
    );
  });
}
