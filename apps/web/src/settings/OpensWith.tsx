'use client';

import { homePreferences, saveHomePreferences } from '@expense-planner/application';
import { PREFERRED_DASHBOARDS, SCREENS, preferredDashboardPath } from '@expense-planner/ui';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useServices } from '../app-state/AppProvider.tsx';
import { ListControlRow } from '../components/ListRows.tsx';
import { useFormFactor } from '../dashboard/homeLayout.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';

/**
 * S16 General, "Opens with" (F-15.16; owner, 2026-12-24, D1 to D4): Home or a dashboard, for this
 * form factor (D2). Saved in the Home preferences record, which syncs; display only.
 */
export function OpensWithRow({ onFailed }: { onFailed: () => void }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const formFactor = useFormFactor();
  const prefs = useQuery({
    queryKey: ['settings', 'opensWith', formFactor],
    queryFn: () => homePreferences(active, formFactor),
  });
  const change = useMutation({
    mutationFn: async (screen: string | null) => {
      // Read again, so a change made meanwhile (another tab, a sync) is not a conflict here.
      const current = await homePreferences(active, formFactor);
      return saveHomePreferences(deps, active, current, { preferredDashboard: screen });
    },
    onSuccess: () => void prefs.refetch(),
    onError: onFailed,
  });
  if (!prefs.data) return null;
  const stored = change.isPending ? change.variables : prefs.data.preferredDashboard;
  // A screen this app does not offer opens Home, so it shows as Home (ADR-018).
  const value = preferredDashboardPath(stored) ? (stored ?? '') : '';
  return (
    <ListControlRow
      icon="home"
      testId="settings-opens-with"
      label={
        <label className="label" htmlFor="opens-with">
          {t('settings.opensWith')}
        </label>
      }
      hint={
        <span id="opens-with-hint">
          {t('settings.opensWith.hint')}{' '}
          {t(formFactor === 'desktop' ? 'settings.opensWith.desktop' : 'settings.opensWith.phone')}
        </span>
      }
    >
      <select
        id="opens-with"
        className="input"
        value={value}
        aria-describedby="opens-with-hint"
        disabled={change.isPending}
        onChange={(e) => change.mutate(e.target.value === '' ? null : e.target.value)}
      >
        <option value="">{t('screen.S02')}</option>
        {PREFERRED_DASHBOARDS.map((d) => (
          <option key={d.screen} value={d.screen}>
            {t(SCREENS[d.screen].titleKey)}
          </option>
        ))}
      </select>
    </ListControlRow>
  );
}
