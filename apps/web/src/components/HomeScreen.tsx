'use client';

import { useQuery } from '@tanstack/react-query';
import { useActiveProfile } from '../app-state/AppProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { PlaceholderScreen } from './PlaceholderScreen.tsx';

/** S02 until EP-012: an honest empty dashboard for the new local profile. */
export function HomeScreen() {
  const { t } = useLanguage();
  const { session } = useActiveProfile();
  const profile = useQuery({ queryKey: ['profile'], queryFn: () => session.profiles.get() });
  const name = profile.data?.name;
  return (
    <PlaceholderScreen screen="S02">
      {name && <p className="greeting">{t('home.greeting', { name })}</p>}
      <p className="empty">{t('home.empty')}</p>
    </PlaceholderScreen>
  );
}
