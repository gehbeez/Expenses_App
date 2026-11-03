import { ensureDirection, switchLanguage } from '../src/language/direction.ts';
import { fakeHost } from './helpers.tsx';

describe('ensureDirection (ADR-013 startup check)', () => {
  it('does nothing when the native direction already matches', () => {
    const { host, calls } = fakeHost(true);
    expect(ensureDirection('ar', host)).toBe(false);
    expect(calls).toEqual([]);
  });

  it('sets the direction and restarts when it disagrees', () => {
    const { host, calls } = fakeHost(false);
    expect(ensureDirection('ar', host)).toBe(true);
    expect(calls).toEqual(['setRTL:true', 'restart']);
  });
});

describe('switchLanguage (ADR-013)', () => {
  it('does nothing for the current language', async () => {
    const { host, calls } = fakeHost(false);
    const save = jest.fn(() => Promise.resolve());
    const confirmRestart = jest.fn(() => Promise.resolve(true));
    expect(await switchLanguage({ current: 'en', next: 'en', host, save, confirmRestart })).toBe(
      'none',
    );
    expect(confirmRestart).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('saves nothing when the user cancels the restart', async () => {
    const { host, calls } = fakeHost(false);
    const save = jest.fn(() => Promise.resolve());
    const result = await switchLanguage({
      current: 'en',
      next: 'ar',
      host,
      save,
      confirmRestart: () => Promise.resolve(false),
    });
    expect(result).toBe('cancelled');
    expect(save).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('saves first, then sets the direction and restarts', async () => {
    const { host, calls } = fakeHost(true);
    const save = jest.fn((language: string) => {
      calls.push(`save:${language}`);
      return Promise.resolve();
    });
    const result = await switchLanguage({
      current: 'ar',
      next: 'en',
      host,
      save,
      confirmRestart: () => Promise.resolve(true),
    });
    expect(result).toBe('restarting');
    expect(calls).toEqual(['save:en', 'setRTL:false', 'restart']);
  });
});
