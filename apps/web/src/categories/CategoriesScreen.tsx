'use client';

import {
  CategoryError,
  archiveCategory,
  categoryMoveNeedsConfirmation,
  categoryOverview,
  createCategory,
  deleteCategory,
  moveCategory,
  searchCategoryGroups,
  unarchiveCategory,
  updateCategory,
  type CategoryEntry,
  type CategoryForm,
  type CategoryGroup,
  type CategoryProblem,
} from '@expense-planner/application';
import type { Category, CategoryKind } from '@expense-planner/contracts';
import {
  CATEGORY_COLORS,
  CATEGORY_ICONS,
  categoryIconOf,
  type MessageKey,
} from '@expense-planner/ui';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';

const PROBLEM_MESSAGES: Record<CategoryProblem, MessageKey> = {
  name: 'cat.error.name',
  parent: 'cat.error.parent',
  duplicate: 'cat.error.duplicate',
  depth: 'cat.error.depth',
  archivedParent: 'cat.error.archivedParent',
  inUse: 'cat.error.inUse',
  conflict: 'cat.error.conflict',
  notFound: 'cat.error.notFound',
  upgradeRequired: 'error.upgradeRequired',
};

const problemOf = (error: unknown): CategoryProblem | 'generic' =>
  error instanceof CategoryError ? error.problem : 'generic';

type Editing =
  { mode: 'create'; parentId: string | null } | { mode: 'edit'; category: Category; name: string };

/**
 * S11 category management (EP-015, ADR-017): main categories as expandable groups with their
 * subcategories; add, edit (name, main category, icon, color), move, archive, restore,
 * delete when unused, and search. Every change goes through a use case.
 */
