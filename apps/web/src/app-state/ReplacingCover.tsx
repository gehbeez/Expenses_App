'use client';

import { useLanguage } from '../language/LanguageProvider.tsx';

/** What is replacing this device's data (EP-108). */
export type Replacing = 'restore' | 'reset' | 'adopt';

/**
 * EP-108: covers the app while its data is replaced and its screens start again, so a tap or a
 * key never lands on a screen that is about to be replaced. The status region is always in the
 * page, so screen readers announce the message when it appears.
 */
export function ReplacingCover({ replacing }: { replacing: Replacing | null }) {
  const { t } = useLanguage();
  return (
    <div
      role="status"
      data-testid="replacing-cover"
      className={replacing ? 'replacing-cover' : undefined}
    >
      {replacing && <p className="replacing-cover-message">{t(`replacing.${replacing}`)}</p>}
    </div>
  );
}
