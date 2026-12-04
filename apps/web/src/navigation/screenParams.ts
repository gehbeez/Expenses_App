'use client';
// EP-107 spike S0 (never merged): one shared way to put a screen's parameters in its address
// and read them back. Option A keeps them in the fragment; option B keeps the query string and
// moves in two steps. NEXT_PUBLIC_NAV_MODE=b builds option B; anything else builds option A.
import { useEffect, useMemo, useSyncExternalStore } from 'react';

export const NAV_MODE: 'a' | 'b' = process.env['NEXT_PUBLIC_NAV_MODE'] === 'b' ? 'b' : 'a';

/** Screens whose address carries parameters (pilot: rows 1 and 2 of the inventory). */
export const PARAM_PATHS: ReadonlySet<string> = new Set(['/wallets/detail/', '/transaction/']);

const EVENT = 'ep:locationchange';

export function screenHref(path: string, params: Record<string, string | undefined>): string {
  const query = new URLSearchParams(
    Object.entries(params).filter((e): e is [string, string] => e[1] !== undefined && e[1] !== ''),
  ).toString();
  if (query === '') return path;
  return NAV_MODE === 'a' ? `${path}#${query}` : `${path}?${query}`;
}

let installed = false;
/**
 * Next.js moves within one screen with only a new fragment as a scroll: it calls pushState and
 * renders nothing. Every pushState and replaceState, Next.js's own included, announces itself
 * so the reader below sees the new address.
 */
function install() {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  for (const name of ['pushState', 'replaceState'] as const) {
    const original = window.history[name].bind(window.history);
    window.history[name] = (...args: Parameters<History['pushState']>) => {
      original(...args);
      queueMicrotask(() => window.dispatchEvent(new Event(EVENT)));
    };
  }
}

function subscribe(onChange: () => void) {
  install();
  window.addEventListener('popstate', onChange);
  window.addEventListener('hashchange', onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener('hashchange', onChange);
    window.removeEventListener(EVENT, onChange);
  };
}

/** Pending option B move: the query to add once the bare screen has opened. */
let pending: { path: string; query: string } | null = null;

function snapshot(): string {
  const hash = window.location.hash.slice(1);
  if (hash.includes('=')) return hash;
  const query = window.location.search.slice(1);
  if (query === '' && pending && pending.path === window.location.pathname) return pending.query;
  return query;
}

/** The current screen's parameters: the fragment, else the query string (older addresses). */
export function useScreenParams(): URLSearchParams {
  const raw = useSyncExternalStore(subscribe, snapshot, () => '');
  useEffect(() => {
    const { pathname, search, hash } = window.location;
    if (NAV_MODE === 'a' && search.length > 1 && !hash.slice(1).includes('=')) {
      // An older address: rewrite it to the fragment form, with no new history entry.
      window.history.replaceState(null, '', `${pathname}#${search.slice(1)}`);
    } else if (NAV_MODE === 'b' && pending && pending.path === pathname && search === '') {
      const { query } = pending;
      pending = null;
      window.history.replaceState(null, '', `${pathname}?${query}`);
    }
  }, [raw]);
  return useMemo(() => new URLSearchParams(raw), [raw]);
}

interface Router {
  push(href: string): void;
  replace(href: string): void;
}

/** Moves to an address built by screenHref, in either option. */
export function go(router: Router, href: string, how: 'push' | 'replace' = 'push'): void {
  if (NAV_MODE === 'a') {
    router[how](href);
    return;
  }
  const url = new URL(href, window.location.href);
  if (!PARAM_PATHS.has(url.pathname) || url.search === '') {
    router[how](href);
    return;
  }
  if (url.pathname === window.location.pathname) {
    window.history[how === 'push' ? 'pushState' : 'replaceState'](null, '', url.pathname + url.search);
    return;
  }
  pending = { path: url.pathname, query: url.search.slice(1) };
  router[how](url.pathname);
}

/** Option B: links to a parameter screen move in two steps instead of fetching per address. */
export function installLinkInterceptor(router: Router): () => void {
  if (NAV_MODE !== 'b') return () => undefined;
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const anchor = (event.target as Element | null)?.closest?.('a[href]');
    if (!(anchor instanceof HTMLAnchorElement) || anchor.target !== '') return;
    const url = new URL(anchor.href);
    if (url.origin !== window.location.origin || !PARAM_PATHS.has(url.pathname) || url.search === '') return;
    event.preventDefault();
    event.stopPropagation();
    go(router, url.pathname + url.search);
  };
  window.addEventListener('click', onClick, true);
  return () => window.removeEventListener('click', onClick, true);
}
