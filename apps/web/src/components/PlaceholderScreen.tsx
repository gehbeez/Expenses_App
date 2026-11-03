'use client';

import { SCREENS, type ScreenId } from '@expense-planner/ui';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { AmountText } from './AmountText.tsx';

/** Stand-in for a screen delivered by a later backlog item; carries its screen ID. */
export function PlaceholderScreen({
  screen,
  sampleAmounts = false,
}: {
  screen: ScreenId;
  sampleAmounts?: boolean;
}) {
  const { t } = useLanguage();
  const info = SCREENS[screen];
  return (
    <section className="screen" data-screen-id={screen} aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t(info.titleKey)}
      </h1>
      <p className="screen-id">{screen}</p>
      <p className="screen-body">{t('placeholder.body', { item: info.backlogItem })}</p>
      {sampleAmounts && (
        <div className="card">
          <h2 className="card-title">{t('placeholder.sampleAmounts')}</h2>
          {/* Illustrative display values only; nothing is stored or posted. */}
          <ul className="amount-list">
            <li>
              <AmountText money={{ currency: 'SAR', amountMinor: 1234550 }} kind="income" />
            </li>
            <li>
              <AmountText money={{ currency: 'SAR', amountMinor: -8725 }} kind="expense" />
            </li>
            <li>
              <AmountText money={{ currency: 'KWD', amountMinor: -12345 }} kind="expense" />
            </li>
          </ul>
        </div>
      )}
    </section>
  );
}
