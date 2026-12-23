// Route parameters for Jest (PR 14-3): screens that keep their filters in the route read them with
// `useLocalSearchParams` and change them with `router.setParams`. This keeps them in memory, as
// expo-router does, and re-renders the screen when they change.
import { useSyncExternalStore } from 'react';

let params: Record<string, string> = {};
const listeners = new Set<() => void>();

export function useLocalSearchParams(): Record<string, string> {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => params,
  );
}

export function setParams(next: Record<string, string | undefined>): void {
  const merged: Record<string, string> = { ...params };
  for (const [key, value] of Object.entries(next)) {
    if (value === undefined) delete merged[key];
    else merged[key] = value;
  }
  params = merged;
  for (const listener of listeners) listener();
}

/** Clears the parameters between tests. */
export function resetParams(): void {
  params = {};
}
