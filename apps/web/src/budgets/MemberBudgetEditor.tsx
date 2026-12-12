'use client';

// EP-040 (ADR-028; Batch 11 D6): a member budget, the person's share of spending in a month.
// Never in "total budgeted" or "left to spend" on S08, and it never posts.
import {
  MemberBudgetError,
  archiveMemberBudget,
  categoryPickerTree,
  openMemberBudgetEditor,
  saveMemberBudgetForm,
  unarchiveMemberBudget,
  type CategoryPickerNode,
  type MemberBudgetEditor,
  type MemberBudgetForm,
  type MemberBudgetProblem,
} from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { normalizeSearchText } from '@expense-planner/domain';
import { categoryLook, type ActionBinding } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { Icon } from '../components/Icon.tsx';
import { CategoryIcon } from '../components/premium.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { CategoryTreeSelector, Sheet } from '../components/selectors.tsx';
import { useToast } from '../components/Toast.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { RecordNotFound } from '../navigation/RecordNotFound.tsx';
import {
  ActionCancelled,
  runBound,
  useBoundSave,
  useRecordAction,
} from '../navigation/recordIdentity.tsx';
import { screenHref, useMalformedParam, useScreenParams } from '../navigation/screenParams.ts';
import { usePersonLabel } from '../transactions/ForField.tsx';

export const memberBudgetHref = (target: { id?: string; personId?: string } = {}) =>
  screenHref('memberBudgetEdit', {
    ...(target.id ? { id: target.id } : {}),
    ...(target.personId ? { person: target.personId } : {}),
  });

export function MemberBudgetEditorScreen() {
  const params = useScreenParams('memberBudgetEdit');
  const id = params.id ?? null;
  const malformed = useMalformedParam('memberBudgetEdit', 'id', 'person');
  const { active } = useServices();
  const { t } = useLanguage();
  const editor = useQuery({
    queryKey: ['budgets', 'member', 'editor', id ?? 'new', params.person ?? ''],
    queryFn: () => openMemberBudgetEditor(active, id, params.person ?? null),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (
    malformed ||
    (editor.isError &&
      editor.error instanceof MemberBudgetError &&
      editor.error.problem === 'notFound')
  ) {
    return (
      <RecordNotFound
        screenId="S08"
        title="member.title"
        message="member.error.notFound"
        list={{ href: '/budget/', label: 'screen.S08' }}
      />
    );
  }
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S08">
        <h1 className="screen-title">{t('member.title')}</h1>
        <ScreenError message={t('error.generic')} onRetry={() => void editor.refetch()} />
      </section>
    );
  }
  return <MemberBudgetFormView editor={editor.data} />;
}

