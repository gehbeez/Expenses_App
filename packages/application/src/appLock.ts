// App lock (EP-029, Batch 6 plan D11 to D14): a PIN, optional biometrics on Android, and a lock
// on start and on return. A device setting in the app registry: never in a profile database,
// a backup, an export or sync. On web it hides the screen only; the data is not encrypted by it.
import {
  PinSchema,
  type AppLock,
  type LockAfterSeconds,
  type UtcTimestamp,
} from '@expense-planner/contracts';
import { utf8ToBytes } from '@noble/ciphers/utils.js';
import { pbkdf2Js, type Pbkdf2 } from './backup.ts';
import type { AppDeps } from './onboarding.ts';

/** The same work factor as backups (EP-028); native PBKDF2 makes it about 0.3 s on Android. */
export const PIN_ITERATIONS = 600_000;
/** Wrong PINs allowed before the first wait. */
export const FREE_TRIES = 5;
export const FIRST_WAIT_SECONDS = 30;
/** The doubling wait stops here, so a forgotten PIN never locks the owner out for days. */
export const MAX_WAIT_SECONDS = 3600;
export const DEFAULT_LOCK_AFTER: LockAfterSeconds = 60;

export interface LockCrypto {
  randomBytes: (length: number) => Uint8Array;
  pbkdf2?: Pbkdf2;
  /** Tests use fewer iterations; the stored lock records its own count. */
  iterations?: number;
}

export type AppLockProblem = 'pinFormat' | 'pinMismatch' | 'wrongPin' | 'notSet';

export class AppLockError extends Error {
  constructor(readonly problem: AppLockProblem) {
    super(problem);
    this.name = 'AppLockError';
  }
}

export type LockDeps = Pick<AppDeps, 'registry' | 'clock'>;

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');

