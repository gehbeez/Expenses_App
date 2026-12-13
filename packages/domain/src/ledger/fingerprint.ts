/**
 * Order-independent JSON of a command, used to tell a genuine retry (same key, same
 * content) from a reused idempotency key with different content.
 */
export function fingerprint(value: unknown): string {
  return JSON.stringify(value, (_key, v: unknown) =>
    v !== null && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
}

/** EP-115: fields a retry may carry anew because they come from the clock when it is sent. */
const CLOCK_FIELDS = new Set(['issuedAt', 'occurredAt', 'occurredLocalDate']);

function withoutClock(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(withoutClock);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([key]) => !CLOCK_FIELDS.has(key))
        .map(([key, v]) => [key, withoutClock(v)]),
    );
  }
  return value;
}

/**
 * EP-115: whether a command is a genuine retry of the command stored under its idempotency key.
 * A retry is the same command sent again: only the times taken from the clock as it is sent
 * (when it is issued, and an untouched date's "now") may differ. Any other difference, such as
 * another record id, amount or wallet, is a reused key, to be refused with nothing written.
 * The stored fingerprint is the first command's JSON, so it is compared field by field.
 */
export function isRetryOf(command: unknown, stored: { readonly fingerprint: string }): boolean {
  if (fingerprint(command) === stored.fingerprint) return true;
  let first: unknown;
  try {
    first = JSON.parse(stored.fingerprint);
  } catch {
    return false;
  }
  return fingerprint(withoutClock(first)) === fingerprint(withoutClock(command));
}
