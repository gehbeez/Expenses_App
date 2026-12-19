'use client';

// EP-045 (ADR-053): the merchant field of S04 and S18 and the product field of S18 items. A
// field that opens the shared sheet with a search, "None", every choice by name, and "Add …"
// when the search names none. Choosing posts nothing: a merchant is a link (ADR-020) and a
// product an item field. Adding makes the record at once, as S04's "Add tag" does (EP-039).
import type { IconName } from '@expense-planner/ui';
import { normalizeSearchText } from '@expense-planner/domain';
import { useState, type ReactNode } from 'react';
import { Icon } from '../components/Icon.tsx';
import { NoneChoice, PickerField, Sheet } from '../components/selectors.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';

export interface NamedChoice {
  id: string;
  name: string;
  /** A second line, such as a product's brand. */
  meta?: string | null;
}

export function NamedSelector({
  id,
  label,
  icon,
  choices,
  value,
  noneLabel,
  searchLabel,
  addLabel,
  initialQuery = '',
  maxLength = 80,
  error,
  onChange,
  onCreate,
  testId,
}: {
  id: string;
  label: string;
  icon: IconName;
  choices: readonly NamedChoice[];
  value: string;
  noneLabel: string;
  searchLabel: string;
  /** "Add merchant “{name}”". */
  addLabel?: (name: string) => string;
  /** The search text the sheet opens with (an item's description for its product). */
  initialQuery?: string;
  maxLength?: number;
  error?: ReactNode;
  onChange: (id: string) => void;
  /**
   * Makes the record, or finds the one with that name (ADR-053), and returns it. Absent (an asset,
   * EP-042, needs its own form): the sheet offers no "Add …".
   */
  onCreate?: (name: string) => Promise<NamedChoice>;
  testId?: string;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const current = choices.find((c) => c.id === value) ?? null;
  const q = normalizeSearchText(query);
  const shown =
    q === ''
      ? choices
      : choices.filter((c) => normalizeSearchText(`${c.name} ${c.meta ?? ''}`).includes(q));
  const name = query.trim().replace(/\s+/g, ' ');
  const exact = choices.some((c) => normalizeSearchText(c.name) === q);
  const canAdd = onCreate !== undefined && name !== '' && !exact && name.length <= maxLength;
  const pick = (picked: string) => {
    onChange(picked);
    setOpen(false);
  };
  const add = () => {
    setBusy(true);
    setFailed(false);
    if (!onCreate) return;
    onCreate(name)
      .then((made) => pick(made.id))
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <PickerField
        id={id}
        label={label}
        compact
        placeholder={noneLabel}
        error={error}
        onOpen={() => {
          setQuery(current ? '' : initialQuery);
          setFailed(false);
          setOpen(true);
        }}
        value={
          current ? (
            <>
              <Icon name={icon} size={18} />
              <span className="picker-text">{current.name}</span>
            </>
          ) : null
        }
      />
      <Sheet open={open} title={label} onClose={() => setOpen(false)}>
        <form
          className="search-bar"
          onSubmit={(e) => {
            e.preventDefault();
            if (canAdd && !busy) add();
          }}
        >
          <Icon name="search" size={18} />
          <input
            type="search"
            className="search-bar-input"
            aria-label={searchLabel}
            placeholder={searchLabel}
            maxLength={maxLength}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </form>
        {canAdd && (
          <button
            type="button"
            className="choice-row"
            data-testid={testId ? `${testId}-add` : undefined}
            disabled={busy}
            onClick={add}
          >
            <Icon name="add" size={18} />
            <span className="choice-text">
              <span className="choice-name">{addLabel?.(name) ?? name}</span>
            </span>
          </button>
        )}
        {failed && (
          <p className="field-error" role="alert">
            {t('merchant.error.name')}
          </p>
        )}
        <NoneChoice label={noneLabel} current={value === ''} onPick={() => pick('')} />
        {shown.length === 0 && q !== '' && !canAdd ? (
          <p className="empty" role="status">
            {t('ds.noMatches')}
          </p>
        ) : (
          <ul className="choice-list">
            {shown.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="choice-row"
                  aria-current={c.id === value ? 'true' : undefined}
                  onClick={() => pick(c.id)}
                >
                  <Icon name={icon} size={18} />
                  <span className="choice-text">
                    <span className="choice-name">{c.name}</span>
                    {c.meta ? <span className="choice-meta">{c.meta}</span> : null}
                  </span>
                  {c.id === value && <Icon name="check" size={18} className="tree-check" />}
                </button>
              </li>
            ))}
          </ul>
        )}
      </Sheet>
    </>
  );
}
