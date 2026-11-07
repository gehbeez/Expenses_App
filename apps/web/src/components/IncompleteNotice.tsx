'use client';

import { useLanguage } from '../language/LanguageProvider.tsx';

/**
 * Shown while a report leaves out records a newer app wrote (ADR-022, ADR-024, INV-D17), so
 * a partial figure never looks complete. Not dismissible (EP-049, D3).
 */
export function IncompleteNotice({ count }: { count: number | undefined }) {
  const { t } = useLanguage();
  if (!count) return null;
  return (
    <p className="card notice" role="status" data-testid="report-incomplete">
      {t('report.incomplete')}
    </p>
  );
}
