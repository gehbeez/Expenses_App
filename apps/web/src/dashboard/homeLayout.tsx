'use client';

// Batch 8: the Home "Coming up" card (EP-056) and Customize Home (EP-053). Nothing here posts or
// computes money: rows and figures come from the application (commitments, preferences).

import {
  HOME_SECTION_COLUMNS,
  isDefaultHome,
  isHomeConflict,
  moveHomeSection,
  resetHomePreferences,
  saveHomePreferences,
  type CommitmentRow,
  type HomeColumn,
  type HomePreferences,
  type HomePreferencesChange,
  type HomeSection,
  type HomeSectionId,
  type WidgetData,
} from '@expense-planner/application';
import type { CurrencyCode, FormFactor } from '@expense-planner/contracts';
import { formatLocalDate } from '@expense-planner/ui';
import { useQueryClient } from '@tanstack/react-query';
import Link from 'next/link';
import { useState, useSyncExternalStore } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { Icon } from '../components/Icon.tsx';
import { TransactionListItem } from '../components/premium.tsx';
import { Sheet } from '../components/selectors.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { debtHref } from '../debts/parts.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { UPCOMING_HREF, confirmHref, ruleHref } from '../recurring/parts.ts';

/** D3: the web from 1,024 px is "desktop", where Home has two columns (P2-6). */
const DESKTOP_QUERY = '(min-width: 1024px)';

function subscribe(change: () => void): () => void {
  const query = window.matchMedia(DESKTOP_QUERY);
  query.addEventListener('change', change);
  return () => query.removeEventListener('change', change);
}

/** The form factor whose Home preferences apply now; it follows the window's width. */
function current(): FormFactor {
  return window.matchMedia(DESKTOP_QUERY).matches ? 'desktop' : 'phone';
}

export function useFormFactor(): FormFactor {
  // The static export renders Home's loading text only, which does not depend on the form
  // factor, so hydration may read the real width at once: Home then loads once, with the right
  // preferences, instead of loading as "phone" and rebuilding as "desktop".
  return useSyncExternalStore(subscribe, current, () =>
    typeof window === 'undefined' ? 'phone' : current(),
  );
}

