'use client';

// Phase 2 PR 2A (docs/design/PREMIUM_FINTECH_PHASE2_PLAN.md): the sheet, the category tree
// picker, the compact category and wallet selectors, the wallet card and quick actions. They
// show and pick; they never compute money (ADR-024). Contracts in PREMIUM_FINTECH_COMPONENTS.md.
import type { Money } from '@expense-planner/contracts';
import {
  branchIds,
  filterTree,
  pathTo,
  walletIconName,
  type CategoryLook,
  type IconName,
  type TreeNode,
} from '@expense-planner/ui';
import Link from 'next/link';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { AmountText } from './AmountText.tsx';
import { Icon } from './Icon.tsx';
import { CategoryIcon } from './premium.tsx';

/**
 * A modal container for pickers (P2-1): a bottom sheet on phones, a centred dialog from 768 px.
 * Built on the native modal <dialog>, like ConfirmDialog: the page behind is inert, Escape
 * closes, and focus returns to the control that opened it.
 */
export function Sheet({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const opener = useRef<Element | null>(null);
  const titleId = useId();
  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) {
      opener.current = document.activeElement;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  }, [open]);
  useEffect(() => {
    if (open) return;
    const back = opener.current;
    if (back instanceof HTMLElement) back.focus();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="sheet"
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        // A click on the backdrop (outside the panel) closes it.
        if (e.target === ref.current) onClose();
      }}
    >
      {open && (
        <div className="sheet-panel">
          <div className="sheet-head">
            <h2 id={titleId} className="sheet-title">
              {title}
            </h2>
            <CloseButton onClose={onClose} />
          </div>
          <div className="sheet-body">{children}</div>
        </div>
      )}
    </dialog>
  );
}

function CloseButton({ onClose }: { onClose: () => void }) {
  const { t } = useLanguage();
  return (
    <button type="button" className="icon-target" aria-label={t('ds.close')} onClick={onClose}>
      <Icon name="close" size={20} />
    </button>
  );
}

/**
 * A searchable tree of any depth (P2-3). Each row selects; a row with children has its own
 * toggle. While searching, matches show with their ancestors, all open. With `multiple`, rows
 * are toggles (`aria-pressed`) and the sheet stays open.
 */
