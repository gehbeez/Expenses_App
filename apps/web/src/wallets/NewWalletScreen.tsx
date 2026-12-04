'use client';

import { walletHref } from '../transactions/parts.ts';
import { go } from '../navigation/screenParams.ts';
import { createWallet, previewOpeningBalance } from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { currencyOptions } from '@expense-planner/ui';
import { useRouter } from 'next/navigation';
import { useMemo, useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { AmountField, ProblemText, TypeSelect, problemOf, type Problem } from './parts.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';

/** S07 create mode (EP-009): the wallet and its OPENING entry in one commit. */
export function NewWalletScreen() {
  const toast = useToast();
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const router = useRouter();
  const [name, setName] = useState('');
  const [type, setType] = useState('cash');
  const [currency, setCurrency] = useState<CurrencyCode>(active.profile.baseCurrency);
  const [opening, setOpening] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  useFocusFirstInvalid(problem, busy);
  // One key per form: a repeated submit returns the same wallet.
  const [key] = useState(() => deps.ids.newId());
  const options = useMemo(() => currencyOptions(language), [language]);
  const preview = opening.trim() === '' ? null : previewOpeningBalance(opening, currency);

  return (
    <section className="screen" data-screen-id="S07" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {t('wallet.newTitle')}
      </h1>
      <form
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          setBusy(true);
          setProblem(null);
          createWallet(deps, active, { name, type, currency, openingBalance: opening }, key)
            .then((wallet) => {
              toast.saved();
              go(router, walletHref(wallet.id));
            })
            .catch((error: unknown) => setProblem(problemOf(error)))
            .finally(() => setBusy(false));
        }}
      >
        <div className="field">
          <label className="label" htmlFor="wallet-name">
            {t('wallet.name')}
          </label>
          <input
            id="wallet-name"
            className="input"
            value={name}
            aria-invalid={problem === 'name'}
            onChange={(e) => setName(e.target.value)}
          />
          {problem === 'name' && <ProblemText problem="name" />}
        </div>
        <TypeSelect value={type} onChange={setType} />
        <div className="field">
          <label className="label" htmlFor="wallet-currency">
            {t('wallet.currency')}
          </label>
          <select
            id="wallet-currency"
            className="input"
            value={currency}
            aria-describedby="currency-fixed"
            onChange={(e) => setCurrency(e.target.value as CurrencyCode)}
          >
            {options.map((o) => (
              <option key={o.code} value={o.code}>
                {o.name} ({o.code})
              </option>
            ))}
          </select>
          <p className="hint" id="currency-fixed">
            {t('wallet.currencyFixed')}
          </p>
        </div>
        <AmountField
          id="wallet-opening"
          label={t('wallet.opening')}
          value={opening}
          onChange={setOpening}
          invalid={problem === 'amount'}
          hint={t(type === 'credit' ? 'wallet.creditEntryHint' : 'onboarding.wallet.openingHint')}
        />
        {preview !== null && (
          <p className="preview" data-testid="opening-preview">
            <AmountText money={{ currency, amountMinor: preview }} />
          </p>
        )}
        {problem !== 'name' && <ProblemText problem={problem} currency={currency} />}
        <div className="actions">
          <button type="button" className="button-secondary" onClick={() => router.back()}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button-primary" disabled={busy}>
            {t('onboarding.wallet.create')}
          </button>
        </div>
      </form>
    </section>
  );
}
