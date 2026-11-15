// EP-029 app lock: PIN rules (D11), wrong-PIN waits, lock on return, Reset data clears it (D14).
import { describe, expect, it } from 'vitest';
import {
  AppLockError,
  biometricUnlocked,
  changeAppLockOptions,
  changePin,
  checkPin,
  lockWaitSeconds,
  locksOnReturn,
  resetData,
  turnOffAppLock,
  turnOnAppLock,
  type LockCrypto,
} from '../src/index.ts';
import { makeDeps } from './fakes.ts';

let seed = 1;
const crypto: LockCrypto = {
  randomBytes: (n) => new Uint8Array(n).map(() => seed++ % 256),
  iterations: 10_000,
};

function setup() {
  const ctx = makeDeps();
  let now = Date.parse('2026-11-15T10:00:00.000Z');
  const deps = { ...ctx.deps, clock: { now: () => new Date(now).toISOString() } };
  return { ...ctx, deps, advance: (s: number) => (now += s * 1000) };
}

const problem = (p: Promise<unknown>) =>
  p.then(
    () => 'none',
    (e: unknown) => (e instanceof AppLockError ? e.problem : 'other'),
  );

describe('turning the lock on', () => {
  it('stores only a salted hash, with the defaults', async () => {
    const { deps, registry } = setup();
    const lock = await turnOnAppLock(deps, crypto, { pin: '2468', confirm: '2468' });
    expect(registry.state.appLock).toEqual(lock);
    expect(JSON.stringify(lock)).not.toContain('2468');
    expect(lock).toMatchObject({ biometrics: false, lockAfterSeconds: 60, failures: 0 });
    expect(lock.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(lock.salt).toMatch(/^[0-9a-f]{32}$/);
  });

  it('accepts 4 to 8 digits entered twice, and nothing else', async () => {
    const { deps, registry } = setup();
    for (const pin of ['123', '123456789', '12a4', ' 1234', '١٢٣٤']) {
      expect(await problem(turnOnAppLock(deps, crypto, { pin, confirm: pin }))).toBe('pinFormat');
    }
    expect(await problem(turnOnAppLock(deps, crypto, { pin: '1234', confirm: '1235' }))).toBe(
      'pinMismatch',
    );
    expect(registry.state.appLock).toBeNull();
    await turnOnAppLock(deps, crypto, { pin: '12345678', confirm: '12345678' });
    expect(await checkPin(deps, crypto, '12345678')).toEqual({ ok: true });
  });

  it('gives two locks with the same PIN different salts and hashes', async () => {
    const a = setup();
    const b = setup();
    const one = await turnOnAppLock(a.deps, crypto, { pin: '1111', confirm: '1111' });
    const two = await turnOnAppLock(b.deps, crypto, { pin: '1111', confirm: '1111' });
    expect(one.salt).not.toBe(two.salt);
    expect(one.hash).not.toBe(two.hash);
  });
});

describe('unlocking', () => {
  it('counts wrong PINs and waits 30 s after the fifth, doubling, capped at an hour', async () => {
    const { deps, registry, advance } = setup();
    await turnOnAppLock(deps, crypto, { pin: '2468', confirm: '2468' });
    for (const left of [4, 3, 2, 1]) {
      expect(await checkPin(deps, crypto, '0000')).toEqual({
        ok: false,
        waitUntil: null,
        triesLeft: left,
      });
    }
    const fifth = await checkPin(deps, crypto, '0000');
    expect(fifth).toEqual({ ok: false, waitUntil: '2026-11-15T10:00:30.000Z', triesLeft: 0 });
    // While waiting, even the right PIN is not checked, and the count does not change.
    expect(await checkPin(deps, crypto, '2468')).toMatchObject({ ok: false });
    expect(registry.state.appLock?.failures).toBe(5);
    advance(30);
    expect(await checkPin(deps, crypto, '0000')).toMatchObject({
      waitUntil: '2026-11-15T10:01:30.000Z',
    });
    advance(60);
    expect(await checkPin(deps, crypto, '2468')).toEqual({ ok: true });
    expect(registry.state.appLock).toMatchObject({ failures: 0, waitUntil: null });
    expect([0, 4, 5, 6, 7, 12, 50].map(lockWaitSeconds)).toEqual([0, 0, 30, 60, 120, 3600, 3600]);
  });

  it('keeps the count in the registry, so a restart does not reset it', async () => {
    const { deps, registry } = setup();
    await turnOnAppLock(deps, crypto, { pin: '2468', confirm: '2468' });
    await checkPin(deps, crypto, '1111');
    await checkPin(deps, crypto, '1111');
    expect(registry.state.appLock?.failures).toBe(2);
  });

  it('never erases anything after wrong PINs', async () => {
    const { deps, registry, advance } = setup();
    await turnOnAppLock(deps, crypto, { pin: '2468', confirm: '2468' });
    for (let i = 0; i < 12; i++) {
      await checkPin(deps, crypto, '1111');
      advance(3600);
    }
    expect(registry.state.appLock).not.toBeNull();
    expect(await checkPin(deps, crypto, '2468')).toEqual({ ok: true });
  });

  it('clears the count after a biometric unlock', async () => {
    const { deps, registry } = setup();
    await turnOnAppLock(deps, crypto, { pin: '2468', confirm: '2468', biometrics: true });
    await checkPin(deps, crypto, '1111');
    await biometricUnlocked(deps);
    expect(registry.state.appLock?.failures).toBe(0);
  });
});

describe('changing the lock', () => {
  it('needs the current PIN to turn it off or change the PIN', async () => {
    const { deps, registry } = setup();
    await turnOnAppLock(deps, crypto, { pin: '2468', confirm: '2468', lockAfterSeconds: 300 });
    expect(await problem(turnOffAppLock(deps, crypto, '1111'))).toBe('wrongPin');
    expect(
      await problem(changePin(deps, crypto, { current: '1111', pin: '9999', confirm: '9999' })),
    ).toBe('wrongPin');
    await changePin(deps, crypto, { current: '2468', pin: '9999', confirm: '9999' });
    expect(registry.state.appLock?.lockAfterSeconds).toBe(300);
    expect(await checkPin(deps, crypto, '2468')).toMatchObject({ ok: false });
    expect(await checkPin(deps, crypto, '9999')).toEqual({ ok: true });
    await turnOffAppLock(deps, crypto, '9999');
    expect(registry.state.appLock).toBeNull();
  });

  it('changes when to lock and biometrics without the PIN', async () => {
    const { deps } = setup();
    await turnOnAppLock(deps, crypto, { pin: '2468', confirm: '2468' });
    const next = await changeAppLockOptions(deps, { lockAfterSeconds: 0, biometrics: true });
    expect(next).toMatchObject({ lockAfterSeconds: 0, biometrics: true });
    expect(await checkPin(deps, crypto, '2468')).toEqual({ ok: true });
  });

  it('is cleared by Reset data, the way back from a forgotten PIN (D14)', async () => {
    const { deps, registry } = setup();
    await turnOnAppLock(deps, crypto, { pin: '2468', confirm: '2468' });
    await resetData(deps, null);
    expect(registry.state.appLock).toBeNull();
  });
});

describe('lock on return', () => {
  it('locks once the app has been away for the chosen time', () => {
    const away = Date.parse('2026-11-15T10:00:00.000Z');
    expect(locksOnReturn(null, away + 1e9, 60)).toBe(false);
    expect(locksOnReturn(away, away, 0)).toBe(true);
    expect(locksOnReturn(away, away + 59_999, 60)).toBe(false);
    expect(locksOnReturn(away, away + 60_000, 60)).toBe(true);
    expect(locksOnReturn(away, away + 899_000, 900)).toBe(false);
  });
});
