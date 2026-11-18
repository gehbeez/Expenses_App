'use client';

import { MORE_ITEMS, SCREENS } from '@expense-planner/ui';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ListGroup, ListLinkRow } from './ListRows.tsx';

/** The More hub: every destination that is not a tab, as one grouped list (Batch 2). */
export function MoreHub() {
  const { t } = useLanguage();
  return (
    <section className="screen" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('more.title')}
      </h1>
      <ListGroup>
        {MORE_ITEMS.map((item) => (
          <ListLinkRow
            key={item.screen}
            href={item.path}
            icon={item.icon}
            label={t(SCREENS[item.screen].titleKey)}
            dataMore={item.screen}
          />
        ))}
      </ListGroup>
    </section>
  );
}
