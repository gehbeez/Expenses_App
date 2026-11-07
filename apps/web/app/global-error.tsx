'use client';

import { DEFAULT_LANGUAGE, directionOf, translate, type Language } from '@expense-planner/ui';
import { REGISTRY_KEYS } from '../src/services/webServices.ts';
import { THEME_CSS } from '../src/theme.ts';
import './globals.css';

function savedLanguage(): Language {
  try {
    return window.localStorage.getItem(REGISTRY_KEYS.language) === 'ar' ? 'ar' : 'en';
  } catch {
    return DEFAULT_LANGUAGE;
  }
}

/**
 * The root layout itself failed (EP-071). It replaces the whole document, outside every
 * provider, so it reads the saved language directly and carries its own theme.
 */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  const language = savedLanguage();
  const t = (key: Parameters<typeof translate>[1]) => translate(language, key);
  return (
    <html lang={language} dir={directionOf(language)}>
      <head>
        <style dangerouslySetInnerHTML={{ __html: THEME_CSS }} />
      </head>
      <body>
        <main className="startup" data-testid="global-error">
          <h1>{t('error.page.title')}</h1>
          <p>{t('error.page.body')}</p>
          <button type="button" className="button-primary" onClick={reset}>
            {t('common.retry')}
          </button>
        </main>
      </body>
    </html>
  );
}
