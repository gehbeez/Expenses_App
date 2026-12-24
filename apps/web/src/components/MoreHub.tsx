'use client';

import { MORE_GROUPS, SCREENS } from '@expense-planner/ui';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ListGroup, ListLinkRow } from './ListRows.tsx';

/** The More hub: every destination that is not a tab, in groups by topic (F-19.11). */
export function MoreHub() {
  const { t } = useLanguage();
  return (
    <section className="screen" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('more.title')}
      </h1>
      {MORE_GROUPS.map((group) => (
        <ListGroup key={group.id} title={t(group.titleKey)} testId={`more-group-${group.id}`}>
          {group.items.map((item) => (
            <ListLinkRow
              key={item.screen}
              href={item.path}
              icon={item.icon}
              label={t(SCREENS[item.screen].titleKey)}
              dataMore={item.screen}
            />
          ))}
        </ListGroup>
      ))}
    </section>
  );
}
