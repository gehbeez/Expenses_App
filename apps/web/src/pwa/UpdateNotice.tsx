'use client';

import { useSyncExternalStore } from 'react';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { Button } from '../components/Button.tsx';
import { applyUpdate, subscribePwa, updateWaiting } from './pwa.ts';

/** EP-031: "A new version is ready" with Reload. It never reloads by itself. */
export function UpdateNotice() {
  const { t } = useLanguage();
  const waiting = useSyncExternalStore(subscribePwa, updateWaiting, () => false);
  if (!waiting) return null;
  return (
    <div className="update-notice" role="status" data-testid="update-notice">
      <span>{t('pwa.update')}</span>
      <Button kind="primary" onClick={applyUpdate}>
        {t('pwa.reload')}
      </Button>
    </div>
  );
}
