'use client';

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { SCREENS, type ScreenName, type ScreenParams } from './screens.ts';

// EP-107 (ADR-046): a screen's parameters travel in the address fragment, `/wallets/detail/#id=…`.
// Next.js keys its route files on the address without the fragment, so a move to a screen uses
// the files prefetched for it, whatever the record, and works offline without the service
// worker. Screens never read `location` or `useSearchParams` for their parameters: they call
// `useScreenParams`, and links come from `screenHref`.

/** The address of a screen with its parameters; empty values are left out. */
export function screenHref<S extends ScreenName>(
  screen: S,
  params: { [K in keyof ScreenParams<S>]?: string | undefined },
): string {
  const entries = Object.entries(params as Record<string, string | undefined>).filter(
    (entry): entry is [string, string] => entry[1] !== undefined && entry[1] !== '',
  );
  const fragment = new URLSearchParams(entries).toString();
  const { path } = SCREENS[screen];
  return fragment === '' ? path : `${path}#${fragment}`;
}

const CHANGE = 'ep:locationchange';
let wrapped = false;

/**
 * Next.js treats a move within one screen that changes only the fragment as a scroll: it calls
 * `history.pushState` and renders nothing new. So every `pushState` and `replaceState`, Next.js's
 * own included, is wrapped once to announce itself, and the reader below follows the browser's
 * history rather than the router's state.
 */
function wrapHistory() {
  if (wrapped || typeof window === 'undefined') return;
  wrapped = true;
  for (const name of ['pushState', 'replaceState'] as const) {
    const original = window.history[name].bind(window.history);
    window.history[name] = (...args: Parameters<History['pushState']>) => {
      original(...args);
      queueMicrotask(() => window.dispatchEvent(new Event(CHANGE)));
    };
  }
}

export function subscribe(onChange: () => void): () => void {
  wrapHistory();
  for (const type of ['popstate', 'hashchange', CHANGE]) window.addEventListener(type, onChange);
  return () => {
    for (const type of ['popstate', 'hashchange', CHANGE]) {
      window.removeEventListener(type, onChange);
    }
  };
}

/** The fragment when it holds parameters, otherwise the query string of an older address. */
export function rawParams(): string {
  const fragment = window.location.hash.slice(1);
  return fragment.includes('=') ? fragment : window.location.search.slice(1);
}

/**
 * The current screen's parameters, each checked against the screen's rules: a value that is
 * missing or malformed reads as undefined, and the screen shows its not-found state. Records
 * are still looked up only in the active profile's database, through its repositories.
 */
export function useScreenParams<S extends ScreenName>(screen: S): ScreenParams<S> {
  const raw = useSyncExternalStore(subscribe, rawParams, () => '');
  useEffect(() => {
    // An older address (`?id=…`), from a bookmark, an open tab or a link made before EP-107:
    // rewrite it to the fragment form in place, with no new history entry and no reload.
    const { pathname, search, hash } = window.location;
    if (search.length > 1 && !hash.slice(1).includes('=')) {
      window.history.replaceState(window.history.state, '', `${pathname}#${search.slice(1)}`);
    }
  }, [raw]);
  return useMemo(() => {
    const found = new URLSearchParams(raw);
    const checks: Record<string, (value: string) => boolean> = SCREENS[screen].params;
    const params: Record<string, string> = {};
    for (const [name, check] of Object.entries(checks)) {
      const value = found.get(name);
      if (value !== null && check(value)) params[name] = value;
    }
    return params;
  }, [raw, screen]);
}

/**
 * True when the address gives the screen an `id` that fails its check. A form that creates a
 * record when it has no id shows its not-found state for such an address instead, so a
 * malformed edit address never opens an empty form that would save a second record (ADR-046).
 */
export function useMalformedId(screen: ScreenName): boolean {
  return useMalformedParam(screen, 'id');
}

/** As `useMalformedId`, for any of the named parameters (S04's `edit`, `occurrence`…). */
export function useMalformedParam(screen: ScreenName, ...names: readonly string[]): boolean {
  const raw = useSyncExternalStore(subscribe, rawParams, () => '');
  const found = new URLSearchParams(raw);
  const checks: Record<string, (value: string) => boolean> = SCREENS[screen].params;
  return names.some((name) => {
    const given = found.get(name);
    const check = checks[name];
    return given !== null && check !== undefined && !check(given);
  });
}
