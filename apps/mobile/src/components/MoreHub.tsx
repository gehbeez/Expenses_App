import { MORE_GROUPS, SCREENS } from '@expense-planner/ui';
import { useRouter } from 'expo-router';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ListGroup, ListLinkRow } from './ListRows.tsx';
import { Screen } from './Screen.tsx';

/** The More hub: every destination that is not a tab, in groups by topic (F-19.11). */
export function MoreHub() {
  const { t } = useLanguage();
  const router = useRouter();
  return (
    <Screen title={t('more.title')} testID="screen-more">
      {MORE_GROUPS.map((group) => (
        <ListGroup key={group.id} title={t(group.titleKey)} testID={`more-group-${group.id}`}>
          {group.items.map((item) => (
            <ListLinkRow
              key={item.screen}
              icon={item.icon}
              label={t(SCREENS[item.screen].titleKey)}
              onPress={() => router.push(item.path)}
              testID={`more-${item.screen}`}
            />
          ))}
        </ListGroup>
      ))}
    </Screen>
  );
}
