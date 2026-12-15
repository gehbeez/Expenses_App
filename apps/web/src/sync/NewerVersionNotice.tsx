'use client';

import { useQuery } from '@tanstack/react-query';
import { heldForUpdate } from '@expense-planner/application';
import { useServices } from '../app-state/AppProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';

/**
 * ADR-051: this device holds a newer app's copy of the record, so its own copy is read-only.
 * Shown on the record's screen until an app update stores the newer copy.
 */
export function NewerVersionNotice({ id }: { id: string }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const held = useQuery({
    queryKey: ['settings', 'heldForUpdate', id],
    queryFn: () => heldForUpdate(active, id),
  });
  if (held.data !== true) return null;
  return (
    <p className="card notice" role="note" data-testid="newer-version">
      {t('sync.newerVersion')}
    </p>
  );
}