function addDay(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function rowHref(row: CommitmentRow): string {
  if (row.kind === 'debt' && row.debtId) return debtHref(row.debtId);
  if (row.kind === 'waiting' && row.occurrenceId) return confirmHref(row.occurrenceId);
  return ruleHref(row.ruleId ?? '');
}

/** EP-056: what is coming up in the Home currency; expected only, never in a figure (EP-032). */
export function CommitmentsCard({ data }: { data: WidgetData['commitments'] }) {
  const { language, t } = useLanguage();
  const dates = useDates();
  const when = (date: string) =>
    date === data.today
      ? t('home.commitments.today')
      : date === addDay(data.today)
        ? t('home.commitments.tomorrow')
        : formatLocalDate(date, language, dates);
  return (
    <section
      className="card home-section"
      data-testid="widget-commitments"
      aria-labelledby="home-commitments"
    >
      <h2 id="home-commitments" className="card-title">
        {t('home.commitments')}
      </h2>
      <p className="hint" data-testid="commitments-note">
        {t('home.commitments.note')}
      </p>
      <ul className="home-recent">
        {data.rows.map((row) => {
          const meta = [
            when(row.date),
            row.kind === 'waiting' ? t('home.commitments.waiting') : null,
            row.direction === 'receivable' ? t('home.commitments.owedToMe') : null,
            row.direction === 'payable' ? t('home.commitments.iOwe') : null,
            row.crossCurrency ? t('home.commitments.leaving') : null,
          ]
            .filter(Boolean)
            .join(' · ');
          const kind = row.type === 'income' || row.type === 'expense' ? row.type : undefined;
          return (
            <li
              key={row.key}
              data-testid="commitment-row"
              data-kind={row.kind}
              data-overdue={row.overdue || undefined}
            >
              <TransactionListItem
                icon={row.kind === 'debt' ? 'people' : 'calendar'}
                title={row.title}
                meta={meta}
                money={{ currency: row.currency, amountMinor: row.amountMinor }}
                {...(kind ? { kind } : {})}
                href={rowHref(row)}
                transfer={row.type === 'transfer'}
                {...(row.overdue ? { status: t('home.commitments.overdue') } : {})}
              />
            </li>
          );
        })}
      </ul>
      <Link href={UPCOMING_HREF} className="section-link" data-testid="commitments-all">
        {t('home.commitments.seeAll', { n: String(data.count) })}
      </Link>
    </section>
  );
}

/** "Customize Home" at the end of Home, and the sheet it opens (EP-053). */
export function CustomizeHome({
  prefs,
  currencies,
  baseCurrency,
}: {
  prefs: HomePreferences;
  currencies: readonly CurrencyCode[];
  baseCurrency: CurrencyCode;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  return (
    <div className="span-12 home-customize">
      <button
        type="button"
        className="button-secondary"
        data-testid="customize-home"
        onClick={() => setOpen(true)}
      >
        <Icon name="settings" size={18} />
        {t('home.customize')}
      </button>
      <Sheet open={open} title={t('home.customize')} onClose={() => setOpen(false)}>
        <CustomizePanel
          prefs={prefs}
          currencies={currencies}
          baseCurrency={baseCurrency}
          onDone={() => setOpen(false)}
        />
      </Sheet>
    </div>
  );
}

function CustomizePanel({
  prefs,
  currencies,
  baseCurrency,
  onDone,
}: {
  prefs: HomePreferences;
  currencies: readonly CurrencyCode[];
  baseCurrency: CurrencyCode;
  onDone: () => void;
}) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [conflict, setConflict] = useState(false);
  const save = async (work: () => Promise<HomePreferences>) => {
    if (busy) return;
    setBusy(true);
    setConflict(false);
    try {
      await work();
    } catch (error) {
      if (!isHomeConflict(error)) throw error;
      setConflict(true);
    } finally {
      await queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      setBusy(false);
    }
  };
  const change = (c: HomePreferencesChange) =>
    void save(() => saveHomePreferences(deps, active, prefs, c));
  const groups: { column: HomeColumn | null; sections: HomeSection[] }[] =
    prefs.formFactor === 'desktop'
      ? (['main', 'side'] as const).map((column) => ({
          column,
          sections: prefs.sections.filter((s) => HOME_SECTION_COLUMNS[s.id] === column),
        }))
      : [{ column: null, sections: prefs.sections }];
  const name = (id: HomeSectionId) => t(`home.section.${id}`);
  const others = currencies.filter((c) => c !== baseCurrency);

  return (
    <div className="customize-home" data-testid="customize-panel" aria-busy={busy}>
      <p className="hint">{t('home.customize.hint')}</p>
      <p className="hint" data-testid="customize-form-factor">
        {t(prefs.formFactor === 'desktop' ? 'home.customize.desktop' : 'home.customize.phone')}
      </p>
      {conflict && (
        <p className="field-error" role="alert">
          {t('home.customize.conflict')}
        </p>
      )}
      <h3 className="card-title">{t('home.customize.sections')}</h3>
      {groups.map(({ column, sections }) => (
        <div key={column ?? 'all'} className="customize-group">
          {column && <h4 className="label">{t(`home.customize.${column}`)}</h4>}
          <ul className="customize-list">
            {sections.map((s, index) => (
              <li key={s.id} className="customize-row" data-section={s.id}>
                <label className="customize-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={s.visible}
                    disabled={busy}
                    aria-label={t('home.customize.show', { name: name(s.id) })}
                    onChange={(e) =>
                      change({
                        sections: prefs.sections.map((x) =>
                          x.id === s.id ? { ...x, visible: e.target.checked } : x,
                        ),
                      })
                    }
                  />
                  <span>{name(s.id)}</span>
                </label>
                <span className="wallet-move">
                  <button
                    type="button"
                    className="icon-target"
                    aria-label={t('home.customize.moveUp', { name: name(s.id) })}
                    disabled={busy || index === 0}
                    onClick={() => {
                      const moved = moveHomeSection(prefs, s.id, -1);
                      if (moved) change({ sections: moved });
                    }}
                  >
                    <Icon name="chevronUp" size={20} />
                  </button>
                  <button
                    type="button"
                    className="icon-target"
                    aria-label={t('home.customize.moveDown', { name: name(s.id) })}
                    disabled={busy || index === sections.length - 1}
                    onClick={() => {
                      const moved = moveHomeSection(prefs, s.id, 1);
                      if (moved) change({ sections: moved });
                    }}
                  >
                    <Icon name="chevronDown" size={20} />
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      <h3 className="card-title">{t('home.customize.opensWith')}</h3>
      <SegmentedControl
        label={t('home.customize.period')}
        options={[
          { value: 'week', label: t('home.period.week') },
          { value: 'month', label: t('home.period.month') },
        ]}
        value={prefs.defaultPeriod}
        onChange={(defaultPeriod) => change({ defaultPeriod })}
      />
      {others.length > 0 && (
        <div className="field">
          <label className="label" htmlFor="customize-currency">
            {t('home.customize.currency')}
          </label>
          <select
            id="customize-currency"
            className="input"
            value={prefs.defaultCurrency ?? ''}
            disabled={busy}
            onChange={(e) =>
              change({
                defaultCurrency: e.target.value === '' ? null : (e.target.value as CurrencyCode),
              })
            }
          >
            <option value="">{t('home.customize.baseCurrency', { currency: baseCurrency })}</option>
            {others.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="button-row">
        <button
          type="button"
          className="button-secondary"
          data-testid="customize-restore"
          disabled={busy || isDefaultHome(prefs)}
          onClick={() => void save(() => resetHomePreferences(deps, active, prefs))}
        >
          {t('home.customize.restore')}
        </button>
        <button type="button" className="button-primary" onClick={onDone}>
          {t('home.customize.done')}
        </button>
      </div>
    </div>
  );
}
