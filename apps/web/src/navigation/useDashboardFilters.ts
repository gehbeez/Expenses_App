'use client';

import {
  dashboardFilterParams,
  dashboardFiltersOf,
  type DashboardFilterRules,
  type DashboardFilters,
} from '@expense-planner/application';
import { useRouter } from 'next/navigation';
import { useCallback, useMemo } from 'react';
import { screenHref, useScreenParams } from './screenParams.ts';
import type { ScreenName } from './screens.ts';

/**
 * Batch 14, PR 14-3: a dashboard's filters, kept in its address (ADR-046) through the shared codec
 * in packages/application. A change replaces the address, as S03's filters do, without a new history entry, so Back
 * still leaves the dashboard; a reload, a bookmark or a link opens it with the same filters.
 */
export function useDashboardFilters<K extends string>(
  screen: ScreenName,
  rules: DashboardFilterRules<K>,
): [DashboardFilters<K>, (next: DashboardFilters<K>) => void] {
  const router = useRouter();
  const params = useScreenParams(screen) as Record<string, string | undefined>;
  // `useScreenParams` gives a new object only when the address changes.
  const filters = useMemo(() => dashboardFiltersOf(params, rules), [params, rules]);
  const setFilters = useCallback(
    (next: DashboardFilters<K>) => {
      router.replace(screenHref(screen, dashboardFilterParams(next, rules) as never), {
        scroll: false,
      });
    },
    [router, screen, rules],
  );
  return [filters, setFilters];
}
