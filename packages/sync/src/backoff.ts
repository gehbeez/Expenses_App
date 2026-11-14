// EP-021 (D8): waits after failed syncs: 5 s, 30 s, 2 min, then every 5 min.
const DELAYS_MS = [5_000, 30_000, 120_000, 300_000] as const;

/** Milliseconds to wait after `failures` failed attempts in a row (1 or more). */
export function backoffDelay(failures: number): number {
  const index = Math.min(Math.max(failures, 1), DELAYS_MS.length) - 1;
  return DELAYS_MS[index] ?? 300_000;
}
