'use client';

// Dashboard framework v2 (Batch 14, PR 14-3): the period, custom range and currency controls that
// S10, S21 and S23 each drew on their own, now one component. Ids, labels and layout are each
// screen's own, passed in, so a screen moved onto it looks and reads as before.
import { customPeriodOf, type DashboardFilters } from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import type { Period } from '@expense-planner/domain';
import { useEffect, useState, type ReactNode } from 'react';
import { useLanguage } from '../language/LanguageProvider.tsx';

export interface DashboardFilterBarProps<K extends string> {
  /** Prefix of every control's id: `${idPrefix}-range`, `-currency`, `-from`, `-to`. */
  idPrefix: string;
  filters: DashboardFilters<K>;
  onChange: (next: DashboardFilters<K>) => void;
  /** The presets in order, `custom` last. */
  ranges: readonly (K | 'custom')[];
  rangeLabel: string;
  rangeText: (range: K | 'custom') => string;
  /** The period the current filters stand for, to start a custom range from. */
  period: Period | null;
  /** Currencies to choose from; the control shows only with two or more. */
  currencies: readonly CurrencyCode[];
  currency: CurrencyCode | null;
  currencyLabel: string;
  applyLabel: string;
  /** The class of the Apply button's wrapper (S21 and S23: `actions actions-start`). */
  applyClassName: string;
  /** False hides the period and currency row (S21 and S23 before their data loads). */
  controlsShown?: boolean;
  /** Controls of the screen's own, after the period (S10's trend unit). */
  children?: ReactNode;
}

export function DashboardFilterBar<K extends string>(props: DashboardFilterBarProps<K>) {
  const { t } = useLanguage();
  const { filters, onChange, idPrefix, period } = props;
  const custom = customPeriodOf(filters.range);
  const [from, setFrom] = useState(custom?.from ?? '');
  const [to, setTo] = useState(custom?.to ?? '');
  const [dateError, setDateError] = useState(false);
  // A custom range read from the address (a link, Back, a reload) fills the date fields.
  const customFrom = custom?.from;
  const customTo = custom?.to;
  useEffect(() => {
    if (customFrom !== undefined && customTo !== undefined) {
      setFrom(customFrom);
      setTo(customTo);
    }
  }, [customFrom, customTo]);
  return (
    <>
      {props.controlsShown !== false && (
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor={`${idPrefix}-range`}>
              {props.rangeLabel}
            </label>
            <select
              id={`${idPrefix}-range`}
              className="input"
              value={filters.range.kind}
              onChange={(e) => {
                const kind = e.target.value as K | 'custom';
                if (kind === 'custom') {
                  const start = period ?? { from: '2026-01-01', to: '2026-12-31' };
                  setFrom(start.from);
                  setTo(start.to);
                  onChange({ ...filters, range: { kind: 'custom', period: start } });
                } else onChange({ ...filters, range: { kind } });
              }}
            >
              {props.ranges.map((r) => (
                <option key={r} value={r}>
                  {props.rangeText(r)}
                </option>
              ))}
            </select>
          </div>
          {props.children}
          {props.currencies.length > 1 && (
            <div className="field">
              <label className="label" htmlFor={`${idPrefix}-currency`}>
                {props.currencyLabel}
              </label>
              <select
                id={`${idPrefix}-currency`}
                className="input"
                value={props.currency ?? ''}
                onChange={(e) => onChange({ ...filters, currency: e.target.value as CurrencyCode })}
              >
                {props.currencies.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}
      {custom && (
        <form
          className="field-row"
          onSubmit={(e) => {
            e.preventDefault();
            if (!from || !to || from > to) {
              setDateError(true);
              return;
            }
            setDateError(false);
            onChange({ ...filters, range: { kind: 'custom', period: { from, to } } });
          }}
        >
          <div className="field">
            <label className="label" htmlFor={`${idPrefix}-from`}>
              {t('filter.from')}
            </label>
            <input
              id={`${idPrefix}-from`}
              className="input"
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </div>
          <div className="field">
            <label className="label" htmlFor={`${idPrefix}-to`}>
              {t('filter.to')}
            </label>
            <input
              id={`${idPrefix}-to`}
              className="input"
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          </div>
          <div className={props.applyClassName}>
            <button type="submit" className="button-secondary">
              {props.applyLabel}
            </button>
          </div>
          {dateError && (
            <p className="field-error" role="alert">
              {t('home.error.dates')}
            </p>
          )}
        </form>
      )}
    </>
  );
}
