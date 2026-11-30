'use client';

// EP-048 (ADR-022, D4, D5, D8): S04's split lines. Each line has a category, an amount and an
// optional note; what is left to allocate is announced as it changes. Save checks the lines.
import {
  categoryPickerTree,
  parsePositiveAmount,
  splitRemainderMinor,
  type CategoryOption,
  type SplitLineForm,
  type TransactionEditor,
  type TransactionForm,
} from '@expense-planner/application';
import { amountText } from '@expense-planner/application';
import { normalizeSearchText } from '@expense-planner/domain';
import type { CategoryLook } from '@expense-planner/ui';
import { formatAmount, toIsolatedText } from '@expense-planner/ui';
import { CategorySelector } from '../components/selectors.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';

const EMPTY_LINE: SplitLineForm = { categoryId: '', amount: '', note: '' };

export function SplitLines({
  editor,
  form,
  categories,
  lookOf,
  recentIds,
  invalid,
  onChange,
}: {
  editor: TransactionEditor;
  form: TransactionForm;
  categories: readonly CategoryOption[];
  lookOf: (node: { id: string }) => CategoryLook;
  recentIds: readonly string[];
  invalid: boolean;
  onChange: (split: SplitLineForm[]) => void;
}) {
  const { t, language } = useLanguage();
  const lines = form.split ?? [];
  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  const left = splitRemainderMinor(editor, form);
  const money = (minor: number) =>
    wallet
      ? toIsolatedText(formatAmount({ currency: wallet.currency, amountMinor: minor }, language))
      : '';
  const update = (i: number, changes: Partial<SplitLineForm>) =>
    onChange(lines.map((l, j) => (j === i ? { ...l, ...changes } : l)));
  // "Put the rest here": this line's amount plus what is still left.
  const restInto = (i: number) => {
    if (!wallet || left === null || left <= 0) return;
    const line = lines[i];
    const current = line ? (parsePositiveAmount(line.amount, wallet.currency) ?? 0) : 0;
    update(i, { amount: amountText(current + left, wallet.currency) });
  };
  return (
    <fieldset className="field split-lines" data-testid="split-lines">
      <legend className="label">{t('tx.split.legend')}</legend>
      <ol className="split-list">
        {lines.map((line, i) => {
          const n = String(i + 1);
          const nodes = categoryPickerTree(categories, { selectedId: line.categoryId || null });
          return (
            <li key={i} className="split-line card" data-testid="split-line">
              <p className="split-line-title">{t('tx.split.line', { n })}</p>
              <CategorySelector
                id={`tx-split-category-${i}`}
                label={t('tx.split.category', { n })}
                nodes={nodes}
                value={line.categoryId || null}
                onChange={(categoryId) => update(i, { categoryId })}
                lookOf={lookOf}
                recentIds={recentIds}
                normalize={normalizeSearchText}
              />
              <div className="field">
                <label className="label" htmlFor={`tx-split-amount-${i}`}>
                  {t('tx.split.amount', { n })}
                </label>
                <input
                  id={`tx-split-amount-${i}`}
                  className="input"
                  dir="ltr"
                  inputMode="decimal"
                  autoComplete="off"
                  value={line.amount}
                  aria-invalid={invalid || undefined}
                  onChange={(e) => update(i, { amount: e.target.value })}
                />
              </div>
              <div className="field">
                <label className="label" htmlFor={`tx-split-note-${i}`}>
                  {t('tx.split.note', { n })}
                </label>
                <input
                  id={`tx-split-note-${i}`}
                  className="input"
                  autoComplete="off"
                  value={line.note}
                  onChange={(e) => update(i, { note: e.target.value })}
                />
              </div>
              <div className="actions split-line-actions">
                {left !== null && left > 0 && (
                  <button
                    type="button"
                    className="button-secondary button-compact"
                    onClick={() => restInto(i)}
                  >
                    {t('tx.split.rest')}
                  </button>
                )}
                {lines.length > 2 && (
                  <button
                    type="button"
                    className="button-secondary button-compact"
                    onClick={() => onChange(lines.filter((_, j) => j !== i))}
                  >
                    {t('tx.split.remove', { n })}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      <p className="hint" role="status" aria-live="polite" data-testid="split-left">
        {left === null
          ? ''
          : left === 0
            ? t('tx.split.done')
            : left > 0
              ? t('tx.split.left', { amount: money(left) })
              : t('tx.split.over', { amount: money(-left) })}
      </p>
      {invalid && (
        <p className="field-error" role="alert" id="error-split">
          {t('tx.error.split')}
        </p>
      )}
      <button
        type="button"
        className="button-secondary button-compact"
        onClick={() => onChange([...lines, EMPTY_LINE])}
      >
        {t('tx.split.add')}
      </button>
    </fieldset>
  );
}
