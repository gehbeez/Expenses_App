'use client';

import { MORE_ITEMS, SCREENS } from '@expense-planner/ui';
import Link from 'next/link';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { LanguageSwitch } from './LanguageSwitch.tsx';

export function MoreHub() {
  const { t } = useLanguage();
  return (
    <section className="screen" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('more.title')}
      </h1>
      <ul className="menu card">
        {MORE_ITEMS.map((item) => (
          <li key={item.screen}>
            <Link href={item.path} className="menu-link">
              <span>{t(SCREENS[item.screen].titleKey)}</span>
              <span className="screen-id">{item.screen}</span>
            </Link>
          </li>
        ))}
      </ul>
      <LanguageSwitch />
    </section>
  );
}
