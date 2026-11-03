import { CURRENCY_CODES } from '@expense-planner/contracts';
import { describe, expect, it } from 'vitest';
import {
  PREFERRED_CURRENCIES,
  currencyOptions,
  filterCurrencies,
  pickerCurrencies,
} from '../src/index.ts';

describe('currency options', () => {
  it('lists every ISO 4217 code once, SAR first', () => {
    const options = currencyOptions('en');
    expect(options[0]?.code).toBe('SAR');
    expect(options.map((o) => o.code).sort()).toEqual([...CURRENCY_CODES].sort());
  });

  it('names currencies from bundled data in both languages (Hermes has no DisplayNames)', () => {
    expect(currencyOptions('en')[0]?.name).toBe('Saudi Riyal');
    expect(currencyOptions('ar')[0]?.name).toBe('ريال سعودي');
    expect(currencyOptions('ar').find((o) => o.code === 'KWD')?.name).toBe('دينار كويتي');
    for (const language of ['en', 'ar'] as const) {
      for (const option of currencyOptions(language)) {
        expect(option.name.trim(), option.code).not.toBe('');
      }
    }
  });

  it('filters by code or name, ignoring case', () => {
    const options = currencyOptions('en');
    expect(filterCurrencies(options, 'kwd').map((o) => o.code)).toEqual(['KWD']);
    expect(filterCurrencies(options, 'dinar').map((o) => o.code)).toContain('BHD');
    expect(filterCurrencies(options, '  ')).toHaveLength(options.length);
    expect(filterCurrencies(options, 'zzzz')).toEqual([]);
    const ar = currencyOptions('ar');
    expect(filterCurrencies(ar, 'ريال').map((o) => o.code)).toContain('SAR');
  });

  it('lists the preferred currencies until something is typed', () => {
    const options = currencyOptions('en');
    expect(pickerCurrencies(options, '').map((o) => o.code)).toEqual([...PREFERRED_CURRENCIES]);
    expect(pickerCurrencies(options, 'yen').map((o) => o.code)).toEqual(['JPY']);
    expect(pickerCurrencies(options, 'a').length).toBeLessThanOrEqual(40);
  });
});
