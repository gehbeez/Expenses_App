// Entry point for Node and Deno: prints the probe report as JSON.
import { runProbes } from './probes.ts';

// Probe sources compile without runtime type packages; Node and Deno both provide console.
declare const console: { log(text: string): void };

console.log(JSON.stringify(runProbes(), null, 2));
