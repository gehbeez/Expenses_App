// EP-003a spike only: runtime probes for the APIs the domain package will rely on.
// This file must stay free of Node, DOM, Deno and React Native APIs; anything outside
// ECMAScript is looked up on globalThis and reported as missing when absent.
import { applyRate, checkedAdd, divRoundHalfAwayFromZero } from './money.ts';

/** `invariant` probes must equal `expected`; `info` probes are compared across runtimes. */
export type ProbeKind = 'invariant' | 'info';

export interface ProbeResult {
  id: string;
  kind: ProbeKind;
  value: string;
  expected?: string;
  ok: boolean;
}

export interface ProbeReport {
  runtime: string;
  results: ProbeResult[];
  invariantFailures: number;
}

type Globals = Record<string, unknown>;
const g = globalThis as unknown as Globals;

// Fixed instant: 2026-03-31 21:30 UTC is 2026-04-01 00:30 in Riyadh (UTC+3).
const BOUNDARY_INSTANT = Date.UTC(2026, 2, 31, 21, 30);

/** Makes invisible bidi, space and format characters visible, e.g. U+200F -> \u200F. */
export function showInvisible(text: string): string {
  return text.replace(
    /[\u00A0\u061C\u200B-\u200F\u202A-\u202F\u2066-\u2069]/g,
    (ch) => `\\u${ch.charCodeAt(0).toString(16).toUpperCase().padStart(4, '0')}`,
  );
}

function capture(fn: () => string): string {
  try {
    return fn();
  } catch (error) {
    return error instanceof Error ? `${error.name}: ${error.message}` : `thrown: ${String(error)}`;
  }
}

function errorName(fn: () => unknown): string {
  try {
    fn();
    return 'no error';
  } catch (error) {
    return error instanceof Error ? error.name : 'non-Error thrown';
  }
}

function localDate(timeZone: string, instant: number): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(instant);
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? '?';
  return `${part('year')}-${part('month')}-${part('day')}`;
}

function currency(locale: string, code: string, amount: number): string {
  return showInvisible(
    new Intl.NumberFormat(locale, { style: 'currency', currency: code }).format(amount),
  );
}

interface Crypto {
  randomUUID?: () => string;
  getRandomValues?: (array: Uint8Array) => Uint8Array;
}

function cryptoApi(): Crypto | undefined {
  return g['crypto'] as Crypto | undefined;
}

const invariants: [id: string, expected: string, run: () => string][] = [
  ['money.add.max-safe', '9007199254740991', () => String(checkedAdd(9007199254740990, 1))],
  ['money.add.overflow', 'RangeError', () => errorName(() => checkedAdd(9007199254740991, 1))],
  ['money.add.unsafe-input', 'RangeError', () => errorName(() => checkedAdd(0.1, 0.2))],
  [
    'money.round.half-away',
    '3,-3,4,-4,1,-1,0',
    () =>
      [
        [5, 2],
        [-5, 2],
        [7, 2],
        [-7, 2],
        [4, 3],
        [-4, 3],
        [1, 3],
      ]
        .map(([n, d]) => divRoundHalfAwayFromZero(n ?? 0, d ?? 1))
        .join(','),
  ],
  ['money.rate.positive', '3754', () => String(applyRate(1001, '3.75'))],
  ['money.rate.negative', '-3754', () => String(applyRate(-1001, '3.75'))],
  ['money.rate.long-scale', '100000', () => String(applyRate(26667, '3.749953'))],
  ['tz.riyadh.date-boundary', '2026-04-01', () => localDate('Asia/Riyadh', BOUNDARY_INSTANT)],
  ['tz.utc.date-boundary', '2026-03-31', () => localDate('UTC', BOUNDARY_INSTANT)],
  [
    'date.iso-parse',
    String(BOUNDARY_INSTANT),
    () => String(Date.parse('2026-03-31T21:30:00.000Z')),
  ],
  [
    'intl.plural.ar',
    'zero,one,two,few,many,other',
    () => [0, 1, 2, 3, 11, 100].map((n) => new Intl.PluralRules('ar').select(n)).join(','),
  ],
  [
    'intl.number.en-grouping',
    '1,234,567.50',
    () => new Intl.NumberFormat('en-US', { minimumFractionDigits: 2 }).format(1234567.5),
  ],
  [
    'text.utf8.arabic',
    '8',
    () => {
      const Encoder = g['TextEncoder'] as (new () => { encode(s: string): Uint8Array }) | undefined;
      return Encoder ? String(new Encoder().encode('ريال').length) : 'missing';
    },
  ],
  [
    'crypto.randomUUID',
    'ok',
    () => {
      const uuid = cryptoApi()?.randomUUID?.();
      if (uuid === undefined) return 'missing';
      return /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(uuid)
        ? 'ok'
        : `bad format: ${uuid}`;
    },
  ],
  [
    'crypto.getRandomValues',
    'ok',
    () => (cryptoApi()?.getRandomValues?.(new Uint8Array(16)).length === 16 ? 'ok' : 'missing'),
  ],
  [
    'structuredClone',
    'ok',
    () => {
      const clone = g['structuredClone'] as ((v: unknown) => unknown) | undefined;
      if (!clone) return 'missing';
      const copy = clone({ when: new Date(0), tags: new Map([['a', 1]]) }) as {
        when: Date;
        tags: Map<string, number>;
      };
      return copy.when instanceof Date && copy.tags.get('a') === 1 ? 'ok' : 'wrong copy';
    },
  ],
  [
    'es2022.builtins',
    'ok',
    () => {
      const cause = new Error('outer', { cause: 'inner' }).cause;
      const ok =
        [1, 2, 3].at(-1) === 3 &&
        Object.hasOwn({ a: 1 }, 'a') &&
        'a-b-c'.replaceAll('-', '') === 'abc' &&
        cause === 'inner';
      return ok ? 'ok' : 'missing';
    },
  ],
];

