'use client';

import { useEffect, useRef } from 'react';
import { useLanguage } from '../src/language/LanguageProvider.tsx';
import { Button, LinkButton } from '../src/components/Button.tsx';

/**
 * A screen that failed to render (EP-071), translated instead of the framework default.
 * Shown inside the app shell, so navigation still works. Retry renders the screen again.
 */
export default function ScreenCrash({ reset }: { error: Error; reset: () => void }) {
  const { t } = useLanguage();
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  return (
    <section className="screen" data-testid="error-page" aria-labelledby="error-title">
      <h1 id="error-title" ref={heading} tabIndex={-1} className="screen-title">
        {t('error.page.title')}
      </h1>
      <p className="screen-body">{t('error.page.body')}</p>
      <div className="actions actions-start">
        <Button kind="primary" onClick={reset}>
          {t('common.retry')}
        </Button>
        <LinkButton href="/">{t('error.page.home')}</LinkButton>
      </div>
    </section>
  );
}