function fromHex(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function hashPin(
  pin: string,
  salt: Uint8Array,
  iterations: number,
  pbkdf2: Pbkdf2 = pbkdf2Js,
): Promise<string> {
  return toHex(await pbkdf2(utf8ToBytes(pin), salt, iterations, 32));
}

/** Compares without stopping at the first difference. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** Seconds to wait after this many wrong PINs: none for the first 5, then 30 s doubling. */
export function lockWaitSeconds(failures: number): number {
  if (failures < FREE_TRIES) return 0;
  return Math.min(FIRST_WAIT_SECONDS * 2 ** (failures - FREE_TRIES), MAX_WAIT_SECONDS);
}

/** True when the app has been away at least `lockAfterSeconds` (0 locks on every return). */
export function locksOnReturn(
  awaySince: number | null,
  now: number,
  lockAfterSeconds: LockAfterSeconds,
): boolean {
  if (awaySince === null) return false;
  return now - awaySince >= lockAfterSeconds * 1000;
}

/**
 * The stored lock, or null when the lock is off. The registry returns null for a record it
 * cannot read: on web anyone with the browser's tools can remove it anyway (the lock only hides
 * the screen there), and on Android the registry is private to the app.
 */
export async function appLock(deps: LockDeps): Promise<AppLock | null> {
  return (await deps.registry.load()).appLock;
}

function checkNewPin(pin: string, confirm: string): void {
  if (!PinSchema.safeParse(pin).success) throw new AppLockError('pinFormat');
  if (pin !== confirm) throw new AppLockError('pinMismatch');
}

async function newSecret(pin: string, crypto: LockCrypto) {
  const iterations = crypto.iterations ?? PIN_ITERATIONS;
  const salt = crypto.randomBytes(16);
  return {
    hash: await hashPin(pin, salt, iterations, crypto.pbkdf2),
    salt: toHex(salt),
    iterations,
  };
}

export interface TurnOnAppLock {
  pin: string;
  confirm: string;
  lockAfterSeconds?: LockAfterSeconds;
  biometrics?: boolean;
}

/** Turns the lock on with a new PIN, entered twice (D11). */
export async function turnOnAppLock(
  deps: LockDeps,
  crypto: LockCrypto,
  input: TurnOnAppLock,
): Promise<AppLock> {
  checkNewPin(input.pin, input.confirm);
  const lock: AppLock = {
    format: 1,
    ...(await newSecret(input.pin, crypto)),
    biometrics: input.biometrics ?? false,
    lockAfterSeconds: input.lockAfterSeconds ?? DEFAULT_LOCK_AFTER,
    failures: 0,
    waitUntil: null,
  };
  await deps.registry.update({ appLock: lock });
  return lock;
}

export type PinCheck =
  | { ok: true }
  /** `waitUntil` is set while no PIN is checked; `triesLeft` counts down to the first wait. */
  | { ok: false; waitUntil: UtcTimestamp | null; triesLeft: number };

/**
 * Checks a PIN against the stored hash. A wrong PIN is counted in the registry, so the wait
 * survives a restart; nothing is ever erased (plan, PR B). While a wait runs, no PIN is checked.
 */
export async function checkPin(deps: LockDeps, crypto: LockCrypto, pin: string): Promise<PinCheck> {
  const lock = await appLock(deps);
  if (!lock) throw new AppLockError('notSet');
  const now = deps.clock.now();
  if (lock.waitUntil !== null && Date.parse(now) < Date.parse(lock.waitUntil)) {
    return { ok: false, waitUntil: lock.waitUntil, triesLeft: 0 };
  }
  const hash = await hashPin(pin, fromHex(lock.salt), lock.iterations, crypto.pbkdf2);
  if (sameHex(hash, lock.hash)) {
    if (lock.failures !== 0 || lock.waitUntil !== null) {
      await deps.registry.update({ appLock: { ...lock, failures: 0, waitUntil: null } });
    }
    return { ok: true };
  }
  const failures = lock.failures + 1;
  const wait = lockWaitSeconds(failures);
  const waitUntil = wait === 0 ? null : new Date(Date.parse(now) + wait * 1000).toISOString();
  await deps.registry.update({ appLock: { ...lock, failures, waitUntil } });
  return { ok: false, waitUntil, triesLeft: Math.max(FREE_TRIES - failures, 0) };
}

/** A biometric unlock (D12) clears the wrong-PIN count, as a correct PIN does. */
export async function biometricUnlocked(deps: LockDeps): Promise<void> {
  const lock = await appLock(deps);
  if (lock && (lock.failures !== 0 || lock.waitUntil !== null)) {
    await deps.registry.update({ appLock: { ...lock, failures: 0, waitUntil: null } });
  }
}

async function requirePin(deps: LockDeps, crypto: LockCrypto, pin: string): Promise<AppLock> {
  const result = await checkPin(deps, crypto, pin);
  if (!result.ok) throw new AppLockError('wrongPin');
  return (await appLock(deps))!;
}

/** Turning the lock off needs the current PIN. */
export async function turnOffAppLock(deps: LockDeps, crypto: LockCrypto, pin: string) {
  await requirePin(deps, crypto, pin);
  await deps.registry.update({ appLock: null });
}

/** Changing the PIN needs the current one; the other choices are kept. */
export async function changePin(
  deps: LockDeps,
  crypto: LockCrypto,
  input: { current: string; pin: string; confirm: string },
): Promise<AppLock> {
  checkNewPin(input.pin, input.confirm);
  const lock = await requirePin(deps, crypto, input.current);
  const next: AppLock = { ...lock, ...(await newSecret(input.pin, crypto)) };
  await deps.registry.update({ appLock: next });
  return next;
}

/** When to lock on return, and biometrics; the user is already inside the unlocked app. */
export async function changeAppLockOptions(
  deps: LockDeps,
  options: { lockAfterSeconds?: LockAfterSeconds; biometrics?: boolean },
): Promise<AppLock> {
  const lock = await appLock(deps);
  if (!lock) throw new AppLockError('notSet');
  const next: AppLock = { ...lock, ...options };
  await deps.registry.update({ appLock: next });
  return next;
}