export function CategoryTreeSelector<T>({
  nodes,
  selected,
  onSelect,
  lookOf,
  recentIds = [],
  multiple = false,
  autoFocusSearch = false,
  normalize = (q: string) => q.trim().toLowerCase(),
}: {
  nodes: readonly TreeNode<T>[];
  /** Focus the search field on open: on desktop, so typing filters at once. */
  autoFocusSearch?: boolean;
  /** Selected ids: one for a single choice, any number with `multiple`. */
  selected: readonly string[];
  onSelect: (id: string) => void;
  lookOf: (node: TreeNode<T>) => CategoryLook;
  recentIds?: readonly string[];
  multiple?: boolean;
  /** The app's search normalization, so typing matches as elsewhere (EP-080). */
  normalize?: (query: string) => string;
}) {
  const { t } = useLanguage();
  const searchId = useId();
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        selected.flatMap((id) =>
          pathTo(nodes, id)
            .slice(0, -1)
            .map((n) => n.id),
        ),
      ),
  );
  const q = normalize(query);
  const shown = useMemo(() => filterTree(nodes, q), [nodes, q]);
  const expanded = q === '' ? open : new Set(branchIds(shown));
  const recent = recentIds
    .map((id) => pathTo(nodes, id).at(-1))
    .filter((n): n is TreeNode<T> => n !== undefined && !n.disabled);

  const toggle = (id: string) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const row = (node: TreeNode<T>, depth: number): ReactNode => {
    const look = lookOf(node);
    const isOpen = expanded.has(node.id);
    const isSelected = selected.includes(node.id);
    return (
      <li key={node.id} className="tree-item">
        <div className="tree-row" style={{ paddingInlineStart: `${depth * 28}px` }}>
          <button
            type="button"
            className="tree-option"
            disabled={node.disabled}
            {...(multiple
              ? { role: 'checkbox', 'aria-checked': isSelected }
              : { 'aria-current': isSelected ? ('true' as const) : undefined })}
            onClick={() => onSelect(node.id)}
          >
            <CategoryIcon icon={look.icon} colorKey={look.key} size="sm" />
            <span className="tree-label">{node.label}</span>
            {node.disabled && <span className="tree-tag">{t('ds.archived')}</span>}
            {isSelected && <Icon name="check" size={18} className="tree-check" />}
          </button>
          {node.children.length > 0 && (
            <button
              type="button"
              className="icon-target tree-toggle"
              aria-expanded={isOpen}
              aria-label={t(isOpen ? 'ds.hideSub' : 'ds.showSub', { name: node.label })}
              onClick={() => toggle(node.id)}
              disabled={q !== ''}
            >
              <Icon name="chevronDown" size={18} className={isOpen ? 'tree-chevron-open' : ''} />
            </button>
          )}
        </div>
        {node.children.length > 0 && isOpen && (
          <ul className="tree-list">{node.children.map((c) => row(c, depth + 1))}</ul>
        )}
      </li>
    );
  };

  return (
    <div className="tree-picker">
      <div className="search-bar">
        <Icon name="search" size={18} />
        <input
          id={searchId}
          type="search"
          className="search-bar-input"
          aria-label={t('ds.search')}
          placeholder={t('ds.search')}
          value={query}
          autoFocus={autoFocusSearch}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>
      {q === '' && recent.length > 0 && (
        <div className="tree-recent">
          <p className="tree-section">{t('ds.recent')}</p>
          <div className="tree-recent-list">
            {recent.map((node) => {
              const look = lookOf(node);
              return (
                <button
                  key={node.id}
                  type="button"
                  className="filter-chip"
                  aria-pressed={selected.includes(node.id)}
                  onClick={() => onSelect(node.id)}
                >
                  <CategoryIcon icon={look.icon} colorKey={look.key} size="sm" />
                  {node.label}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {shown.length === 0 ? (
        <p className="empty" role="status">
          {t('ds.noMatches')}
        </p>
      ) : (
        <ul className="tree-list">{shown.map((n) => row(n, 0))}</ul>
      )}
    </div>
  );
}

/** The trigger of a picker field: label, current value or placeholder, hint and error. */
export function PickerField({
  id,
  label,
  hint,
  error,
  value,
  placeholder,
  onOpen,
  compact,
}: {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  value: ReactNode | null;
  placeholder: ReactNode;
  onOpen: () => void;
  compact: boolean;
}) {
  const hintId = hint ? `${id}-hint` : undefined;
  const errorId = error ? `${id}-error` : undefined;
  return (
    <div className={compact ? 'field field-compact' : 'field'}>
      <span className="label" id={`${id}-label`}>
        {label}
      </span>
      <button
        type="button"
        id={id}
        className="picker-trigger"
        aria-haspopup="dialog"
        aria-labelledby={`${id}-label ${id}`}
        aria-describedby={[hintId, errorId].filter(Boolean).join(' ') || undefined}
        aria-invalid={error ? true : undefined}
        onClick={onOpen}
      >
        <span className="picker-value">
          {value ?? <span className="picker-placeholder">{placeholder}</span>}
        </span>
        <Icon name="chevronDown" size={18} />
      </button>
      {hint && (
        <p className="hint" id={hintId}>
          {hint}
        </p>
      )}
      {error && (
        <p className="field-error" id={errorId} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}

/** A compact category field (P2-1): shows the chosen path and opens the tree in a sheet. */
export function CategorySelector<T>({
  id,
  label,
  nodes,
  value,
  onChange,
  lookOf,
  recentIds,
  hint,
  error,
  normalize,
  compact = true,
  noneLabel,
}: {
  id: string;
  label: string;
  nodes: readonly TreeNode<T>[];
  value: string | null;
  onChange: (id: string) => void;
  lookOf: (node: TreeNode<T>) => CategoryLook;
  recentIds?: readonly string[];
  hint?: ReactNode;
  error?: ReactNode;
  normalize?: (query: string) => string;
  compact?: boolean;
  /** For an optional field (S13, S20 defaults): the empty choice, first in the sheet. */
  noneLabel?: string;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const path = value ? pathTo(nodes, value) : [];
  const leaf = path.at(-1);
  const look = leaf ? lookOf(leaf) : null;
  return (
    <>
      <PickerField
        id={id}
        label={label}
        hint={hint}
        error={error}
        compact={compact}
        placeholder={noneLabel ?? t('ds.chooseCategory')}
        onOpen={() => setOpen(true)}
        value={
          leaf && look ? (
            <>
              <CategoryIcon icon={look.icon} colorKey={look.key} size="sm" />
              <span className="picker-text">{path.map((n) => n.label).join(' › ')}</span>
            </>
          ) : null
        }
      />
      <Sheet open={open} title={label} onClose={() => setOpen(false)}>
        {noneLabel !== undefined && (
          <NoneChoice
            label={noneLabel}
            current={!value}
            onPick={() => {
              onChange('');
              setOpen(false);
            }}
          />
        )}
        <CategoryTreeSelector
          nodes={nodes}
          selected={value ? [value] : []}
          lookOf={lookOf}
          recentIds={recentIds ?? []}
          // On desktop the search takes focus, so typing filters at once; on phones focus
          // stays put, so the keyboard does not cover the list until the user asks for it.
          autoFocusSearch={window.matchMedia('(min-width: 768px)').matches}
          {...(normalize ? { normalize } : {})}
          onSelect={(picked) => {
            onChange(picked);
            setOpen(false);
          }}
        />
      </Sheet>
    </>
  );
}

/** The empty choice of an optional picker, as a row above the list. */
export function NoneChoice({
  label,
  current,
  onPick,
}: {
  label: string;
  current: boolean;
  onPick: () => void;
}) {
  return (
    <button
      type="button"
      className="choice-row choice-none"
      aria-current={current ? 'true' : undefined}
      onClick={onPick}
    >
      <span className="choice-text">
        <span className="choice-name">{label}</span>
      </span>
      {current && <Icon name="check" size={18} className="tree-check" />}
    </button>
  );
}

export interface WalletChoice {
  id: string;
  name: string;
  type: string;
  currency: string;
  /** The balance to show beside the name, from the application layer; optional. */
  balance?: Money;
  disabled?: boolean;
}

/** A compact wallet field (P2-1): name, type icon and currency; a sheet lists the wallets. */
export function WalletSelector({
  id,
  label,
  wallets,
  value,
  onChange,
  hint,
  error,
  compact = true,
  noneLabel,
}: {
  id: string;
  label: string;
  wallets: readonly WalletChoice[];
  value: string | null;
  onChange: (id: string) => void;
  hint?: ReactNode;
  error?: ReactNode;
  compact?: boolean;
  /** For an optional field (S13, S20 defaults): the empty choice, first in the sheet. */
  noneLabel?: string;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const current = wallets.find((w) => w.id === value) ?? null;
  return (
    <>
      <PickerField
        id={id}
        label={label}
        hint={hint}
        error={error}
        compact={compact}
        placeholder={noneLabel ?? t('ds.chooseWallet')}
        onOpen={() => setOpen(true)}
        value={
          current ? (
            <>
              <span className="picker-wallet-icon">
                <Icon name={walletIconName(current.type)} size={18} />
              </span>
              <span className="picker-text">{current.name}</span>{' '}
              {/* The space keeps the visible text equal to the spoken name (axe). */}
              <bdi dir="ltr" className="picker-meta">
                {current.currency}
              </bdi>
            </>
          ) : null
        }
      />
      <Sheet open={open} title={label} onClose={() => setOpen(false)}>
        {noneLabel !== undefined && (
          <NoneChoice
            label={noneLabel}
            current={!value}
            onPick={() => {
              onChange('');
              setOpen(false);
            }}
          />
        )}
        <ul className="choice-list">
          {wallets.map((w) => (
            <li key={w.id}>
              <button
                type="button"
                className="choice-row"
                disabled={w.disabled}
                aria-current={w.id === value ? 'true' : undefined}
                onClick={() => {
                  onChange(w.id);
                  setOpen(false);
                }}
              >
                <span className="picker-wallet-icon">
                  <Icon name={walletIconName(w.type)} size={18} />
                </span>
                <span className="choice-text">
                  <span className="choice-name">{w.name}</span>
                  <span className="choice-meta">
                    {t(`walletType.${w.type}` as Parameters<typeof t>[0])} ·{' '}
                    <bdi dir="ltr">{w.currency}</bdi>
                  </span>
                </span>
                {w.balance && <AmountText money={w.balance} />}
                {w.id === value && <Icon name="check" size={18} className="tree-check" />}
              </button>
            </li>
          ))}
        </ul>
      </Sheet>
    </>
  );
}

/**
 * A wallet (spec 5.5): type icon, name, type and currency, and its balance as the application
 * labels it (walletBalanceView: "Amount owed" for a credit wallet below zero, ADR-026).
 */
export function WalletCard({
  name,
  type,
  currency,
  view,
  archived = false,
  href,
}: {
  name: string;
  type: string;
  currency: string;
  view: {
    label: 'balance' | 'amountOwed' | 'creditBalance';
    amountMinor: number;
    warnNegative: boolean;
  };
  archived?: boolean;
  href?: string;
}) {
  const { t } = useLanguage();
  const body = (
    <>
      <span className="wallet-tile-icon">
        <Icon name={walletIconName(type)} size={20} />
      </span>
      <span className="wallet-tile-name">{name}</span>
      <span className="wallet-tile-meta">
        {t(`walletType.${type}` as Parameters<typeof t>[0])} · <bdi dir="ltr">{currency}</bdi>
        {archived && <> · {t('ds.archived')}</>}
      </span>
      {view.label !== 'balance' && (
        <span className="wallet-tile-meta" data-testid="balance-label">
          {t(view.label === 'amountOwed' ? 'wallet.amountOwed' : 'wallet.creditBalance')}
        </span>
      )}
      <span className="wallet-tile-amount">
        <AmountText
          money={{ currency: currency as Money['currency'], amountMinor: view.amountMinor }}
        />
      </span>
      {view.warnNegative && <span className="badge-warning">{t('wallets.negative')}</span>}
    </>
  );
  return href ? (
    <Link href={href} className="wallet-tile">
      {body}
    </Link>
  ) : (
    <div className="wallet-tile">{body}</div>
  );
}

export interface QuickAction {
  id: string;
  icon: IconName;
  label: string;
  href: string;
}

/** Shortcuts into existing screens (spec 5.1, P2-8), e.g. S04 with a type preselected. */
export function QuickActions({ actions }: { actions: readonly QuickAction[] }) {
  const { t } = useLanguage();
  return (
    <nav className="quick-actions" aria-label={t('ds.quickActions')}>
      {actions.map((a) => (
        <Link key={a.id} href={a.href} className="quick-action" data-action={a.id}>
          <span className="quick-action-icon">
            <Icon name={a.icon} size={20} />
          </span>
          <span className="quick-action-label">{a.label}</span>
        </Link>
      ))}
    </nav>
  );
}
