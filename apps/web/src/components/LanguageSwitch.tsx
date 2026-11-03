'use client';

import { LANGUAGES } from '@expense-planner/ui';
import { useLanguage } from '../language/LanguageProvider.tsx';

/** Temporary language switch on More until S16 Settings ships (EP-024). */
export function LanguageSwitch() {
  const { language, setLanguage, t } = useLanguage();
  return (
    <fieldset className="card language-switch">
      <legend className="card-title">{t('language.title')}</legend>
      <div className="segmented">
        {LANGUAGES.map((option) => (
          <button
            key={option}
            type="button"
            lang={option}
            className="segment"
            aria-pressed={language === option}
            onClick={() => setLanguage(option)}
          >
            {t(`language.${option}`)}
          </button>
        ))}
      </div>
      <p className="hint">{t('language.temporary')}</p>
    </fieldset>
  );
}
