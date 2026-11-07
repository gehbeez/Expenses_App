'use client';

import { useLanguage } from '../language/LanguageProvider.tsx';
import { Button } from './Button.tsx';

/**
 * ScreenError contract (EP-071): a screen's data could not load. The message is announced,
 * and Retry reloads only that screen's data; nothing is written.
 */
export function ScreenError({ message, onRetry }: { message: string; onRetry: () => void }) {
  const { t } = useLanguage();
  return (
    <div className="screen-error" data-testid="screen-error">
      <p className="field-error" role="alert">
        {message}
      </p>
      <Button onClick={onRetry}>{t('common.retry')}</Button>
    </div>
  );
}
