'use client';

import {
  TemplateError,
  openTemplateEditor,
  saveTemplate,
  type TemplateEditor,
  type TemplateForm,
  type TemplateProblem,
} from '@expense-planner/application';
import type { HistoryType, Priority } from '@expense-planner/contracts';
import { useQuery } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';

const TYPES: readonly HistoryType[] = ['expense', 'income', 'transfer'];
const PRIORITIES: readonly Priority[] = ['essential', 'normal', 'discretionary'];

/** S13 template editor (EP-015): /template/ creates, /template/?id=… edits. */
export function TemplateEditorScreen() {
  const id = useSearchParams().get('id');
  const { active } = useServices();
  const { t } = useLanguage();
  const editor = useQuery({
    queryKey: ['templates', 'editor', id ?? 'new'],
    queryFn: () => openTemplateEditor(active, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <p role="status">{t('common.loading')}</p>;
  if (editor.isError) {
    return (
      <section className="screen" data-screen-id="S13">
        <h1 className="screen-title">{t('screen.S13')}</h1>
        <p className="field-error" role="alert">
          {t('tpl.error.notFound')}
        </p>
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
  const [problem, setProblem] = useState<TemplateProblem | 'generic' | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<TemplateForm>) => setForm((f) => ({ ...f, ...changes }));
  const isTransfer = form.type === 'transfer';
  const categories = form.type === 'transfer' ? [] : editor.categories[form.type];
  const source = editor.wallets.find((w) => w.id === form.walletId);
  const destination = editor.wallets.find((w) => w.id === form.destinationWalletId);
  const crossCurrency =
    isTransfer && source && destination && source.currency !== destination.currency;
  const error = (field: TemplateProblem) =>
    problem === field ? (
      <p className="field-error" role="alert">
        {t(`tpl.error.${field}`)}
      </p>
    ) : null;

  return (
    <section className="screen" data-screen-id="S13" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {editor.template ? t('screen.S13') : t('tpl.add')}
      </h1>
      <p className="hint">{t('tpl.hint')}</p>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          saveTemplate(deps, active, editor, form)
            .then(() => router.back())
            .catch((err: unknown) =>
              setProblem(err instanceof TemplateError ? err.problem : 'generic'),
            )
            .finally(() => setBusy(false));
        }}
      >
        <div className="field">
          <label className="label" htmlFor="template-title">
            {t('tpl.title')}
          </label>
          <input
            id="template-title"
            className="input"
            value={form.title}
            maxLength={80}
            aria-invalid={problem === 'title'}
            onChange={(e) => set({ title: e.target.value })}
          />
          {error('title')}
        </div>
        <fieldset className="field">
          <legend className="label">{t('tx.type')}</legend>
          <div className="segmented" role="radiogroup" aria-label={t('tx.type')}>
            {TYPES.map((type) => (
              <button
                key={type}
                type="button"
                role="radio"
                aria-checked={form.type === type}
                className="segment"
                onClick={() =>
                  set({ type, categoryId: '', priority: type === 'expense' ? form.priority : null })
                }
              >
                {t(`tx.type.${type}`)}
              </button>
            ))}
          </div>
        </fieldset>
        <div className="field">
          <label className="label" htmlFor="template-wallet">
            {isTransfer ? t('tx.source') : t('tpl.wallet')}
          </label>
          <select
            id="template-wallet"
            className="input"
            value={form.walletId}
            onChange={(e) => set({ walletId: e.target.value })}
          >
            <option value="">{t('tpl.noWallet')}</option>
            {editor.wallets.map((w) => (
              <option key={w.id} value={w.id}>
                {`${w.name} (${w.currency})`}
              </option>
            ))}
          </select>
          {error('wallet')}
        </div>
        <div className="field">
          <label className="label" htmlFor="template-amount">
            {t('tpl.amount')}
          </label>
          <input
            id="template-amount"
            className="input"
            dir="ltr"
            inputMode="decimal"
            value={form.amount}
            aria-invalid={problem === 'amount'}
            onChange={(e) => set({ amount: e.target.value })}
          />
          {error('amount')}
        </div>
        {isTransfer && (
          <div className="field">
            <label className="label" htmlFor="template-destination">
              {t('tpl.destination')}
            </label>
            <select
              id="template-destination"
              className="input"
              value={form.destinationWalletId}
              onChange={(e) => set({ destinationWalletId: e.target.value })}
            >
              <option value="">{t('tpl.noWallet')}</option>
              {editor.wallets.map((w) => (
                <option key={w.id} value={w.id}>
                  {`${w.name} (${w.currency})`}
                </option>
              ))}
            </select>
            {error('destinationWallet')}
          </div>
        )}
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
        {!isTransfer && (
          <div className="field">
            <label className="label" htmlFor="template-category">
              {t('tpl.category')}
            </label>
            <select
              id="template-category"
              className="input"
              value={form.categoryId}
              onChange={(e) => set({ categoryId: e.target.value })}
            >
              <option value="">{t('tpl.noCategory')}</option>
              {categories.map((o) => (
                <option key={o.category.id} value={o.category.id}>
                  {o.fullName}
                </option>
              ))}
            </select>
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
