/* global process, console */
// EP-025 (D4): AT-10 on Android. Runs the Maestro flow apps/mobile/e2e/cloud-disabled-at10.yaml
// on a build with cloud configuration, then reads the local stack's API gateway (Kong) access
// log for the time the flow ran. Every request to the stack goes through the gateway, so an
// empty window means the app sent nothing to it. Local stack only; nothing else may use the
// stack while this runs.
//
//   node scripts/check-at10-android.mjs
//
// The emulator's -tcpdump capture was tried first (plan D4) and dropped: it stopped recording
// during the run and never showed the app's traffic (docs/ep-025/acceptance-matrix.md).
import { execFileSync, spawnSync } from 'node:child_process';
import { homedir } from 'node:os';

const KONG = process.env['KONG_CONTAINER'] ?? 'supabase_kong_expense-planner';
const FLOW = 'apps/mobile/e2e/cloud-disabled-at10.yaml';

const requests = (since, until) =>
  execFileSync('docker', ['logs', '--since', since, '--until', until, KONG], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
    .split('\n')
    // Access lines only: "<ip> - - [date] "METHOD /path HTTP/1.1" status ...".
    .filter((line) => /"(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS) /.test(line));

// The gateway must be up, or an empty log would prove nothing.
execFileSync('docker', ['inspect', '--format', '{{.State.Running}}', KONG]);
const start = new Date();
const run = spawnSync(`${homedir()}/.maestro/bin/maestro`, ['test', FLOW], { stdio: 'inherit' });
// Let a late request reach the log before the window closes.
await new Promise((resolve) => setTimeout(resolve, 5000));
const end = new Date();
if (run.status !== 0) {
  console.error(`AT-10: the Maestro flow failed (exit ${run.status})`);
  process.exit(1);
}
const seen = requests(start.toISOString(), end.toISOString());
console.log(
  `AT-10: gateway requests from ${start.toISOString()} to ${end.toISOString()}: ${seen.length}`,
);
if (seen.length > 0) {
  console.error(seen.slice(0, 20).join('\n'));
  process.exit(1);
}
console.log('AT-10: the app sent no request to the stack without sign-in');
