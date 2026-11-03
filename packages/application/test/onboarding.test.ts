import { describe, expect, it } from 'vitest';
import {
  ChangeEvents,
  OnboardingError,
  changeLanguage,
  createFirstWallet,
  createLocalProfile,
  currencyDecimals,
  previewOpeningBalance,
  profileFormError,
  startApp,
} from '../src/index.ts';
import { makeDeps, uuid } from './fakes.ts';

const form = { name: ' Sara ', locale: 'en' as const, baseCurrency: 'SAR' };

describe('startApp', () => {
  it('gives a new device an id once and asks for onboarding', async () => {
    const { deps, registry } = makeDeps();
    const first = await startApp(deps);
    expect(first).toEqual({ deviceId: uuid(1), language: null, active: null });
    const second = await startApp(deps);
    expect(second.deviceId).toBe(uuid(1));
    expect(registry.writes).toEqual([{ deviceId: uuid(1) }]);
  });

  it('opens the active profile and repairs the registry language from it', async () => {
    const { deps, registry } = makeDeps();
    const { deviceId } = await startApp(deps);
    await createLocalProfile(deps, deviceId, { ...form, locale: 'ar' });
    registry.state.language = 'en'; // drifted copy
    const started = await startApp(deps);
    expect(started.active?.profile.locale).toBe('ar');
    expect(started.language).toBe('ar');
    expect(registry.state.language).toBe('ar');
  });

  it('finishes a profile that was committed before the registry was updated', async () => {
    const { deps, registry, opener } = makeDeps();
    const { deviceId } = await startApp(deps);
    await createLocalProfile(deps, deviceId, form);
    // Simulate a crash between the profile commit and the registry update.
    registry.state = { ...registry.state, activeProfileId: null, pendingProfileId: uuid(2) };
    const started = await startApp(deps);
    expect(started.active?.profile.id).toBe(uuid(2));
    expect(registry.state).toMatchObject({ activeProfileId: uuid(2), pendingProfileId: null });
    expect(opener.databases.size).toBe(1);
  });

  it('keeps a reserved profile id when its database has no profile yet', async () => {
    const { deps, registry } = makeDeps();
    await startApp(deps);
    registry.state.pendingProfileId = uuid(9);
    const started = await startApp(deps);
    expect(started.active).toBeNull();
    expect(registry.state.pendingProfileId).toBe(uuid(9));
  });
});

describe('createLocalProfile (S01)', () => {
  it('reserves the id, creates the profile, then makes it active', async () => {
    const { deps, registry, emitted } = makeDeps('Asia/Kuwait');
    const { deviceId } = await startApp(deps);
    const { profile } = await createLocalProfile(deps, deviceId, form);
    expect(profile).toMatchObject({
      id: uuid(2),
      name: 'Sara',
      locale: 'en',
      baseCurrency: 'SAR',
      timeZone: 'Asia/Kuwait',
    });
    expect(registry.writes.slice(1)).toEqual([
      { pendingProfileId: uuid(2) },
      { activeProfileId: uuid(2), pendingProfileId: null, language: 'en' },
    ]);
    expect(emitted).toEqual([['profile', 'categories', 'settings']]);
  });

  it('stores an empty name as null', async () => {
    const { deps } = makeDeps();
    const { deviceId } = await startApp(deps);
    const { profile } = await createLocalProfile(deps, deviceId, { ...form, name: '   ' });
    expect(profile.name).toBeNull();
  });

  it('rejects a long name or an unknown currency before writing anything', async () => {
    const { deps, registry, opener } = makeDeps();
    const { deviceId } = await startApp(deps);
    const failures = [
      { ...form, name: 'x'.repeat(81) },
      { ...form, baseCurrency: 'XYZ' },
      { ...form, baseCurrency: 'sar' },
    ];
    const fields: string[] = [];
    for (const bad of failures) {
      const error = await createLocalProfile(deps, deviceId, bad).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(OnboardingError);
      fields.push((error as OnboardingError).field);
    }
    expect(fields).toEqual(['name', 'currency', 'currency']);
    expect(opener.opens).toEqual([]);
    expect(registry.state.pendingProfileId).toBeNull();
  });

  it('resumes with the same id after a failed attempt and never creates two profiles', async () => {
    const { deps, registry, opener } = makeDeps();
    const { deviceId } = await startApp(deps);
    opener.failNextOpen = true;
    await expect(createLocalProfile(deps, deviceId, form)).rejects.toThrow('disk full');
    expect(registry.state).toMatchObject({ pendingProfileId: uuid(2), activeProfileId: null });
    const { profile } = await createLocalProfile(deps, deviceId, form);
    expect(profile.id).toBe(uuid(2));
    const again = await createLocalProfile(deps, deviceId, { ...form, name: 'Other' });
    expect(again.profile.name).toBe('Sara');
    expect(opener.databases.size).toBe(1);
  });

  it('reports form problems for the screen', () => {
    expect(profileFormError({ name: '', baseCurrency: 'SAR' })).toBeNull();
    expect(profileFormError({ name: 'ب'.repeat(80), baseCurrency: 'KWD' })).toBeNull();
    expect(profileFormError({ name: 'x'.repeat(81), baseCurrency: 'SAR' })).toBe('name');
    expect(profileFormError({ name: '', baseCurrency: '' })).toBe('currency');
  });
});

