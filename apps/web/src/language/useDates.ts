'use client';

import { hijriDates } from '@expense-planner/application';
import type { DateOptions } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useApp } from '../app-state/AppProvider.tsx';

/**
 * EP-096: how dates are shown for the open profile: with `hijri`, each date also shows its Hijri
 * date. Read from the profile's settings, refreshed with every settings change.
 */
export function useDates(): DateOptions {
  const { app } = useApp();
  const active = app.status === 'ready' ? app.active : null;
  const { data } = useQuery({
    queryKey: ['settings', 'hijri', active?.profile.id ?? null],
    queryFn: () => (active ? hijriDates(active.session) : false),
    enabled: active !== null,
  });
  return useMemo(() => ({ hijri: data === true }), [data]);
}
