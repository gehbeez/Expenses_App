'use client';

// EP-039 PR B: S30 Tags. A list with each tag's transaction count (posted only), a search when
// there are more than 10, Add tag, and a row menu with Rename and Delete. Nothing here posts.
import {
  createTag,
  deleteTag,
  renameTag,
  tagIssueOf,
  tagList,
  type TagIssue,
  type TagRow,
} from '@expense-planner/application';
import { normalizeSearchText } from '@expense-planner/domain';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { Icon } from '../components/Icon.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useToast } from '../components/Toast.tsx';
import { EmptyState } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { tagHistoryHref, tagMessageOf } from '../events/parts.ts';

const SEARCH_FROM = 10;

/** A one-field form: the new tag's name, or a tag's new name. */
function NameForm({
  id,
  initial,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  id: string;
  initial: string;
  submitLabel: string;
  onSubmit: (name: string) => Promise<void>;
  onCancel: () => void;
}) {
  const { t } = useLanguage();
  const [name, setName] = useState(initial);
  const [issue, setIssue] = useState<TagIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  useEffect(() => {
    if (issue !== null) input.current?.focus();
  }, [issue]);
  return (
    <form
      className="card form"
      data-testid="tag-form"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        setIssue(null);
        onSubmit(name)
          .catch((error: unknown) => setIssue(tagIssueOf(error)))
          .finally(() => setBusy(false));
      }}
    >
      <label className="label" htmlFor={id}>
        {t('tag.name')}
      </label>
      <input
        ref={input}
        id={id}
        className="input"
        maxLength={60}
        value={name}
        aria-invalid={issue === 'name' || issue === 'nameInUse' ? true : undefined}
        aria-describedby={issue !== null ? `${id}-error` : undefined}
        onChange={(e) => setName(e.target.value)}
      />
      {issue !== null && (
        <p id={`${id}-error`} className="field-error" role="alert">
          {t(tagMessageOf(issue))}
        </p>
      )}
      <div className="actions">
        <button type="submit" className="button-primary" disabled={busy}>
          {submitLabel}
        </button>
        <button type="button" className="button-secondary" onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </form>
  );
}

function TagRowView({ row }: { row: TagRow }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const toast = useToast();
  const [renaming, setRenaming] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<TagIssue | null>(null);
  const { tag, transactionCount } = row;
  if (renaming) {
    return (
      <li>
        <NameForm
          id={`tag-rename-${tag.id}`}
          initial={tag.name}
          submitLabel={t('common.save')}
          onCancel={() => setRenaming(false)}
          onSubmit={async (name) => {
            await renameTag(deps, active, tag.id, name, tag.version);
            setRenaming(false);
            toast.saved();
          }}
        />
      </li>
    );
  }
  return (
    <li className="card tag-row" data-testid="tag-row" data-tag={tag.name}>
      <Link className="tag-row-main" href={tagHistoryHref(tag.id)}>
        <Icon name="tag" size={18} />
        <span className="tag-row-text">
          <span className="choice-name">{tag.name}</span>
          <span className="hint" data-testid="tag-count">
            {t('tag.count', { n: String(transactionCount) })}
          </span>
        </span>
      </Link>
      <details className="category-menu">
        <summary
          className="category-menu-button"
          aria-label={t('tag.actionsFor', { name: tag.name })}
        >
          <span aria-hidden>⋯</span>
        </summary>
        <div
          className="category-menu-panel"
          onClickCapture={(e) => {
            const menu = e.currentTarget.closest('details');
            if (menu && (e.target as HTMLElement).closest('button')) menu.open = false;
          }}
        >
          <button type="button" onClick={() => setRenaming(true)}>
            {t('tag.rename')}
          </button>
          <button type="button" onClick={() => setConfirming(true)}>
            {t('tag.delete')}
          </button>
        </div>
      </details>
      {problem !== null && (
        <p className="field-error" role="alert">
          {t(tagMessageOf(problem))}
        </p>
      )}
      {confirming && (
        <ConfirmDialog
          message={t('tag.deleteConfirm', { name: tag.name, n: String(transactionCount) })}
          confirmLabel={t('tag.delete')}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            setProblem(null);
            deleteTag(deps, active, tag.id, tag.version).catch((error: unknown) =>
              setProblem(tagIssueOf(error)),
            );
          }}
        />
      )}
    </li>
  );
}

/** S30 (EP-039): every tag by name, with how many transactions carry it. */
export function TagsScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const toast = useToast();
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const view = useQuery({ queryKey: ['tags', 'list'], queryFn: () => tagList(active) });

  // A row menu closes on a click elsewhere or on Escape, which returns focus to its button.
  useEffect(() => {
    const onPointer = (event: PointerEvent) => {
      const inside = (event.target as Element).closest('.category-menu');
      document.querySelectorAll<HTMLDetailsElement>('.category-menu[open]').forEach((menu) => {
        if (menu !== inside) menu.open = false;
      });
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      const menu = document.querySelector<HTMLDetailsElement>('.category-menu[open]');
      if (menu) {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      }
    };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const rows = view.data ?? [];
  const q = normalizeSearchText(query);
  const shown = q === '' ? rows : rows.filter((r) => normalizeSearchText(r.tag.name).includes(q));
  const addForm = adding && (
    <NameForm
      id="tag-new-name"
      initial=""
      submitLabel={t('tag.add')}
      onCancel={() => setAdding(false)}
      onSubmit={async (name) => {
        await createTag(deps, active, name);
        setAdding(false);
        toast.saved();
      }}
    />
  );
  return (
    <section className="screen" data-screen-id="S30" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S30')}
        </h1>
        {rows.length > 0 && !adding && (
          <button type="button" className="button-primary" onClick={() => setAdding(true)}>
            {t('tag.add')}
          </button>
        )}
      </div>
      <p className="hint">{t('tag.hint')}</p>
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : rows.length === 0 ? (
        addForm || (
          <div className="card" data-testid="tags-empty">
            <EmptyState
              icon="tag"
              title={t('tag.empty')}
              action={
                <button type="button" className="button-primary" onClick={() => setAdding(true)}>
                  {t('tag.emptyAction')}
                </button>
              }
            />
          </div>
        )
      ) : (
        <>
          {addForm}
          {rows.length > SEARCH_FROM && (
            <div className="search-bar">
              <Icon name="search" size={18} />
              <input
                type="search"
                className="search-bar-input"
                aria-label={t('tag.search')}
                placeholder={t('tag.search')}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}
          {shown.length === 0 ? (
            <p className="empty" role="status">
              {t('ds.noMatches')}
            </p>
          ) : (
            <ul className="goal-list" data-testid="tag-list">
              {shown.map((row) => (
                <TagRowView key={row.tag.id} row={row} />
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