export function CategoriesScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const [kind, setKind] = useState<CategoryKind>('expense');
  const [query, setQuery] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(new Set());
  const [editing, setEditing] = useState<Editing | null>(null);
  const [problem, setProblem] = useState<CategoryProblem | 'generic' | null>(null);
  const [busy, setBusy] = useState(false);
  const overview = useQuery({
    queryKey: ['categories', 'overview'],
    queryFn: () => categoryOverview(active),
  });

  const run = (work: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setProblem(null);
    work()
      .then(() => after?.())
      .catch((error: unknown) => setProblem(problemOf(error)))
      .finally(() => setBusy(false));
  };

  const groups = overview.data ? searchCategoryGroups(overview.data[kind], query) : [];
  const searching = query.trim() !== '';
  const toggle = (id: string) => {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCollapsed(next);
  };

  return (
    <section className="screen" data-screen-id="S11" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S11')}
        </h1>
        <button
          type="button"
          className="button-primary"
          onClick={() => {
            setProblem(null);
            setEditing({ mode: 'create', parentId: null });
          }}
        >
          {t('cat.addMain')}
        </button>
      </div>

      <div className="segmented" role="radiogroup" aria-label={t('tx.type')}>
        {(['expense', 'income'] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="radio"
            aria-checked={kind === k}
            className="segment"
            onClick={() => {
              setKind(k);
              setEditing(null);
            }}
          >
            {t(`cat.kind.${k}`)}
          </button>
        ))}
      </div>

      <div className="field">
        <label className="label" htmlFor="category-search">
          {t('cat.search')}
        </label>
        <input
          id="category-search"
          className="input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {problem !== null && editing === null && (
        <p className="field-error" role="alert">
          {problem === 'generic' ? t('error.generic') : t(PROBLEM_MESSAGES[problem])}
        </p>
      )}
      {problem === 'conflict' && (
        <button
          type="button"
          className="button-secondary"
          onClick={() => {
            setProblem(null);
            void queryClient.invalidateQueries({ queryKey: ['categories'] });
          }}
        >
          {t('startup.reloadAction')}
        </button>
      )}

      {editing && overview.data && (
        <CategoryEditor
          key={editing.mode === 'edit' ? editing.category.id : `new-${editing.parentId ?? ''}`}
          kind={kind}
          editing={editing}
          mains={overview.data[kind].filter((g) => !g.archived)}
          busy={busy}
          problem={problem}
          onCancel={() => {
            setEditing(null);
            setProblem(null);
          }}
          onSave={(form) =>
            run(
              () =>
                editing.mode === 'create'
                  ? createCategory(deps, active, form)
                  : updateCategory(deps, active, editing.category, form),
              () => {
                if (form.parentId) {
                  setCollapsed(new Set([...collapsed].filter((id) => id !== form.parentId)));
                }
                setEditing(null);
              },
            )
          }
        />
      )}

      {overview.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : groups.length === 0 ? (
        <p className="empty">{t('cat.noResults')}</p>
      ) : (
        <ul className="category-list" data-testid="category-list">
          {groups.map((group, index) => {
            const open = searching || !collapsed.has(group.category.id);
            return (
              <li key={group.category.id} className="category-group">
                <CategoryRow
                  entry={group}
                  first={index === 0}
                  last={index === groups.length - 1}
                  busy={busy}
                  expandable={group.children.length > 0}
                  subCount={group.children.length}
                  open={open}
                  onToggle={() => toggle(group.category.id)}
                  onAddSub={() => {
                    setProblem(null);
                    setEditing({ mode: 'create', parentId: group.category.id });
                  }}
                  onEdit={() => {
                    setProblem(null);
                    setEditing({ mode: 'edit', category: group.category, name: group.name });
                  }}
                  run={run}
                />
                {open && group.children.length > 0 && (
                  <ul className="category-children" id={`children-${group.category.id}`}>
                    {group.children.map((child, i) => (
                      <li key={child.category.id}>
                        <CategoryRow
                          entry={child}
                          first={i === 0}
                          last={i === group.children.length - 1}
                          busy={busy}
                          expandable={false}
                          open={false}
                          onEdit={() => {
                            setProblem(null);
                            setEditing({
                              mode: 'edit',
                              category: child.category,
                              name: child.name,
                            });
                          }}
                          run={run}
                        />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function CategoryRow({
  entry,
  first,
  last,
  busy,
  expandable,
  open,
  subCount,
  onToggle,
  onAddSub,
  onEdit,
  run,
}: {
  entry: CategoryEntry;
  first: boolean;
  last: boolean;
  busy: boolean;
  expandable: boolean;
  open: boolean;
  /** Set on main categories (EP-080). */
  subCount?: number;
  onToggle?: () => void;
  onAddSub?: () => void;
  onEdit: () => void;
  run: (work: () => Promise<unknown>) => void;
}) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const { category, name, archived } = entry;
  const isMain = category.parentId === null;
  return (
    <div className="category-row" data-category={name} data-archived={archived || undefined}>
      <span className="category-name">
        {category.color && (
          <span className="category-swatch" style={{ background: category.color }} aria-hidden />
        )}
        {categoryIconOf(category.icon) && <span aria-hidden>{category.icon}</span>}
        <span>{name}</span>
        {archived && <span className="badge">{t('cat.archived')}</span>}
        {subCount !== undefined && (
          <span className="category-count">{t('cat.subCount', { count: String(subCount) })}</span>
        )}
      </span>
      {expandable && (
        <button
          type="button"
          className="icon-button"
          aria-expanded={open}
          aria-controls={`children-${category.id}`}
          aria-label={t(open ? 'cat.collapse' : 'cat.expand', { name })}
          onClick={onToggle}
        >
          {open ? '▾' : '▸'}
        </button>
      )}
      {isMain && !archived && onAddSub && (
        <button
          type="button"
          className="button-secondary"
          aria-label={t('cat.addSubTo', { name })}
          onClick={onAddSub}
        >
          {t('cat.addSub')}
        </button>
      )}
      <details className="category-actions">
        <summary className="button-secondary">{t('cat.actionsFor', { name })}</summary>
        {/* Any action closes the menu, so it opens fresh next time. */}
        <div
          className="actions actions-start"
          onClickCapture={(e) => {
            const menu = e.currentTarget.closest('details');
            if (menu && (e.target as HTMLElement).closest('button')) menu.open = false;
          }}
        >
          <button type="button" className="button-secondary" onClick={onEdit}>
            {t('cat.edit')}
          </button>
          <button
            type="button"
            className="button-secondary"
            disabled={first || busy}
            onClick={() => run(() => moveCategory(deps, active, category.id, 'up'))}
          >
            {t('cat.moveUp')}
          </button>
          <button
            type="button"
            className="button-secondary"
            disabled={last || busy}
            onClick={() => run(() => moveCategory(deps, active, category.id, 'down'))}
          >
            {t('cat.moveDown')}
          </button>
          <button
            type="button"
            className="button-secondary"
            disabled={busy}
            onClick={() =>
              run(() =>
                archived
                  ? unarchiveCategory(deps, active, category)
                  : archiveCategory(deps, active, category),
              )
            }
          >
            {archived ? t('cat.restore') : t('cat.archive')}
          </button>
          <button
            type="button"
            className="button-secondary"
            disabled={busy}
            onClick={() => {
              if (window.confirm(t('cat.deleteConfirm', { name }))) {
                run(() => deleteCategory(deps, active, category));
              }
            }}
          >
            {t('cat.delete')}
          </button>
        </div>
      </details>
    </div>
  );
}

function CategoryEditor({
  kind,
  editing,
  mains,
  busy,
  problem,
  onCancel,
  onSave,
}: {
  kind: CategoryKind;
  editing: Editing;
  mains: readonly CategoryGroup[];
  busy: boolean;
  problem: CategoryProblem | 'generic' | null;
  onCancel: () => void;
  onSave: (form: CategoryForm) => void;
}) {
  const { t } = useLanguage();
  const { active } = useServices();
  const [checking, setChecking] = useState(false);
  const original = editing.mode === 'edit' ? editing.category : null;
  const [name, setName] = useState(editing.mode === 'edit' ? editing.name : '');
  const [parentId, setParentId] = useState<string>(
    editing.mode === 'edit' ? (editing.category.parentId ?? '') : (editing.parentId ?? ''),
  );
  const [icon, setIcon] = useState(original?.icon ?? '');
  const [color, setColor] = useState(original?.color ?? '');
  // ADR-036: a move that regroups reports or budgets asks once more; any other just saves.
  const moving = original !== null && (original.parentId ?? '') !== parentId;
  const [confirming, setConfirming] = useState(false);
  const parents = mains.filter((g) => g.category.id !== original?.id);
  const title =
    editing.mode === 'edit'
      ? t('cat.edit')
      : editing.parentId
        ? t('cat.addSubTo', {
            name: mains.find((g) => g.category.id === editing.parentId)?.name ?? '',
          })
        : t('cat.addMain');

  return (
    <form
      className="card"
      aria-labelledby="category-editor-title"
      onSubmit={(e) => {
        e.preventDefault();
        const save = () =>
          onSave({
            kind,
            name,
            parentId: parentId === '' ? null : parentId,
            icon: icon === '' ? null : icon,
            color: color === '' ? null : color,
          });
        if (original && moving && !confirming) {
          setChecking(true);
          void categoryMoveNeedsConfirmation(active, original)
            .then((ask) => (ask ? setConfirming(true) : save()))
            .finally(() => setChecking(false));
          return;
        }
        save();
      }}
    >
      <h2 id="category-editor-title" className="card-title">
        {title}
      </h2>
      <div className="field">
        <label className="label" htmlFor="category-name">
          {t('cat.name')}
        </label>
        <input
          id="category-name"
          className="input"
          value={name}
          maxLength={80}
          aria-invalid={problem === 'name' || problem === 'duplicate'}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="field">
        <label className="label" htmlFor="category-parent">
          {t('cat.parent')}
        </label>
        <select
          id="category-parent"
          className="input"
          value={parentId}
          onChange={(e) => {
            setParentId(e.target.value);
            setConfirming(false);
          }}
        >
          <option value="">{t('cat.parent.none')}</option>
          {parents.map((g) => (
            <option key={g.category.id} value={g.category.id}>
              {g.name}
            </option>
          ))}
        </select>
        {moving && confirming && (
          <p className="field-error" role="alert">
            {t('cat.moveWarning')}
          </p>
        )}
      </div>
      <div className="field-row">
        <div className="field">
          <label className="label" htmlFor="category-icon">
            {t('cat.icon')}
          </label>
          <select
            id="category-icon"
            className="input"
            value={icon}
            onChange={(e) => setIcon(e.target.value)}
          >
            <option value="">{t('cat.icon.none')}</option>
            {CATEGORY_ICONS.map((c) => (
              <option key={c.value} value={c.value}>
                {`${c.value} ${t(c.labelKey)}`}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label className="label" htmlFor="category-color">
            {t('cat.color')}
          </label>
          <select
            id="category-color"
            className="input"
            value={color}
            onChange={(e) => setColor(e.target.value)}
          >
            <option value="">{t('cat.color.none')}</option>
            {CATEGORY_COLORS.map((c) => (
              <option key={c.value} value={c.value}>
                {t(c.labelKey)}
              </option>
            ))}
          </select>
        </div>
      </div>
      {problem !== null && (
        <p className="field-error" role="alert">
          {problem === 'generic' ? t('error.generic') : t(PROBLEM_MESSAGES[problem])}
        </p>
      )}
      <div className="actions">
        <button type="button" className="button-secondary" onClick={onCancel}>
          {t('common.cancel')}
        </button>
        <button type="submit" className="button-primary" disabled={busy || checking}>
          {moving && confirming ? t('cat.confirmMove') : t('common.save')}
        </button>
      </div>
    </form>
  );
}
