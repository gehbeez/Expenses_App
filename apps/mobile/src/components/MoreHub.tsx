import { MORE_ITEMS, SCREENS } from '@expense-planner/ui';
import { useRouter } from 'expo-router';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ListGroup, ListLinkRow } from './ListRows.tsx';
import { Screen } from './Screen.tsx';

/** The More hub: every destination that is not a tab, as one grouped list (Batch 2). */
export function MoreHub() {
  const { t } = useLanguage();
  const router = useRouter();
  return (
    <Screen title={t('more.title')} testID="screen-more">
      <ListGroup>
        {MORE_ITEMS.map((item) => (
          <ListLinkRow
            key={item.screen}
            icon={item.icon}
            label={t(SCREENS[item.screen].titleKey)}
            onPress={() => router.push(item.path)}
            testID={`more-${item.screen}`}
          />
        ))}
      </ListGroup>
    </Screen>
  );
}
