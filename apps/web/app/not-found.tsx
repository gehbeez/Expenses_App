'use client';

import { useLanguage } from '../src/language/LanguageProvider.tsx';
import { LinkButton } from '../src/components/Button.tsx';

/** An address the app does not have (EP-071), translated, inside the app shell. */
export default function NotFound() {
  const { t } = useLanguage();
  return (
    <section className="screen" data-testid="not-found" aria-labelledby="not-found-title">
      <h1 id="not-found-title" className="screen-title">
        {t('notFound.title')}
      </h1>
      <p className="screen-body">{t('notFound.body')}</p>
      <div className="actions actions-start">
        <LinkButton kind="primary" href="/">
          {t('error.page.home')}
        </LinkButton>
      </div>
    </section>
  );
}
