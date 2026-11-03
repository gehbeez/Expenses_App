'use client';

import { SCREENS, type ScreenId } from '@expense-planner/ui';
import { useLanguage } from '../language/LanguageProvider.tsx';

/** Stand-in for a screen delivered by a later backlog item; carries its screen ID. */
export function PlaceholderScreen({
  screen,
  children,
}: {
  screen: ScreenId;
  children?: React.ReactNode;
}) {
  const { t } = useLanguage();
  const info = SCREENS[screen];
  return (
    <section className="screen" data-screen-id={screen} aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t(info.titleKey)}
      </h1>
      <p className="screen-id">{screen}</p>
      {children}
      <p className="screen-body">{t('placeholder.body', { item: info.backlogItem })}</p>
    </section>
  );
}
