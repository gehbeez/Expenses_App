'use client';
import { CurrencyAmountInput } from '../components/premium.tsx';
import { cardLabel, personDisplayName } from '@expense-planner/ui';

// EP-040 (ADR-028; Batch 11 D4, D5, D7) and EP-041 (D10): who an expense is for, and the card an
// income or expense was paid with, on S04. Both are links saved after the record; nothing posts.
import {
  forOnePerson,
  forRemainder,
  orderForPeople,
  sharePercentText,
  type CardChoice,
  type ForForm,
  type ForMode,
} from '@expense-planner/application';
import type { CurrencyCode, Person } from '@expense-planner/contracts';
import { useEffect, useId, useState } from 'react';
import { AmountText } from '../components/AmountText.tsx';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';

const SPLIT = '__split__';

/** A person's name in pickers: "Me" for the marked person, and "Archived" when archived. */
export function usePersonLabel(selfId: string | null) {
  const { language, t } = useLanguage();
  return (p: Pick<Person, 'id' | 'name' | 'archivedAt'>) => {
    const name = personDisplayName(p.name, p.id === selfId, language);
    return p.archivedAt !== null ? `${name} (${t('family.archived')})` : name;
  };
}

export function ForField({
  people,
  selfId,
  value,
  onChange,
  amountMinor,
  currency,
  invalid,
}: {
  people: readonly Person[];
  selfId: string | null;
  value: ForForm;
  onChange: (next: ForForm) => void;
  amountMinor: number | null;
  currency: CurrencyCode;
  invalid: boolean;
}) {
  const { t } = useLanguage();
  const id = useId();
  const label = usePersonLabel(selfId);
  const ordered = orderForPeople(people, selfId);
  // One line at 100% shows as a single choice; anything else is a split.
  const single =
    value.lines.length === 1 && value.mode === 'percent' && value.lines[0]?.share === '100';
  const [splitting, setSplitting] = useState(value.lines.length > 0 && !single);
  const remainder = forRemainder(value, amountMinor, currency);

  const choose = (choice: string) => {
    if (choice === SPLIT) {
      setSplitting(true);
      const first = value.lines[0]?.personId ?? '';
      onChange({
        mode: 'percent',
        lines: [
          { personId: first, share: '' },
          { personId: '', share: '' },
        ],
      });
      return;
    }
    setSplitting(false);
    onChange(choice === '' ? { mode: 'percent', lines: [] } : forOnePerson(choice));
  };
  const setLine = (index: number, patch: Partial<ForForm['lines'][number]>) =>
    onChange({
      ...value,
      lines: value.lines.map((l, i) => (i === index ? { ...l, ...patch } : l)),
    });

  return (
    <div className="field" data-testid="for-field">
      <label className="label" htmlFor={`${id}-for`}>
        {t('for.label')}
      </label>
      <select
        id={`${id}-for`}
        className="input"
        value={splitting ? SPLIT : (value.lines[0]?.personId ?? '')}
        aria-describedby={`${id}-for-hint`}
        aria-invalid={invalid && !splitting}
        onChange={(e) => choose(e.target.value)}
      >
        <option value="">{t('for.nobody')}</option>
        {ordered.map((p) => (
          <option key={p.id} value={p.id}>
            {label(p)}
          </option>
        ))}
        <option value={SPLIT}>{t('for.split')}</option>
      </select>
      <p className="hint" id={`${id}-for-hint`}>
        {t('for.hint')}
      </p>
      {splitting && (
        <div className="for-lines" data-testid="for-lines">
          <SegmentedControl<ForMode>
            label={t('for.mode')}
            options={[
              { value: 'percent', label: t('for.mode.percent') },
              { value: 'amount', label: t('for.mode.amount') },
            ]}
            value={value.mode}
            onChange={(mode) =>
              onChange({ mode, lines: value.lines.map((l) => ({ ...l, share: '' })) })
            }
          />
          {value.lines.map((line, index) => (
            <div className="field-row for-line" key={index} data-testid="for-line">
              <div className="field">
                <label className="label" htmlFor={`${id}-person-${String(index)}`}>
                  {t('for.person', { n: String(index + 1) })}
                </label>
                <select
                  id={`${id}-person-${String(index)}`}
                  className="input"
                  value={line.personId}
                  aria-invalid={invalid && line.personId === ''}
                  onChange={(e) => setLine(index, { personId: e.target.value })}
                >
                  <option value="">{t('for.choosePerson')}</option>
                  {ordered
                    .filter(
                      (p) =>
                        p.id === line.personId || !value.lines.some((l) => l.personId === p.id),
                    )
                    .map((p) => (
                      <option key={p.id} value={p.id}>
                        {label(p)}
                      </option>
                    ))}
                </select>
              </div>
              <div className="field">
                {value.mode === 'percent' ? (
                  <>
                    <label className="label" htmlFor={`${id}-share-${String(index)}`}>
                      {t('for.share.percent', { n: String(index + 1), currency })}
                    </label>
                    <input
                      id={`${id}-share-${String(index)}`}
                      className="input"
                      dir="ltr"
                      inputMode="decimal"
                      autoComplete="off"
                      value={line.share}
                      aria-invalid={invalid}
                      onChange={(e) => setLine(index, { share: e.target.value })}
                    />
                  </>
                ) : (
                  // EP-074, G2: an amount share shows its currency; a percentage stays plain.
                  <CurrencyAmountInput
                    id={`${id}-share-${String(index)}`}
                    compact
                    label={t('for.share.amount', { n: String(index + 1), currency })}
                    value={line.share}
                    currency={currency}
                    onChange={(share) => setLine(index, { share })}
                    invalid={invalid}
                  />
                )}
              </div>
              {value.lines.length > 2 && (
                <button
                  type="button"
                  className="button-secondary button-compact"
                  aria-label={t('for.remove', { n: String(index + 1) })}
                  onClick={() =>
                    onChange({ ...value, lines: value.lines.filter((_, i) => i !== index) })
                  }
                >
                  {t('common.remove')}
                </button>
              )}
            </div>
          ))}
          {value.lines.length < ordered.length && (
            <button
              type="button"
              className="button-secondary button-compact"
              onClick={() =>
                onChange({ ...value, lines: [...value.lines, { personId: '', share: '' }] })
              }
            >
              {t('for.addPerson')}
            </button>
          )}
          <p className="hint" role="status" aria-live="polite" data-testid="for-remainder">
            {remainder === null ? (
              ''
            ) : remainder === 0 ? (
              t('for.allShared')
            ) : value.mode === 'percent' ? (
              t(remainder > 0 ? 'for.leftPercent' : 'for.overPercent', {
                n: sharePercentText(Math.abs(remainder)),
              })
            ) : (
              <>
                {t(remainder > 0 ? 'for.leftAmount' : 'for.overAmount')}{' '}
                <AmountText money={{ currency, amountMinor: Math.abs(remainder) }} />
              </>
            )}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * The card of the chosen wallet (D10). An expired card stays on records that name it, and warns
 * when it is newly chosen; the save still goes ahead (Batch 11 amendment).
 */
export function CardField({
  cards,
  walletId,
  value,
  initial,
  onChange,
  invalid,
}: {
  cards: readonly CardChoice[];
  walletId: string;
  value: string;
  /** The card the record had when the form opened, which never warns. */
  initial: string;
  onChange: (cardId: string) => void;
  invalid: boolean;
}) {
  const { t, language } = useLanguage();
  const id = useId();
  const own = cards.filter((c) => c.card.walletId === walletId);
  // A card belongs to its wallet: choosing another wallet leaves no card.
  useEffect(() => {
    if (value !== '' && !own.some((c) => c.card.id === value)) onChange('');
  }, [value, own, onChange]);
  if (own.length === 0) return null;
  const chosen = own.find((c) => c.card.id === value);
  return (
    <div className="field" data-testid="card-field">
      <label className="label" htmlFor={`${id}-card`}>
        {t('card.paidWith')}
      </label>
      <select
        id={`${id}-card`}
        className="input"
        value={value}
        aria-invalid={invalid}
        onChange={(e) => onChange(e.target.value)}
      >
        <option value="">{t('card.noCard')}</option>
        {own.map(({ card }) => (
          <option key={card.id} value={card.id}>
            {cardLabel(card, language)}
          </option>
        ))}
      </select>
      {chosen?.expired && value !== initial && chosen.card.expiryMonth !== null && (
        <p className="badge-warning" role="note" data-testid="card-expired">
          {t('card.expiredWarning', {
            date: `${String(chosen.card.expiryMonth).padStart(2, '0')}/${String(chosen.card.expiryYear)}`,
          })}
        </p>
      )}
    </div>
  );
}