const infos: [id: string, run: () => string][] = [
  [
    'bigint',
    () => {
      const big = g['BigInt'] as ((v: string) => { toString(): string }) | undefined;
      return big ? big('18446744073709551616').toString() : 'missing';
    },
  ],
  ['intl.currency.en.SAR', () => currency('en', 'SAR', 1234.5)],
  ['intl.currency.en.SAR.negative', () => currency('en', 'SAR', -1234.5)],
  ['intl.currency.ar-SA.SAR', () => currency('ar-SA', 'SAR', 1234.5)],
  ['intl.currency.ar-SA.SAR.negative', () => currency('ar-SA', 'SAR', -1234.5)],
  ['intl.currency.ar-SA-latn.SAR', () => currency('ar-SA-u-nu-latn', 'SAR', 1234.5)],
  ['intl.currency.ar-SA-arab.SAR', () => currency('ar-SA-u-nu-arab', 'SAR', 1234.5)],
  ['intl.currency.ar-SA.KWD', () => currency('ar-SA', 'KWD', 1.234)],
  ['intl.currency.ar-SA.JPY', () => currency('ar-SA', 'JPY', 1234)],
  [
    'intl.number.ar-SA.numberingSystem',
    () => new Intl.NumberFormat('ar-SA').resolvedOptions().numberingSystem,
  ],
  ['intl.date.ar-SA.calendar', () => new Intl.DateTimeFormat('ar-SA').resolvedOptions().calendar],
  [
    'intl.date.ar-SA.format',
    () =>
      showInvisible(
        new Intl.DateTimeFormat('ar-SA', { timeZone: 'Asia/Riyadh', dateStyle: 'long' }).format(
          BOUNDARY_INSTANT,
        ),
      ),
  ],
  [
    'intl.date.ar-SA-gregory.format',
    () =>
      showInvisible(
        new Intl.DateTimeFormat('ar-SA-u-ca-gregory', {
          timeZone: 'Asia/Riyadh',
          dateStyle: 'long',
        }).format(BOUNDARY_INSTANT),
      ),
  ],
  [
    'intl.supportedValuesOf',
    () =>
      typeof (Intl as unknown as Globals)['supportedValuesOf'] === 'function' ? 'ok' : 'missing',
  ],
  ['float.trap', () => String(0.1 + 0.2)],
];

/** Best-effort runtime label; only used to name the report. */
export function detectRuntime(): string {
  if (g['HermesInternal'] !== undefined) return 'hermes';
  const deno = g['Deno'] as { version?: { deno?: string } } | undefined;
  if (deno?.version?.deno) return `deno ${deno.version.deno}`;
  const proc = g['process'] as { versions?: { node?: string } } | undefined;
  if (proc?.versions?.node) return `node ${proc.versions.node}`;
  const nav = g['navigator'] as { userAgent?: string } | undefined;
  return nav?.userAgent ? `browser ${nav.userAgent}` : 'unknown';
}

export function runProbes(runtime: string = detectRuntime()): ProbeReport {
  const results: ProbeResult[] = [
    ...invariants.map(([id, expected, run]): ProbeResult => {
      const value = capture(run);
      return { id, kind: 'invariant', value, expected, ok: value === expected };
    }),
    ...infos.map(([id, run]): ProbeResult => ({ id, kind: 'info', value: capture(run), ok: true })),
  ];
  return { runtime, results, invariantFailures: results.filter((r) => !r.ok).length };
}
