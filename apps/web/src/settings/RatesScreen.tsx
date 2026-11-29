'use client';

import {
  RateError,
  deleteExchangeRate,
  ratesView,
  saveExchangeRate,
  type RateProblem,
} from '@expense-planner/application';
import type { ExchangeRate } from '@expense-planner/contracts';
import { currencyOptions, formatLocalDate, type MessageKey } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { BackLink } from '../components/ListRows.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';

type Problem = RateProblem | 'generic';

const MESSAGES: Record<Problem, MessageKey> = {
  currency: 'rates.error.currency',
  rate: 'rates.error.rate',
  conflict: 'rates.error.conflict',
  notFound: 'rates.error.notFound',
  upgradeRequired: 'rates.error.upgradeRequired',
  generic: 'error.generic',
};

const problemOf = (error: unknown): Problem =>
  error instanceof RateError ? error.problem : 'generic';

/** EP-030 manual exchange rates, reached from S16: 1 unit of a currency in the base currency. */
export function RatesScreen() {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const view = useQuery({ queryKey: ['rates', 'view'], queryFn: () => ratesView(active) });
  const options = useMemo(() => currencyOptions(language), [language]);
  const [editing, setEditing] = useState<ExchangeRate | null>(null);
  const [currency, setCurrency] = useState('');
  const [rate, setRate] = useState('');
  const [problem, setProblem] = useState<Problem | null>(null);
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState<ExchangeRate | null>(null);
  useFocusFirstInvalid(problem, busy);

  const base = view.data?.baseCurrency ?? active.profile.baseCurrency;
  const reset = () => {
    setEditing(null);
    setCurrency('');
    setRate('');
    setProblem(null);
  };
  const row = (r: ExchangeRate, usable: boolean) => (
    <li key={r.id} className="rate-row" data-currency={r.currency}>
      <div>
        <p className="rate-value">
          <bdi dir="ltr">
            {t('rates.row', { currency: r.currency, rate: r.rate, base: r.quoteCurrency })}
          </bdi>
        </p>
        <p className="hint">
          {t('rates.setOn', { date: formatLocalDate(r.setOn, language, dates) })}
        </p>
      </div>
      <div className="actions">
        {usable && (
          <Button
            onClick={() => {
              setEditing(r);
              setCurrency(r.currency);
              setRate(r.rate);
              setProblem(null);
            }}
          >
            {t('rates.edit')}
          </Button>
        )}
        <Button onClick={() => setDeleting(r)}>{t('rates.delete')}</Button>
      </div>
    </li>
  );

  return (
    <section className="screen" data-screen-id="S16" aria-labelledby="screen-title">
      <BackLink href="/more/settings/" label={t('screen.S16')} />
      <h1 id="screen-title" className="screen-title">
        {t('settings.rates')}
      </h1>
      <p className="hint">{t('rates.intro')}</p>
      {view.isPending && <p role="status">{t('common.loading')}</p>}
      {view.isError && (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      )}
      {view.data && (
        <>
          <div className="card">
            {view.data.rates.length === 0 ? (
              <p className="empty">{t('rates.empty')}</p>
            ) : (
              <ul className="rate-list" data-testid="rates">
                {view.data.rates.map((r) => row(r, true))}
              </ul>
            )}
            {view.data.missing.length > 0 && (
              <p className="hint" data-testid="rates-missing">
                {t('rates.missing', { currencies: view.data.missing.join(', ') })}
              </p>
            )}
          </div>

          <form
            className="card"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              setBusy(true);
              setProblem(null);
              saveExchangeRate(
                deps,
                active,
                { currency, rate },
                editing?.version ??
                  view.data.rates.find((r) => r.currency === currency)?.version ??
                  null,
              )
                .then(reset)
                .catch((error: unknown) => setProblem(problemOf(error)))
                .finally(() => setBusy(false));
            }}
          >
            <h2 className="card-title">{editing ? t('rates.edit') : t('rates.add')}</h2>
            <div className="field">
              <label className="label" htmlFor="rate-currency">
                {t('rates.currency')}
              </label>
              <select
                id="rate-currency"
                className="input"
                value={currency}
                disabled={editing !== null}
                aria-invalid={problem === 'currency' || undefined}
                aria-describedby={problem === 'currency' ? 'rate-currency-error' : undefined}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option value="" />
                {options
                  .filter((o) => view.data.choices.includes(o.code))
                  .map((o) => (
                    <option key={o.code} value={o.code}>
                      {o.name} ({o.code})
                    </option>
                  ))}
              </select>
              {problem === 'currency' && (
                <p className="field-error" id="rate-currency-error" role="alert">
                  {t('rates.error.currency', { base })}
                </p>
              )}
            </div>
            <div className="field">
              <label className="label" htmlFor="rate-value">
                {t('rates.rate', { currency: currency || '…', base })}
              </label>
              <input
                id="rate-value"
                className="input"
                inputMode="decimal"
                dir="ltr"
                autoComplete="off"
                value={rate}
                aria-invalid={problem === 'rate' || undefined}
                aria-describedby={problem === 'rate' ? 'rate-value-error' : undefined}
                onChange={(e) => setRate(e.target.value)}
              />
              {problem === 'rate' && (
                <p className="field-error" id="rate-value-error" role="alert">
                  {t('rates.error.rate')}
                </p>
              )}
            </div>
            {problem !== null && problem !== 'currency' && problem !== 'rate' && (
              <p className="field-error" role="alert">
                {t(MESSAGES[problem])}
              </p>
            )}
            <div className="actions">
              {editing && <Button onClick={reset}>{t('common.cancel')}</Button>}
              <Button kind="primary" type="submit" busy={busy}>
                {t('rates.save')}
              </Button>
            </div>
          </form>

          {view.data.otherRates.length > 0 && (
            <div className="card" data-testid="other-rates">
              <h2 className="card-title">{t('rates.other')}</h2>
              <p className="hint">{t('rates.other.hint', { base })}</p>
              <ul className="rate-list">{view.data.otherRates.map((r) => row(r, false))}</ul>
            </div>
          )}
        </>
      )}
      {deleting && (
        <ConfirmDialog
          message={`${t('rates.deleteTitle', { currency: deleting.currency })} ${t('rates.deleteBody')}`}
          confirmLabel={t('rates.delete')}
          onCancel={() => setDeleting(null)}
          onConfirm={() => {
            const target = deleting;
            setDeleting(null);
            setProblem(null);
            deleteExchangeRate(deps, active, target.id, target.version)
              .then(() => {
                if (editing?.id === target.id) reset();
              })
              .catch((error: unknown) => setProblem(problemOf(error)));
          }}
        />
      )}
    </section>
  );
}
