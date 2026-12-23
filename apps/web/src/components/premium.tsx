'use client';

// Premium Fintech components for web (EP-088, ADR-040; contracts in
// docs/design/PREMIUM_FINTECH_COMPONENTS.md). Presentational only: every figure comes from the
// caller, which gets it from the existing application layer. Nothing here computes money,
// except shares of a total for chart drawing, which are display-only.
import type { Money } from '@expense-planner/contracts';
import { categoryTintIndex, type CategoryStyleKey, type IconName } from '@expense-planner/ui';
import Link from 'next/link';
import { Fragment, useId, type ReactNode } from 'react';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { AmountText } from './AmountText.tsx';
import { Icon } from './Icon.tsx';

type Tone = 'income' | 'expense' | 'neutral' | 'warning';

/**
 * A category badge: its icon in its colour (ADR-040, point 5). Pass `colorKey` from
 * `categoryLook` (the S11 colour, the main category's, or the icon tint); without it the icon
 * tint is used. Colours per theme come from theme.ts.
 */
export function CategoryIcon({
  icon,
  colorKey,
  size = 'md',
  label,
}: {
  icon: IconName;
  colorKey?: CategoryStyleKey | undefined;
  size?: 'sm' | 'md' | 'lg';
  label?: string | undefined;
}) {
  const key = colorKey ?? `t${categoryTintIndex(icon)}`;
  return (
    <span className={`category-icon category-icon-${size} cat-${key}`}>
      <Icon name={icon} size={size === 'lg' ? 24 : size === 'sm' ? 16 : 20} label={label} />
    </span>
  );
}

/**
 * The navy balance card (spec 5.1): one labelled hero figure, an optional period line and a
 * row of facts beneath. The label always names the figure (available cash is not net cash
 * flow, ADR-024).
 */
export function PremiumBalanceCard({
  label,
  money,
  period,
  icon = 'wallet',
  amountTestId,
  children,
}: {
  label: ReactNode;
  money: Money;
  period?: ReactNode;
  icon?: IconName;
  /** A test id for the main figure, so screens keep their existing selectors. */
  amountTestId?: string | undefined;
  children?: ReactNode;
}) {
  return (
    <section className="balance-card">
      <div className="balance-card-head">
        <div className="balance-card-text">
          <p className="balance-card-label">{label}</p>
          <p className="balance-card-amount" data-testid={amountTestId}>
            <AmountText money={money} />
          </p>
          {period && <p className="balance-card-period">{period}</p>}
        </div>
        <span className="balance-card-icon">
          <Icon name={icon} size={24} />
        </span>
      </div>
      {children && <div className="balance-card-facts">{children}</div>}
    </section>
  );
}

/** A small labelled figure with a tone and an icon (income, expenses, net). */
export function FinancialSummaryCard({
  label,
  money,
  tone = 'neutral',
  icon,
}: {
  label: ReactNode;
  money: Money;
  tone?: Tone;
  icon?: IconName;
}) {
  const glyph = icon ?? (tone === 'income' ? 'income' : tone === 'expense' ? 'expense' : 'money');
  return (
    <div className={`summary-card summary-${tone}`}>
      <span className="summary-card-icon">
        <Icon name={glyph} size={18} />
      </span>
      <div className="summary-card-text">
        <p className="summary-card-label">{label}</p>
        <p className="summary-card-amount">
          <AmountText money={money} />
        </p>
      </div>
    </div>
  );
}

/**
 * A compact transaction row (spec 5.2): category icon, category path, a meta line (wallet,
 * date, note), the signed amount and state marks. The amount carries a spoken kind
 * (income/expense), so colour is never the only cue.
 */
