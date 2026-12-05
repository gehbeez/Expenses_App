'use client';

import {
  BudgetError,
  budgetFormOverlaps,
  openBudgetEditor,
  saveBudget,
  type BudgetEditor,
  type BudgetForm,
  type BudgetProblem,
  categoryPickerTree,
  type CategoryPickerNode,
} from '@expense-planner/application';
import { normalizeSearchText } from '@expense-planner/domain';
import { categoryLook } from '@expense-planner/ui';
import type { CurrencyCode } from '@expense-planner/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { RecordNotFound } from '../navigation/RecordNotFound.tsx';
import { ActionCancelled, useBoundSave } from '../navigation/recordIdentity.tsx';
import { useMalformedId, useScreenParams } from '../navigation/screenParams.ts';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { Icon } from '../components/Icon.tsx';
import { CategoryIcon } from '../components/premium.tsx';
import { CategoryTreeSelector, Sheet } from '../components/selectors.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';

/** S09 budget editor (EP-013): /budget/edit/ creates, /budget/edit/?id=… edits. */
export function BudgetEditorScreen() {
  const id = useScreenParams('budgetEdit').id ?? null;
  const malformed = useMalformedId('budgetEdit');
  const { active } = useServices();
  const { t } = useLanguage();
  const editor = useQuery({
    queryKey: ['budgets', 'editor', id ?? 'new'],
    queryFn: () => openBudgetEditor(active, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  // EP-107 (ADR-046): the address names no budget of this profile.
  if (
    malformed ||
    (editor.isError && editor.error instanceof BudgetError && editor.error.problem === 'notFound')
  ) {
    return (
      <RecordNotFound
        screenId="S09"
        title="screen.S09"
        message="bud.error.notFound"
        list={{ href: '/budget/', label: 'screen.S08' }}
      />
    );
  }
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
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState<BudgetForm>(editor.form);
  const [problem, setProblem] = useState<BudgetProblem | 'generic' | null>(null);
  const [busy, setBusy] = useState(false);
  // EP-107 (ADR-047): the save is bound to the budget the form was opened for.
  const { save, cancelled } = useBoundSave(editor.budget?.id ?? 'new', setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<BudgetForm>) => setForm((f) => ({ ...f, ...changes }));
  const overlaps = budgetFormOverlaps(editor, form);
  const [picking, setPicking] = useState(false);
  // D2: the tree picker with checkboxes. A listed archived category stays choosable, so it
  // can be removed.
  const enable = (nodes: readonly CategoryPickerNode[]): CategoryPickerNode[] =>
    nodes.map((n) => ({
      ...n,
      disabled: n.disabled && !form.categoryIds.includes(n.id),
      children: enable(n.children),
    }));
  const nodes = enable(categoryPickerTree(editor.categories));
  const byId = new Map(editor.categories.map((o) => [o.category.id, o]));
  const lookOf = (node: { id: string }) => {
    const c = byId.get(node.id)?.category;
    return categoryLook({
      icon: c?.icon ?? null,
      color: c?.color ?? null,
      parentColor: c?.parentId ? (byId.get(c.parentId)?.category.color ?? null) : null,
    });
  };
  const toggle = (id: string) =>
    set({
      categoryIds: form.categoryIds.includes(id)
        ? form.categoryIds.filter((x) => x !== id)
        : [...form.categoryIds, id],
    });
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
      {cancelled && <ActionCancelled />}
      <p className="hint">{t('bud.monthly')}</p>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setProblem(null);
          save(
            () => saveBudget(deps, active, editor, form),
            () => {
              toast.saved();
              router.back();
            },
            (err) => setProblem(err instanceof BudgetError ? err.problem : 'generic'),
          );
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
        <div className="field">
          <span className="label" id="budget-categories-label">
            {t('bud.categories')}
          </span>
          <p className="hint" id="budget-categories-hint">
            {t('bud.categories.hint')}
          </p>
          {form.categoryIds.length > 0 && (
            <ul className="budget-chosen" aria-labelledby="budget-categories-label">
              {form.categoryIds.map((id) => {
                const option = byId.get(id);
                const look = lookOf({ id });
                const name = option?.fullName ?? id;
                return (
                  <li key={id}>
                    <button
                      type="button"
                      className="filter-chip filter-chip-remove"
                      aria-label={t('bud.removeCategory', { name })}
                      onClick={() => toggle(id)}
                    >
                      <CategoryIcon icon={look.icon} colorKey={look.key} size="sm" />
                      <span>{name}</span>
                      <Icon name="close" size={14} />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <button
            type="button"
            id="budget-categories"
            className="button-secondary button-compact budget-choose"
            aria-haspopup="dialog"
            aria-describedby={
              problem === 'categories'
                ? 'budget-categories-hint budget-categories-error'
                : 'budget-categories-hint'
            }
            aria-invalid={problem === 'categories' || undefined}
            onClick={() => setPicking(true)}
          >
            {t('bud.chooseCategories')}
          </button>
          {problem === 'categories' && (
            <p className="field-error" role="alert" id="budget-categories-error">
              {t('bud.error.categories')}
            </p>
          )}
        </div>
        <Sheet open={picking} title={t('bud.categories')} onClose={() => setPicking(false)}>
          <CategoryTreeSelector
            nodes={nodes}
            selected={form.categoryIds}
            onSelect={toggle}
            lookOf={lookOf}
            multiple
            normalize={normalizeSearchText}
          />
          <div className="actions sheet-done">
            <button type="button" className="button-primary" onClick={() => setPicking(false)}>
              {t('bud.done')}
            </button>
          </div>
        </Sheet>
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
        <div className="actions form-bar">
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