function MemberBudgetFormView({ editor }: { editor: MemberBudgetEditor }) {
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const router = useRouter();
  // EP-109: a new member budget keeps the id the form opened with.
  const [id] = useState(() => editor.budget?.id ?? deps.ids.newId());
  const [form, setForm] = useState<MemberBudgetForm>(editor.form);
  const [problem, setProblem] = useState<MemberBudgetProblem | 'generic' | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(editor.budget?.id ?? 'new', setBusy);
  useFocusFirstInvalid(problem, busy);
  const label = usePersonLabel(editor.selfPersonId);
  const set = (changes: Partial<MemberBudgetForm>) => setForm((f) => ({ ...f, ...changes }));
  const [picking, setPicking] = useState(false);
  // Archive is bound to this budget when its confirmation opens (ADR-047).
  const action = useRecordAction(editor.budget?.id ?? 'new');
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [actionCancelled, setActionCancelled] = useState(false);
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
  const toggle = (cid: string) =>
    set({
      categoryIds: form.categoryIds.includes(cid)
        ? form.categoryIds.filter((x) => x !== cid)
        : [...form.categoryIds, cid],
    });
  const fieldError = (field: MemberBudgetProblem) =>
    problem === field ? (
      <p className="field-error" role="alert">
        {t(`member.error.${field}`)}
      </p>
    ) : null;
  const budget = editor.budget;
  const archived = budget?.archivedAt != null;
  const runArchive = (binding: ActionBinding | null) => {
    if (!budget) return;
    setActionCancelled(false);
    runBound(
      action,
      binding,
      budget.id,
      () =>
        archived
          ? unarchiveMemberBudget(deps, active, budget)
          : archiveMemberBudget(deps, active, budget),
      {
        busy: () => setBusy(true),
        done: () => {
          setBusy(false);
          router.back();
        },
        failed: (err) => {
          setBusy(false);
          setProblem(err instanceof MemberBudgetError ? err.problem : 'generic');
        },
        cancelled: () => {
          setBusy(false);
          setActionCancelled(true);
        },
      },
    );
  };
  return (
    <section className="screen" data-screen-id="S08" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {budget ? t('member.title') : t('member.add')}
      </h1>
      {(cancelled || actionCancelled) && <ActionCancelled />}
      <p className="hint">{t('member.hint')}</p>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setProblem(null);
          save(
            () => saveMemberBudgetForm(deps, active, id, editor, form),
            () => {
              toast.saved();
              router.back();
            },
            (err) => setProblem(err instanceof MemberBudgetError ? err.problem : 'generic'),
          );
        }}
      >
        <div className="field">
          <label className="label" htmlFor="member-person">
            {t('member.person')}
          </label>
          <select
            id="member-person"
            className="input"
            value={form.personId}
            disabled={budget !== null}
            aria-describedby={budget ? 'member-person-hint' : undefined}
            aria-invalid={problem === 'person'}
            onChange={(e) => set({ personId: e.target.value })}
          >
            <option value="">{t('for.choosePerson')}</option>
            {editor.people.map((p) => (
              <option key={p.id} value={p.id}>
                {label(p)}
              </option>
            ))}
          </select>
          {budget && (
            <p className="hint" id="member-person-hint">
              {t('member.personFixed')}
            </p>
          )}
          {fieldError('person')}
        </div>
        <div className="field">
          <label className="label" htmlFor="member-name">
            {t('bud.name')}
          </label>
          <input
            id="member-name"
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
            <label className="label" htmlFor="member-amount">
              {t('bud.amount')}
            </label>
            <input
              id="member-amount"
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
            <label className="label" htmlFor="member-currency">
              {t('bud.currency')}
            </label>
            <select
              id="member-currency"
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
          </div>
        </div>
        <div className="field">
          <span className="label" id="member-categories-label">
            {t('bud.categories')}
          </span>
          <p className="hint" id="member-categories-hint">
            {t('member.categories.hint')}
          </p>
          {form.categoryIds.length > 0 && (
            <ul className="budget-chosen" aria-labelledby="member-categories-label">
              {form.categoryIds.map((cid) => {
                const look = lookOf({ id: cid });
                const name = byId.get(cid)?.fullName ?? cid;
                return (
                  <li key={cid}>
                    <button
                      type="button"
                      className="filter-chip filter-chip-remove"
                      aria-label={t('bud.removeCategory', { name })}
                      onClick={() => toggle(cid)}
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
            className="button-secondary button-compact budget-choose"
            aria-haspopup="dialog"
            aria-describedby="member-categories-hint"
            onClick={() => setPicking(true)}
          >
            {t('bud.chooseCategories')}
          </button>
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
        {(problem === 'conflict' ||
          problem === 'notFound' ||
          problem === 'upgradeRequired' ||
          problem === 'generic') && (
          <p className="field-error" role="alert">
            {problem === 'generic' ? t('error.generic') : t(`member.error.${problem}`)}
          </p>
        )}
        {budget && (
          <div className="actions actions-start">
            <button
              type="button"
              className="button-secondary"
              disabled={busy}
              onClick={() => {
                if (archived) {
                  runArchive(action.bind());
                  return;
                }
                setBound(action.bind());
                setConfirming(true);
              }}
            >
              {archived ? t('member.restore') : t('member.archive')}
            </button>
          </div>
        )}
        <div className="actions form-bar">
          <button type="button" className="button-secondary" onClick={() => router.back()}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="button-primary" disabled={busy || archived}>
            {t('common.save')}
          </button>
        </div>
      </form>
      {confirming && budget && (
        <ConfirmDialog
          message={t('member.archiveConfirm', { name: budget.name })}
          confirmLabel={t('member.archive')}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            runArchive(bound);
          }}
        />
      )}
    </section>
  );
}
