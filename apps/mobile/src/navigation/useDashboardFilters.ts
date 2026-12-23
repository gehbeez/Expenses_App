import {
  dashboardFilterParams,
  dashboardFiltersOf,
  type DashboardFilterRules,
  type DashboardFilters,
} from '@expense-planner/application';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useMemo } from 'react';

/** Every parameter a dashboard's filters may use; a change clears the ones it leaves out. */
const KEYS = ['range', 'from', 'to', 'currency', 'month', 'unit', 'wallets'] as const;

/**
 * Batch 14, PR 14-3: a dashboard's filters, kept in its route parameters through the codec the web
 * app uses for its address (packages/application dashboardFilters.ts), as S03 keeps its filters.
 * Back leaves the dashboard; a link with parameters opens it with those filters.
 */
export function useDashboardFilters<K extends string>(
  rules: DashboardFilterRules<K>,
): [DashboardFilters<K>, (next: DashboardFilters<K>) => void] {
  const router = useRouter();
  const params = useLocalSearchParams<Record<string, string>>();
  const key = KEYS.map((k) => params[k] ?? '').join('|');
  // `key` holds every parameter the filters read, so the filters change only when one does.
  const filters = useMemo(
    () =>
      dashboardFiltersOf(
        Object.fromEntries(KEYS.map((k, i) => [k, key.split('|')[i] || undefined])),
        rules,
      ),
    [key, rules],
  );
  const setFilters = useCallback(
    (next: DashboardFilters<K>) => {
      const set = dashboardFilterParams(next, rules);
      router.setParams(Object.fromEntries(KEYS.map((k) => [k, set[k]])));
    },
    [router, rules],
  );
  return [filters, setFilters];
}
