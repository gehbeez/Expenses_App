'use client';

import {
  TemplateError,
  categoryPickerTree,
  openTemplateEditor,
  saveTemplate,
  type TemplateEditor,
  type TemplateForm,
  type TemplateProblem,
} from '@expense-planner/application';
import type { HistoryType, Priority } from '@expense-planner/contracts';
import { normalizeSearchText } from '@expense-planner/domain';
import { categoryLook } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { RecordNotFound } from '../navigation/RecordNotFound.tsx';
import { ActionCancelled, useBoundSave } from '../navigation/recordIdentity.tsx';
import { useMalformedId, useScreenParams } from '../navigation/screenParams.ts';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { SegmentedControl } from '../components/SegmentedControl.tsx';
import { Field } from '../components/Field.tsx';
import { CurrencyAmountInput } from '../components/premium.tsx';
import { CategorySelector, WalletSelector, type WalletChoice } from '../components/selectors.tsx';

const TYPES: readonly HistoryType[] = ['expense', 'income', 'transfer'];
const PRIORITIES: readonly Priority[] = ['essential', 'normal', 'discretionary'];

/** S13 template editor (EP-015): /template/ creates, /template/?id=… edits. */
export function TemplateEditorScreen() {
  const id = useScreenParams('template').id ?? null;
  const malformed = useMalformedId('template');
  const { active } = useServices();
  const { t } = useLanguage();
  const editor = useQuery({
    queryKey: ['templates', 'editor', id ?? 'new'],
    queryFn: () => openTemplateEditor(active, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  // EP-107 (ADR-046): the address names no template of this profile.
  if (
    malformed ||
    (editor.isError && editor.error instanceof TemplateError && editor.error.problem === 'notFound')
  ) {
    return (
      <RecordNotFound
        screenId="S13"
        title="screen.S13"
        message="tpl.error.notFound"
        list={{ href: '/more/templates/', label: 'screen.S12' }}
      />
    );
  }
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S13">
        <h1 className="screen-title">{t('screen.S13')}</h1>
        <ScreenError message={t('tpl.error.notFound')} onRetry={() => void editor.refetch()} />
      </section>
    );
  }
  return <EditorForm key={id ?? 'new'} editor={editor.data} />;
}

function EditorForm({ editor }: { editor: TemplateEditor }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const router = useRouter();
  const [form, setForm] = useState<TemplateForm>(editor.form);
  const toast = useToast();
  const [problem, setProblem] = useState<TemplateProblem | 'generic' | null>(null);
  const [busy, setBusy] = useState(false);
  // EP-107 (ADR-047): the save is bound to the template the form was opened for.
  const { save, cancelled } = useBoundSave(editor.template?.id ?? 'new', setBusy);
  useFocusFirstInvalid(problem, busy);
  const set = (changes: Partial<TemplateForm>) => setForm((f) => ({ ...f, ...changes }));
  const isTransfer = form.type === 'transfer';
  const categories = form.type === 'transfer' ? [] : editor.categories[form.type];
  const source = editor.wallets.find((w) => w.id === form.walletId);
  const destination = editor.wallets.find((w) => w.id === form.destinationWalletId);
  const crossCurrency =
    isTransfer && source && destination && source.currency !== destination.currency;
  const message = (field: TemplateProblem) => (problem === field ? t(`tpl.error.${field}`) : null);
  const error = (field: TemplateProblem) => {
    const text = message(field);
    return text === null ? null : (
      <p className="field-error" role="alert">
        {text}
      </p>
    );
  };
  const categoryNodes = categoryPickerTree(categories, { selectedId: form.categoryId || null });
  const byId = new Map(categories.map((o) => [o.category.id, o.category]));
  const lookOf = (node: { id: string }) => {
    const c = byId.get(node.id);
    return categoryLook({
      icon: c?.icon ?? null,
      color: c?.color ?? null,
      parentColor: c?.parentId ? (byId.get(c.parentId)?.color ?? null) : null,
    });
  };
  const walletChoices: WalletChoice[] = editor.wallets.map((w) => ({
    id: w.id,
    name: w.name,
    type: w.type,
    currency: w.currency,
  }));

  return (
    <section className="screen" data-screen-id="S13" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {editor.template ? t('screen.S13') : t('tpl.add')}
      </h1>
      {cancelled && <ActionCancelled />}
      <p className="hint">{t('tpl.hint')}</p>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setProblem(null);
          save(
            () => saveTemplate(deps, active, editor, form),
            () => {
              toast.saved();
              router.back();
            },
            (err) => setProblem(err instanceof TemplateError ? err.problem : 'generic'),
          );
        }}
      >
        <Field
          id="template-title"
          label={t('tpl.title')}
          error={problem === 'title' ? t('tpl.error.title') : null}
        >
          {(control) => (
            <input
              {...control}
              className="input"
              value={form.title}
              maxLength={80}
              onChange={(e) => set({ title: e.target.value })}
            />
          )}
        </Field>
        <fieldset className="field">
          <legend className="label">{t('tx.type')}</legend>
          <SegmentedControl
            label={t('tx.type')}
            value={form.type}
            options={TYPES.map((type) => ({ value: type, label: t(`tx.type.${type}`) }))}
            onChange={(type) =>
              set({ type, categoryId: '', priority: type === 'expense' ? form.priority : null })
            }
          />
        </fieldset>
        <CurrencyAmountInput
          id="template-amount"
          label={t('tpl.amount')}
          value={form.amount}
          currency={source?.currency ?? ''}
          onChange={(amount) => set({ amount })}
          error={message('amount')}
        />
        {/* Batch 2 (B2-3): the S04 pickers, each with its empty choice, as defaults are optional. */}
        <div className="picker-pair">
          <WalletSelector
            id="template-wallet"
            label={isTransfer ? t('tx.source') : t('tpl.wallet')}
            wallets={walletChoices}
            value={form.walletId || null}
            onChange={(walletId) => set({ walletId })}
            noneLabel={t('tpl.noWallet')}
            error={message('wallet')}
          />
          {isTransfer ? (
            <WalletSelector
              id="template-destination"
              label={t('tpl.destination')}
              wallets={walletChoices.filter((w) => w.id !== form.walletId)}
              value={form.destinationWalletId || null}
              onChange={(destinationWalletId) => set({ destinationWalletId })}
              noneLabel={t('tpl.noWallet')}
              error={message('destinationWallet')}
            />
          ) : (
            <CategorySelector
              id="template-category"
              label={t('tpl.category')}
              nodes={categoryNodes}
              value={form.categoryId || null}
              onChange={(categoryId) => set({ categoryId })}
              lookOf={lookOf}
              normalize={normalizeSearchText}
              noneLabel={t('tpl.noCategory')}
            />
          )}
        </div>
        {crossCurrency && (
          <div className="field">
            <label className="label" htmlFor="template-received">
              {t('tx.received')}
            </label>
            <input
              id="template-received"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={form.destinationAmount}
              onChange={(e) => set({ destinationAmount: e.target.value })}
            />
            {error('destinationAmount')}
          </div>
        )}
        {form.type === 'expense' && (
          <div className="field">
            <label className="label" htmlFor="template-priority">
              {t('tx.priority')}
            </label>
            <select
              id="template-priority"
              className="input"
              value={form.priority ?? ''}
              onChange={(e) => set({ priority: (e.target.value || null) as Priority | null })}
            >
              <option value="">{t('priority.none')}</option>
              {PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {t(`priority.${p}`)}
                </option>
              ))}
            </select>
          </div>
        )}
        {isTransfer && (
          <div className="field">
            <label className="label" htmlFor="template-fee">
              {t('tx.fee')}
            </label>
            <input
              id="template-fee"
              className="input"
              dir="ltr"
              inputMode="decimal"
              value={form.fee}
              onChange={(e) => set({ fee: e.target.value })}
            />
            {error('fee')}
          </div>
        )}
        {!isTransfer && (
          <div className="field">
            <label className="check">
              <input
                type="checkbox"
                checked={form.excludeFromBalance}
                onChange={(e) => set({ excludeFromBalance: e.target.checked })}
              />
              {t('tx.exclude')}
            </label>
          </div>
        )}
        <div className="field">
          <label className="label" htmlFor="template-note">
            {t('tx.note')}
          </label>
          <textarea
            id="template-note"
            className="input textarea"
            value={form.note}
            onChange={(e) => set({ note: e.target.value })}
          />
          {error('note')}
        </div>
        {(problem === 'conflict' || problem === 'notFound' || problem === 'generic') && (
          <p className="field-error" role="alert">
            {problem === 'generic' ? t('error.generic') : t(`tpl.error.${problem}`)}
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
