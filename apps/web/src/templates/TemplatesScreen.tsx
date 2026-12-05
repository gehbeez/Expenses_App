'use client';

import {
  TemplateError,
  archivedTemplateList,
  deleteTemplate,
  duplicateTemplate,
  isTemplateArchived,
  setTemplateArchived,
  setTemplateFavourite,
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
import { useCategoryLooks } from '../components/categoryLooks.ts';
import { Icon } from '../components/Icon.tsx';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { editorHref } from '../transactions/parts.ts';
import { ruleEditorHref } from '../recurring/parts.ts';
import { screenHref } from '../navigation/screenParams.ts';

/** The icon of a record type with no category (a transfer, or a category not found). */
const TYPE_ICONS = { expense: 'expense', income: 'income', transfer: 'transfer' } as const;

export const templateEditorHref = (id?: string) => screenHref('template', id ? { id } : {});

/**
 * S12 template list (EP-015): search by title and note, sort by recent use or name, filter
 * by type. "Use" opens S04 filled from the template, dated now; nothing posts until the user
 * saves there (FR-005). Favourites come first; archived templates sit in a closed section at
 * the end, with Restore and Delete only (EP-065, D3 to D6).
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
  const archived = useQuery({
    queryKey: ['templates', 'archived', text, sort, type],
    queryFn: () => archivedTemplateList(active, { text, sort, type: type === '' ? null : type }),
  });
  const searching = text.trim() !== '' || type !== '';
  // An empty list offers its one action in the empty state (EP-093), not twice.
  const empty = !searching && list.data?.length === 0;

  return (
    <section className="screen" data-screen-id="S12" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S12')}
        </h1>
        {!empty && (
          <Link className="button-primary link-button" href={templateEditorHref()}>
            {t('tpl.add')}
          </Link>
        )}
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
        <div className="card" data-testid="templates-empty">
          {searching ? (
            <EmptyState icon="search" title={t('tpl.noResults')} />
          ) : (
            <EmptyState
              icon="template"
              title={t(archived.data?.length ? 'tpl.allArchived' : 'tpl.empty')}
              action={
                <Link className="button-primary link-button" href={templateEditorHref()}>
                  {t('tpl.add')}
                </Link>
              }
            />
          )}
        </div>
      ) : (
        <ul className="record-list" data-testid="templates">
          {list.data?.map((summary) => (
            <TemplateRow key={summary.template.id} summary={summary} />
          ))}
        </ul>
      )}
      {archived.data && archived.data.length > 0 && (
        <details className="card template-archived" data-testid="templates-archived">
          <summary>{t('tpl.archivedSection', { count: String(archived.data.length) })}</summary>
          <p className="hint">{t('tpl.archivedHint')}</p>
          <ul className="record-list">
            {archived.data.map((summary) => (
              <TemplateRow key={summary.template.id} summary={summary} />
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

function TemplateRow({ summary }: { summary: TemplateSummary }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const dates = useDates();
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const looks = useCategoryLooks();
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
  const look = template.categoryId ? looks.get(template.categoryId) : undefined;
  const archived = isTemplateArchived(template);
  const favourite = template.favourite === true;
  return (
    <li
      className="record-item"
      data-testid="template-row"
      data-template={template.title}
      data-favourite={favourite ? 'true' : undefined}
    >
      <CategoryIcon icon={look?.icon ?? TYPE_ICONS[template.type]} colorKey={look?.key} size="md" />
      <span className="record-title template-title">
        <span>{template.title}</span>
        {!archived && (
          <button
            type="button"
            className="template-star"
            aria-pressed={favourite}
            aria-label={t('tpl.favouriteFor', { title: template.title })}
            data-testid="template-star"
            onClick={() => run(() => setTemplateFavourite(deps, active, template, !favourite))}
          >
            <Icon name="star" filled={favourite} />
          </button>
        )}
      </span>
      <span className="record-amount">
        {template.amountMinor !== null && currency !== null && (
          <AmountText
            money={{ currency, amountMinor: template.amountMinor }}
            {...(template.type === 'transfer' ? {} : { kind: template.type })}
          />
        )}
      </span>
      <div className="record-meta">
        <p>{details.join(' · ')}</p>
        <p>
          {template.lastUsedAt
            ? t('tpl.lastUsed', {
                date: formatDateTime(template.lastUsedAt, active.profile.timeZone, language, dates),
              })
            : t('tpl.never')}
        </p>
      </div>
      <div className="actions actions-start template-actions">
        {archived ? (
          <button
            type="button"
            className="button-primary button-compact"
            onClick={() => run(() => setTemplateArchived(deps, active, template, false))}
          >
            {t('tpl.restore')}
          </button>
        ) : (
          <>
            <Link
              className="button-primary button-compact link-button"
              href={editorHref({ action: 'create', templateId: template.id })}
              aria-label={t('tpl.useFor', { title: template.title })}
            >
              {t('tpl.use')}
            </Link>
            <Link
              className="button-secondary button-compact link-button"
              href={templateEditorHref(template.id)}
            >
              {t('tpl.edit')}
            </Link>
            <button
              type="button"
              className="button-secondary button-compact"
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
              className="button-secondary button-compact link-button"
              href={ruleEditorHref({ templateId: template.id })}
            >
              {t('rec.make')}
            </Link>
            <button
              type="button"
              className="button-secondary button-compact"
              onClick={() => run(() => setTemplateArchived(deps, active, template, true))}
            >
              {t('tpl.archive')}
            </button>
          </>
        )}
        <button
          type="button"
          className="button-secondary button-compact"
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