export function TransactionListItem({
  icon,
  colorKey,
  title,
  meta,
  money,
  kind,
  href,
  recurring = false,
  transfer = false,
  voided = false,
  status,
}: {
  icon: IconName;
  colorKey?: CategoryStyleKey | undefined;
  title: ReactNode;
  meta?: ReactNode;
  money: Money;
  kind?: 'income' | 'expense';
  href?: string;
  recurring?: boolean;
  transfer?: boolean;
  voided?: boolean;
  /** A short status label, such as "Deleted" or "Needs review". */
  status?: ReactNode;
}) {
  const { t } = useLanguage();
  const body = (
    <>
      {transfer ? (
        <CategoryIcon icon="transfer" colorKey="t7" />
      ) : (
        <CategoryIcon icon={icon} colorKey={colorKey} />
      )}
      <span className="tx-item-text">
        <span className="tx-item-title">{title}</span>
        {(meta || recurring || status) && (
          <span className="tx-item-meta">
            {status && <span className="tx-item-status">{status}</span>}
            {recurring && (
              <span className="tx-item-flag">
                <Icon name="recurring" size={12} />
                {t('ds.recurring')}
              </span>
            )}
            {meta}
          </span>
        )}
      </span>
      <span className={`tx-item-amount${transfer ? ' tx-item-transfer' : ''}`}>
        {transfer || !kind ? (
          <AmountText money={money} />
        ) : (
          <AmountText money={money} kind={kind} />
        )}
      </span>
    </>
  );
  const className = `tx-item${voided ? ' tx-item-voided' : ''}`;
  return href ? (
    <Link href={href} className={className}>
      {body}
    </Link>
  ) : (
    <div className={className}>{body}</div>
  );
}

export type BudgetState = 'onTrack' | 'approaching' | 'exceeded';

/**
 * A budget with its progress (spec 5.4). The state is passed in from the existing budget
 * rules (ADR-006, thresholds from S16); the bar stops at 100% for display, and the status is
 * always written out, so colour is never the only cue.
 */
export function BudgetProgressCard({
  name,
  icon = 'budgets',
  colorKey,
  spent,
  limit,
  remaining,
  percent,
  state,
}: {
  name: ReactNode;
  icon?: IconName;
  colorKey?: CategoryStyleKey | undefined;
  spent: Money;
  limit: Money;
  remaining: Money;
  /** Utilisation for display, already rounded by the caller. */
  percent: number;
  state: BudgetState;
}) {
  const { t } = useLanguage();
  const width = Math.max(0, Math.min(100, percent));
  return (
    <div className={`budget-card budget-${state}`}>
      <div className="budget-card-head">
        <CategoryIcon icon={icon} colorKey={colorKey} />
        <span className="budget-card-name">{name}</span>
        <span className="budget-card-percent">{t('bud.used', { percent: String(percent) })}</span>
      </div>
      <div
        className="budget-bar"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={width}
        aria-valuetext={`${t('bud.used', { percent: String(percent) })}, ${t(`bud.status.${state}`)}`}
      >
        <span className="budget-bar-fill" style={{ inlineSize: `${width}%` }} />
      </div>
      <dl className="budget-card-facts">
        <div>
          <dt>{t('bud.spent')}</dt>
          <dd>
            <AmountText money={spent} />
          </dd>
        </div>
        <div>
          <dt>{t('bud.limit')}</dt>
          <dd>
            <AmountText money={limit} />
          </dd>
        </div>
        <div>
          <dt>{t('bud.remaining')}</dt>
          <dd>
            <AmountText money={remaining} />
          </dd>
        </div>
      </dl>
      <p className="budget-card-status">
        <Icon name={state === 'onTrack' ? 'check' : 'alert'} size={14} />
        {t(`bud.status.${state}`)}
      </p>
    </div>
  );
}

/**
 * Gold amount entry (spec 5.3): left-to-right digits, the currency beside it. Large on the
 * forms that open on their amount; `compact` (EP-074, G2) draws it as an ordinary field for the
 * other amount fields. A screen that shows its own error or hint keeps it, and passes `invalid`
 * and `describedBy` so the field still names it.
 */
