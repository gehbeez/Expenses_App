// Dashboard framework v2 (PR 14-3): the filter codec both apps use for a dashboard's address.
import { describe, expect, it } from 'vitest';
import {
  BUDGET_DASHBOARD_RULES,
  DASHBOARDS,
  PERIOD_DASHBOARD_RULES,
  STATISTICS_DASHBOARD_RULES,
  dashboardFilterParams,
  dashboardFiltersOf,
  isLocalDate,
} from '../src/index.ts';

describe('dashboard filters in the address', () => {
  it('leaves defaults out, so a dashboard opened plainly keeps a plain address', () => {
    expect(
      dashboardFilterParams(
        { range: { kind: 'thisMonth' }, currency: null },
        PERIOD_DASHBOARD_RULES,
      ),
    ).toEqual({});
    expect(
      dashboardFilterParams(
        { range: { kind: 'thisMonth' }, currency: null, extra: { unit: 'day' } },
        STATISTICS_DASHBOARD_RULES,
      ),
    ).toEqual({});
  });

  it('round-trips presets, custom ranges, currency, month, extra choices and wallets', () => {
    const cases = [
      { range: { kind: 'allTime' as const }, currency: 'USD' as const },
      {
        range: { kind: 'custom' as const, period: { from: '2026-01-01', to: '2026-03-31' } },
        currency: null,
      },
    ];
    for (const filters of cases) {
      const params = dashboardFilterParams(filters, PERIOD_DASHBOARD_RULES);
      expect(dashboardFiltersOf(params, PERIOD_DASHBOARD_RULES)).toEqual(filters);
    }
    const stats = {
      range: { kind: 'last3Months' as const },
      currency: 'SAR' as const,
      extra: { unit: 'week' },
      walletIds: ['0190e4a0-0000-7000-8000-000000000001'],
    };
    expect(
      dashboardFiltersOf(
        dashboardFilterParams(stats, STATISTICS_DASHBOARD_RULES),
        STATISTICS_DASHBOARD_RULES,
      ),
    ).toEqual(stats);
    const month = { range: { kind: 'month' as const }, currency: null, month: '2026-11' };
    expect(
      dashboardFiltersOf(
        dashboardFilterParams(month, BUDGET_DASHBOARD_RULES),
        BUDGET_DASHBOARD_RULES,
      ),
    ).toEqual(month);
  });

  it('falls back to defaults for anything malformed, never guessing', () => {
    const read = (params: Record<string, string>) =>
      dashboardFiltersOf(params, STATISTICS_DASHBOARD_RULES);
    const plain = { range: { kind: 'thisMonth' }, currency: null, extra: { unit: 'day' } };
    expect(read({ range: 'lastDecade' })).toEqual(plain);
    expect(read({ range: 'custom', from: '2026-03-01' })).toEqual(plain);
    expect(read({ range: 'custom', from: '2026-03-01', to: '2026-02-01' })).toEqual(plain);
    expect(read({ range: 'custom', from: '2026-02-30', to: '2026-03-01' })).toEqual(plain);
    expect(read({ currency: 'sar' })).toEqual(plain);
    expect(read({ unit: 'hour' })).toEqual(plain);
    expect(read({ month: '2026-13', wallets: 'x,y' })).toEqual(plain);
  });

  it('checks real calendar dates and lists every dashboard once', () => {
    expect(isLocalDate('2028-02-29')).toBe(true);
    expect(isLocalDate('2026-02-29')).toBe(false);
    expect(new Set(Object.values(DASHBOARDS)).size).toBe(Object.keys(DASHBOARDS).length);
  });
});