describe('createFirstWallet', () => {
  async function onboarded(currency = 'SAR') {
    const setup = makeDeps();
    const { deviceId } = await startApp(setup.deps);
    const active = await createLocalProfile(setup.deps, deviceId, {
      ...form,
      baseCurrency: currency,
    });
    setup.emitted.length = 0;
    return { ...setup, active };
  }

  it('posts the opening balance in minor units of the base currency', async () => {
    const { deps, opener, active, emitted } = await onboarded();
    const wallet = await createFirstWallet(deps, active, {
      name: ' Cash ',
      openingBalance: '1250.5',
    });
    expect(wallet).toMatchObject({ name: 'Cash', currency: 'SAR', type: 'cash' });
    const [created] = opener.databases.get(active.profile.id)?.walletCreates ?? [];
    expect(created?.input).toMatchObject({
      openingMinor: 125050,
      occurredAt: '2026-11-03T21:30:00.000Z',
      occurredTz: 'Asia/Riyadh',
      occurredLocalDate: '2026-11-04', // 00:30 in Riyadh (ADR-005)
    });
    expect(emitted).toEqual([['wallets', 'ledger']]);
  });

  it('accepts an empty or negative opening balance and three-decimal currencies', async () => {
    const sar = await onboarded();
    await createFirstWallet(sar.deps, sar.active, { name: 'Card', openingBalance: '-300' });
    expect(
      sar.opener.databases.get(sar.active.profile.id)?.walletCreates[0]?.input.openingMinor,
    ).toBe(-30000);
    const kwd = await onboarded('KWD');
    await createFirstWallet(kwd.deps, kwd.active, { name: 'Cash', openingBalance: '' });
    await createFirstWallet(kwd.deps, kwd.active, { name: 'Cash', openingBalance: '' });
    const db = kwd.opener.databases.get(kwd.active.profile.id);
    expect(db?.walletCreates.map((c) => c.input.openingMinor)).toEqual([0]);
    const kwd2 = await onboarded('KWD');
    await createFirstWallet(kwd2.deps, kwd2.active, { name: 'Cash', openingBalance: '1.234' });
    expect(
      kwd2.opener.databases.get(kwd2.active.profile.id)?.walletCreates[0]?.input.openingMinor,
    ).toBe(1234);
  });

  it('returns the existing wallet on a repeated tap and posts nothing more', async () => {
    const { deps, opener, active } = await onboarded();
    const first = await createFirstWallet(deps, active, { name: 'Cash', openingBalance: '10' });
    const second = await createFirstWallet(deps, active, { name: 'Cash', openingBalance: '10' });
    expect(second.id).toBe(first.id);
    expect(opener.databases.get(active.profile.id)?.walletCreates).toHaveLength(1);
  });

  it('rejects a bad name or amount without posting', async () => {
    const { deps, opener, active } = await onboarded();
    const cases = [
      [{ name: ' ', openingBalance: '' }, 'walletName'],
      [{ name: 'x'.repeat(81), openingBalance: '' }, 'walletName'],
      [{ name: 'Cash', openingBalance: '12.345' }, 'openingBalance'],
      [{ name: 'Cash', openingBalance: 'abc' }, 'openingBalance'],
      [{ name: 'Cash', openingBalance: '1,000' }, 'openingBalance'],
    ] as const;
    for (const [input, field] of cases) {
      const error = await createFirstWallet(deps, active, input).catch((e: unknown) => e);
      expect((error as OnboardingError).field, JSON.stringify(input)).toBe(field);
    }
    expect(opener.databases.get(active.profile.id)?.walletCreates).toEqual([]);
  });
});

describe('changeLanguage (ADR-013, AT-09)', () => {
  it('updates the profile first, then the registry, and leaves wallets alone', async () => {
    const { deps, registry, opener } = makeDeps();
    const { deviceId } = await startApp(deps);
    const active = await createLocalProfile(deps, deviceId, form);
    await createFirstWallet(deps, active, { name: 'Cash', openingBalance: '5' });
    const db = opener.databases.get(active.profile.id);
    const walletsBefore = structuredClone(db?.wallets);

    const updated = await changeLanguage(deps, active, 'ar');
    expect(updated).toMatchObject({ locale: 'ar', version: 1 });
    expect(registry.state.language).toBe('ar');
    const back = await changeLanguage(deps, { ...active, profile: updated! }, 'en');
    expect(back).toMatchObject({ locale: 'en', version: 2 });
    expect(db?.wallets).toEqual(walletsBefore);
  });

  it('does not write the profile when the language is unchanged', async () => {
    const { deps } = makeDeps();
    const { deviceId } = await startApp(deps);
    const active = await createLocalProfile(deps, deviceId, form);
    expect((await changeLanguage(deps, active, 'en'))?.version).toBe(0);
  });

  it('writes only the registry during onboarding', async () => {
    const { deps, registry, emitted } = makeDeps();
    await startApp(deps);
    expect(await changeLanguage(deps, null, 'ar')).toBeNull();
    expect(registry.state.language).toBe('ar');
    expect(emitted).toEqual([['profile', 'settings']]);
  });
});

describe('ChangeEvents (ADR-015)', () => {
  it('delivers to subscribers until they unsubscribe', () => {
    const events = new ChangeEvents();
    const seen: string[][] = [];
    const stop = events.subscribe((e) => seen.push([...e]));
    events.emit(['wallets']);
    stop();
    events.emit(['ledger']);
    expect(seen).toEqual([['wallets']]);
  });
});

describe('opening balance preview', () => {
  it('follows the currency exponent and returns null for invalid input', () => {
    expect(previewOpeningBalance('-87.25', 'SAR')).toBe(-8725);
    expect(previewOpeningBalance('', 'SAR')).toBe(0);
    expect(previewOpeningBalance('12.345', 'SAR')).toBeNull();
    expect(previewOpeningBalance('12.345', 'KWD')).toBe(12345);
    expect(previewOpeningBalance('-', 'SAR')).toBeNull();
    expect([currencyDecimals('JPY'), currencyDecimals('SAR'), currencyDecimals('BHD')]).toEqual([
      0, 2, 3,
    ]);
  });
});