export function CurrencyAmountInput({
  id,
  label,
  value,
  currency,
  onChange,
  error,
  compact = false,
  invalid,
  describedBy,
  testId,
  disabled,
  hint,
  autoFocus,
}: {
  id: string;
  label: ReactNode;
  value: string;
  currency: string;
  onChange: (value: string) => void;
  error?: ReactNode;
  compact?: boolean;
  invalid?: boolean | undefined;
  describedBy?: string | undefined;
  testId?: string | undefined;
  disabled?: boolean | undefined;
  hint?: ReactNode;
  autoFocus?: boolean | undefined;
}) {
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  const described = [hint ? hintId : undefined, describedBy, error ? errorId : undefined]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={compact ? 'amount-input amount-input-compact' : 'amount-input'}>
      <label htmlFor={id} className="amount-input-label">
        {label}
      </label>
      <div className="amount-input-row">
        <input
          id={id}
          className="amount-input-field"
          dir="ltr"
          inputMode="decimal"
          autoComplete="off"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          aria-invalid={error || invalid ? true : undefined}
          aria-describedby={described === '' ? undefined : described}
          {...(testId !== undefined ? { 'data-testid': testId } : {})}
          {...(disabled ? { disabled: true } : {})}
          {...(autoFocus ? { autoFocus: true } : {})}
        />
        <span className="amount-input-currency">{currency}</span>
      </div>
      {hint && (
        <p className="hint" id={hintId}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** A search field with a visible icon and an accessible name. */
export function SearchBar({
  id,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  const { t } = useLanguage();
  return (
    <div className="search-bar">
      <Icon name="search" size={18} />
      <input
        id={id}
        type="search"
        className="search-bar-input"
        aria-label={t('ds.search')}
        placeholder={placeholder ?? t('ds.search')}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}

/** A toggle chip for filters; selection shows by fill, weight and a check mark. */
export function FilterChip({
  selected,
  onToggle,
  children,
  disabled,
}: {
  selected: boolean;
  onToggle: () => void;
  children: ReactNode;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="filter-chip"
      aria-pressed={selected}
      onClick={onToggle}
      disabled={disabled}
    >
      {selected && <Icon name="check" size={14} />}
      {children}
    </button>
  );
}

/** One action for an empty screen (spec, EP-093): icon, title, a line of text, the action. */
export function EmptyState({
  icon = 'empty',
  title,
  children,
  action,
}: {
  icon?: IconName;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-state-icon">
        <Icon name={icon} size={28} />
      </span>
      <h2 className="empty-state-title">{title}</h2>
      {children && <p className="empty-state-text">{children}</p>}
      {action}
    </div>
  );
}

/** Placeholder lines while data loads; announced once, still under reduced motion. */
export function LoadingSkeleton({ lines = 3 }: { lines?: number }) {
  const { t } = useLanguage();
  return (
    <div className="skeleton" role="status" aria-live="polite">
      <span className="visually-hidden">{t('ds.loading')}</span>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skeleton-line" aria-hidden="true" />
      ))}
    </div>
  );
}

export interface ChartSlice {
  key: string;
  label: string;
  money: Money;
  /** The category's colour (ADR-040, point 5); without it the chart series is used. */
  colorKey?: CategoryStyleKey | undefined;
  /** Opens the figures behind the slice (a drill-down), from the table row's label. */
  href?: string;
  /** More rows under this one, such as subcategories. */
  detail?: ReactNode;
}

/** Whole-percent shares of a total that add up to 100 (largest remainder), for display. */
export function sharesOf(values: readonly number[]): number[] {
  const total = values.reduce((sum, v) => sum + Math.max(0, v), 0);
  if (total === 0) return values.map(() => 0);
  const raw = values.map((v) => (Math.max(0, v) * 100) / total);
  const floors = raw.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  const order = raw.map((r, i) => [r - Math.floor(r), i] as const).sort((a, b) => b[0] - a[0]);
  for (const [, i] of order) {
    if (left <= 0) break;
    floors[i] = (floors[i] ?? 0) + 1;
    left -= 1;
  }
  return floors;
}

/**
 * Spending by category as a donut with its table beside it (spec 5.1, EP-092). All slices are
 * one currency; the table carries the exact amounts and is the text alternative.
 */
export function SpendingDonutChart({
  title,
  slices,
  total,
}: {
  title: ReactNode;
  slices: readonly ChartSlice[];
  total: Money;
}) {
  const { t } = useLanguage();
  const titleId = useId();
  const shares = sharesOf(slices.map((s) => s.money.amountMinor));
  const radius = 15.9155; // circumference 100, so dash lengths are percentages
  let offset = 0;
  return (
    <figure className="donut" aria-labelledby={titleId}>
      <figcaption id={titleId} className="card-title">
        {title}
      </figcaption>
      <div className="donut-body">
        <div className="donut-graphic">
          <svg viewBox="0 0 42 42" aria-hidden="true" focusable="false">
            <circle className="donut-track" cx="21" cy="21" r={radius} />
            {slices.map((slice, i) => {
              const share = shares[i] ?? 0;
              const el = (
                <circle
                  key={slice.key}
                  className={`donut-slice ${slice.colorKey ? `cat-${slice.colorKey}` : `series-${i % 7}`}`}
                  cx="21"
                  cy="21"
                  r={radius}
                  strokeDasharray={`${share} ${100 - share}`}
                  strokeDashoffset={25 - offset}
                />
              );
              offset += share;
              return el;
            })}
          </svg>
          <div className="donut-center">
            <AmountText money={total} />
            <span className="donut-center-label">{t('ds.chart.total')}</span>
          </div>
        </div>
        <table className="donut-table">
          <tbody>
            {slices.map((slice, i) => (
              <Fragment key={slice.key}>
                <tr data-slice={slice.label}>
                  <th scope="row">
                    <span
                      className={`legend-dot ${slice.colorKey ? `cat-${slice.colorKey}` : `series-${i % 7}`}`}
                      aria-hidden="true"
                    />
                    {slice.href ? <Link href={slice.href}>{slice.label}</Link> : slice.label}
                  </th>
                  <td>
                    <AmountText money={slice.money} />
                  </td>
                  <td className="donut-share">
                    {/* A negative amount (refunds above spending, ADR-025) has no share. */}
                    {slice.money.amountMinor > 0 &&
                      t('ds.chart.share', { percent: String(shares[i] ?? 0) })}
                  </td>
                </tr>
                {slice.detail && (
                  <tr className="donut-detail">
                    <td colSpan={3}>{slice.detail}</td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

export interface TrendPoint {
  key: string;
  label: string;
  money: Money;
}

/**
 * Bars for a monthly trend (spec 5.1). One currency; the last bar is highlighted in gold, and
 * a visually hidden table gives every value.
 */
export function FinancialTrendChart({
  title,
  points,
}: {
  title: ReactNode;
  points: readonly TrendPoint[];
}) {
  const titleId = useId();
  // A negative value (refunds above spending, ADR-025) draws no bar; the table still has it.
  const max = Math.max(1, ...points.map((p) => p.money.amountMinor));
  // Many bars (a month by day) sit closer, labelled at the first and last only.
  const dense = points.length > 12;
  return (
    <figure className={dense ? 'trend trend-dense' : 'trend'} aria-labelledby={titleId}>
      <figcaption id={titleId} className="card-title">
        {title}
      </figcaption>
      <div className="trend-bars" aria-hidden="true">
        {points.map((p, i) => (
          <div key={p.key} className="trend-col">
            <span
              className={`trend-bar${i === points.length - 1 ? ' trend-bar-current' : ''}`}
              style={{
                blockSize: `${Math.round((Math.max(0, p.money.amountMinor) / max) * 100)}%`,
              }}
            />
            <span className="trend-label">
              {!dense || i === 0 || i === points.length - 1 ? p.label : ''}
            </span>
          </div>
        ))}
      </div>
      {/* A table ignores the 1 px box, so the hidden wrapper holds it (no sideways scroll). */}
      <div className="visually-hidden">
        <table>
          <tbody>
            {points.map((p) => (
              <tr key={p.key}>
                <th scope="row">{p.label}</th>
                <td>
                  <AmountText money={p.money} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </figure>
  );
}
