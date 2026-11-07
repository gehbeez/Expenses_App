'use client';

import {
  BudgetError,
  budgetFormOverlaps,
  openBudgetEditor,
  saveBudget,
  type BudgetEditor,
  type BudgetForm,
  type BudgetProblem,
} from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';

/** S09 budget editor (EP-013): /budget/edit/ creates, /budget/edit/?id=… edits. */
export function BudgetEditorScreen() {
  const id = useSearchParams().get('id');
  const { active } = useServices();
  const { t } = useLanguage();
  const editor = useQuery({
    queryKey: ['budgets', 'editor', id ?? 'new'],
    queryFn: () => openBudgetEditor(active, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S09">
        <h1 className="screen-title">{t('screen.S09')}</h1>
        <ScreenError message={t('bud.error.notFound')} onRetry={() => void editor.refetch()} />
      </section>
    );
  }
  return <EditorForm key={id ?? 'new'} editor={editor.data} />;
}

function EditorForm({ editor }: { editor: BudgetEditor }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState<BudgetForm>(editor.form);
  const [problem, setProblem] = useState<BudgetProblem | 'generic' | null>(null);
  const [busy, setBusy] = useState(false);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<BudgetForm>) => setForm((f) => ({ ...f, ...changes }));
  const overlaps = budgetFormOverlaps(editor, form);
  const fieldError = (field: BudgetProblem) =>
    problem === field ? (
      <p className="field-error" role="alert">
        {t(`bud.error.${field}`)}
      </p>
    ) : null;
  return (
    <section className="screen" data-screen-id="S09" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {editor.budget ? t('screen.S09') : t('bud.add')}
      </h1>
      <p className="hint">{t('bud.monthly')}</p>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          saveBudget(deps, active, editor, form)
            .then(() => router.back())
            .catch((err: unknown) =>
              setProblem(err instanceof BudgetError ? err.problem : 'generic'),
            )
            .finally(() => setBusy(false));
        }}
      >
        <div className="field">
          <label className="label" htmlFor="budget-name">
            {t('bud.name')}
          </label>
          <input
            id="budget-name"
            className="input"
            value={form.name}
            maxLength={80}
            aria-invalid={problem === 'name'}
            onChange={(e) => set({ name: e.target.value })}
          />
          {fieldError('name')}
        </div>
        <div className="field-row">
          <div className="field">
            <label className="label" htmlFor="budget-amount">
              {t('bud.amount')}
            </label>
            <input
              id="budget-amount"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={form.amount}
              aria-invalid={problem === 'amount'}
              onChange={(e) => set({ amount: e.target.value })}
            />
            {fieldError('amount')}
          </div>
          <div className="field">
            <label className="label" htmlFor="budget-currency">
              {t('bud.currency')}
            </label>
            <select
              id="budget-currency"
              className="input"
              value={form.currency}
              onChange={(e) => set({ currency: e.target.value as CurrencyCode })}
            >
              {editor.currencies.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            {fieldError('currency')}
          </div>
        </div>
        <fieldset className="field">
          <legend className="label">{t('bud.categories')}</legend>
          <p className="hint">{t('bud.categories.hint')}</p>
          <div className="check-grid">
            {editor.categories.map((o) => (
              <label key={o.category.id} className="check">
                <input
                  type="checkbox"
                  checked={form.categoryIds.includes(o.category.id)}
                  onChange={() =>
                    set({
                      categoryIds: form.categoryIds.includes(o.category.id)
                        ? form.categoryIds.filter((id) => id !== o.category.id)
                        : [...form.categoryIds, o.category.id],
                    })
                  }
                />
                <span>{o.fullName}</span>
              </label>
            ))}
          </div>
          {fieldError('categories')}
        </fieldset>
        {overlaps.length > 0 && (
          <p className="card notice" role="note" data-testid="budget-overlap">
            {t('bud.overlap', { names: overlaps.map((b) => b.name).join(', ') })}
          </p>
        )}
        {(problem === 'taken' ||
          problem === 'conflict' ||
          problem === 'notFound' ||
          problem === 'generic') && (
          <p className="field-error" role="alert">
            {problem === 'generic' ? t('error.generic') : t(`bud.error.${problem}`)}
          </p>
        )}
        <div className="actions">
          <button type="button" className="button-secondary" onClick={() => router.back()}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button-primary" disabled={busy}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </section>
  );
}
