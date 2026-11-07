'use client';

import {
  TemplateError,
  deleteTemplate,
  duplicateTemplate,
  templateList,
  type TemplateSort,
  type TemplateSummary,
} from '@expense-planner/application';
import type { HistoryType } from '@expense-planner/contracts';
import { formatDateTime } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { editorHref } from '../transactions/parts.ts';
import { ruleEditorHref } from '../recurring/parts.ts';

export const templateEditorHref = (id?: string) => (id ? `/template/?id=${id}` : '/template/');

/**
 * S12 template list (EP-015): search by title and note, sort by recent use or name, filter
 * by type. "Use" opens S04 filled from the template, dated now; nothing posts until the user
 * saves there (FR-005).
 */
export function TemplatesScreen() {
  const { active } = useServices();
  const { t } = useLanguage();
  const [text, setText] = useState('');
  const [sort, setSort] = useState<TemplateSort>('recent');
  const [type, setType] = useState<HistoryType | ''>('');
  const list = useQuery({
    queryKey: ['templates', 'list', text, sort, type],
    queryFn: () => templateList(active, { text, sort, type: type === '' ? null : type }),
  });
  const searching = text.trim() !== '' || type !== '';

  return (
    <section className="screen" data-screen-id="S12" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S12')}
        </h1>
        <Link className="button-primary link-button" href={templateEditorHref()}>
          {t('tpl.add')}
        </Link>
      </div>
      <p className="hint">{t('tpl.hint')}</p>
      <div className="field-row">
        <div className="field">
          <label className="label" htmlFor="template-search">
            {t('tpl.search')}
          </label>
          <input
            id="template-search"
            className="input"
            type="search"
            value={text}
            onChange={(e) => setText(e.target.value)}
          />
        </div>
        <div className="field">
          <label className="label" htmlFor="template-sort">
            {t('tpl.sort')}
          </label>
          <select
            id="template-sort"
            className="input"
            value={sort}
            onChange={(e) => setSort(e.target.value as TemplateSort)}
          >
            <option value="recent">{t('tpl.sort.recent')}</option>
            <option value="name">{t('tpl.sort.name')}</option>
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="template-type">
            {t('tx.type')}
          </label>
          <select
            id="template-type"
            className="input"
            value={type}
            onChange={(e) => setType(e.target.value as HistoryType | '')}
          >
            <option value="">{t('tpl.type.all')}</option>
            <option value="expense">{t('tx.type.expense')}</option>
            <option value="income">{t('tx.type.income')}</option>
            <option value="transfer">{t('tx.type.transfer')}</option>
          </select>
        </div>
      </div>

      {list.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : list.data && list.data.length === 0 ? (
        <p className="empty card" data-testid="templates-empty">
          {searching ? t('tpl.noResults') : t('tpl.empty')}
        </p>
      ) : (
        <ul className="history" data-testid="templates">
          {list.data?.map((summary) => (
            <TemplateRow key={summary.template.id} summary={summary} />
          ))}
        </ul>
      )}
    </section>
  );
}

function TemplateRow({ summary }: { summary: TemplateSummary }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const { template, walletName, categoryName, currency } = summary;
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    work().catch((error: unknown) =>
      setProblem(
        error instanceof TemplateError &&
          (error.problem === 'conflict' || error.problem === 'notFound')
          ? t(`tpl.error.${error.problem}`)
          : t('error.generic'),
      ),
    );
  };
  const details = [t(`tx.type.${template.type}`), walletName, categoryName].filter(Boolean);
  return (
    <li className="history-item" data-testid="template-row" data-template={template.title}>
      <span className="history-label">{template.title}</span>
      <span className="history-delta">
        {template.amountMinor !== null && currency !== null && (
          <AmountText
            money={{ currency, amountMinor: template.amountMinor }}
            {...(template.type === 'transfer' ? {} : { kind: template.type })}
          />
        )}
      </span>
      <span className="hint">{details.join(' · ')}</span>
      <span className="hint">
        {template.lastUsedAt
          ? t('tpl.lastUsed', {
              date: formatDateTime(template.lastUsedAt, active.profile.timeZone, language),
            })
          : t('tpl.never')}
      </span>
      <div className="actions actions-start template-actions">
        <Link
          className="button-primary link-button"
          href={editorHref({ action: 'create', templateId: template.id })}
          aria-label={t('tpl.useFor', { title: template.title })}
        >
          {t('tpl.use')}
        </Link>
        <Link className="button-secondary link-button" href={templateEditorHref(template.id)}>
          {t('tpl.edit')}
        </Link>
        <button
          type="button"
          className="button-secondary"
          onClick={() =>
            run(() =>
              duplicateTemplate(
                deps,
                active,
                template,
                t('tpl.copyTitle', { title: template.title }),
              ),
            )
          }
        >
          {t('tpl.duplicate')}
        </button>
        <Link
          className="button-secondary link-button"
          href={ruleEditorHref({ templateId: template.id })}
        >
          {t('rec.make')}
        </Link>
        <button
          type="button"
          className="button-secondary"
          onClick={() => setConfirmingDelete(true)}
        >
          {t('tpl.delete')}
        </button>
      </div>
      {confirmingDelete && (
        <ConfirmDialog
          message={t('tpl.deleteConfirm', { title: template.title })}
          confirmLabel={t('tpl.delete')}
          onCancel={() => setConfirmingDelete(false)}
          onConfirm={() => {
            setConfirmingDelete(false);
            run(() => deleteTemplate(deps, active, template));
          }}
        />
      )}
      {problem && (
        <p className="field-error" role="alert">
          {problem}
        </p>
      )}
    </li>
  );
}
