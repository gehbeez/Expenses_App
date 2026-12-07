import { useMemo, useState } from 'react';

/**
 * EP-109: a new record's form keeps the ids it opened with. Its editor is read again whenever
 * something it shows changes (a sync pull, the recurring catch-up, a save in another tab), and
 * each read makes fresh ids for a new record; the form keeps the first ones, so its typed values
 * and its save stay with one record. Everything else in the editor stays current. A move to
 * another record or form starts the screen again (ADR-047), and with it fresh ids.
 */
export function usePinned<T extends object, K extends keyof T>(value: T, keys: readonly K[]): T {
  const [first] = useState(() => {
    const picked: Partial<T> = {};
    for (const key of keys) picked[key] = value[key];
    return picked;
  });
  return useMemo(() => ({ ...value, ...first }), [value, first]);
}
