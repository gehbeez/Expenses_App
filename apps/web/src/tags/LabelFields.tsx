'use client';

// EP-039 PR B (B1, D11): the S04 tag and event fields. Choosing a tag or an event is a
// metadata change that posts nothing (ADR-020, ADR-045); these fields only pick ids.
import type { Event, Tag } from '@expense-planner/contracts';
import { eventCovers, normalizeSearchText } from '@expense-planner/domain';
import { useId, useState } from 'react';
import { Icon } from '../components/Icon.tsx';
import { NoneChoice, PickerField, Sheet } from '../components/selectors.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';

/**
 * Tags (B1): a field that opens a sheet with a search, one check box per tag and "Add tag" when
 * the search names no tag; the chosen tags show as chips under the field, each removable.
 */
export function TagSelector({
  id,
  tags,
  value,
  onChange,
  onCreate,
}: {
  id: string;
  tags: readonly Pick<Tag, 'id' | 'name'>[];
  value: readonly string[];
  onChange: (ids: string[]) => void;
  /** Makes the tag (or finds the one with that name, D4) and returns it. */
  onCreate: (name: string) => Promise<Pick<Tag, 'id' | 'name'>>;
}) {
  const { t } = useLanguage();
  const searchId = useId();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = value
    .map((v) => tags.find((tag) => tag.id === v))
    .filter((tag): tag is Pick<Tag, 'id' | 'name'> => tag !== undefined);
  const q = normalizeSearchText(query);
  const shown = q === '' ? tags : tags.filter((tag) => normalizeSearchText(tag.name).includes(q));
  const exact = tags.some((tag) => normalizeSearchText(tag.name) === q);
  const name = query.trim().replace(/\s+/g, ' ');
  const canAdd = name !== '' && !exact && name.length <= 40;
  const toggle = (tagId: string) =>
    onChange(value.includes(tagId) ? value.filter((v) => v !== tagId) : [...value, tagId]);
  const add = () => {
    setBusy(true);
    setFailed(false);
    onCreate(name)
      .then((tag) => {
        if (!value.includes(tag.id)) onChange([...value, tag.id]);
        setQuery('');
      })
      .catch(() => setFailed(true))
      .finally(() => setBusy(false));
  };
  return (
    <>
      <PickerField
        id={id}
        label={t('tx.tags')}
        compact
        placeholder={t('tx.tags.none')}
        onOpen={() => setOpen(true)}
        value={
          chosen.length > 0 ? (
            <>
              <Icon name="tag" size={18} />
              <span className="picker-text">{chosen.map((tag) => tag.name).join(', ')}</span>
            </>
          ) : null
        }
      />
      {chosen.length > 0 && (
        <div className="history-chips" data-testid="tx-tag-chips">
          {chosen.map((tag) => (
            <button
              key={tag.id}
              type="button"
              className="filter-chip filter-chip-remove"
              aria-label={t('tx.tags.remove', { name: tag.name })}
              onClick={() => toggle(tag.id)}
            >
              <span>{tag.name}</span>
              <Icon name="close" size={14} />
            </button>
          ))}
        </div>
      )}
      <Sheet open={open} title={t('tx.tags.choose')} onClose={() => setOpen(false)}>
        <form
          className="search-bar"
          onSubmit={(e) => {
            // Enter adds the typed tag when it is new, as the button would.
            e.preventDefault();
            if (canAdd && !busy) add();
          }}
        >
          <Icon name="search" size={18} />
          <input
            id={searchId}
            type="search"
            className="search-bar-input"
            aria-label={t('tag.search')}
            placeholder={t('tag.search')}
            maxLength={60}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </form>
        {canAdd && (
          <button
            type="button"
            className="choice-row"
            data-testid="tag-add"
            disabled={busy}
            onClick={add}
          >
            <Icon name="add" size={18} />
            <span className="choice-text">
              <span className="choice-name">{t('tx.tags.add', { name })}</span>
            </span>
          </button>
        )}
        {failed && (
          <p className="field-error" role="alert">
            {t('tag.error.name')}
          </p>
        )}
        {tags.length === 0 && !canAdd ? (
          <p className="empty">{t('tx.tags.empty')}</p>
        ) : shown.length === 0 && !canAdd ? (
          <p className="empty" role="status">
            {t('ds.noMatches')}
          </p>
        ) : (
          <ul className="choice-list" data-testid="tag-choices">
            {shown.map((tag) => {
              const checked = value.includes(tag.id);
              return (
                <li key={tag.id}>
                  <button
                    type="button"
                    className="choice-row"
                    role="checkbox"
                    aria-checked={checked}
                    onClick={() => toggle(tag.id)}
                  >
                    <Icon name="tag" size={18} />
                    <span className="choice-text">
                      <span className="choice-name">{tag.name}</span>
                    </span>
                    {checked && <Icon name="check" size={18} className="tree-check" />}
                  </button>
                </li>
              );
            })}
          </ul>
        )}
        <div className="actions">
          <button type="button" className="button-primary" onClick={() => setOpen(false)}>
            {t('tx.tags.done')}
          </button>
        </div>
      </Sheet>
    </>
  );
}

/**
 * The event of an income or expense (D5: one). Events covering the transaction's date come
 * first under "On this date" (D11); nothing is chosen for the user.
 */
export function EventSelector({
  id,
  events,
  date,
  value,
  onChange,
}: {
  id: string;
  events: readonly Event[];
  /** The transaction's local date, YYYY-MM-DD. */
  date: string;
  value: string;
  onChange: (id: string) => void;
}) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const current = events.find((e) => e.id === value) ?? null;
  const onDate = events.filter((e) => eventCovers(e, date));
  const others = events.filter((e) => !eventCovers(e, date));
  const pick = (picked: string) => {
    onChange(picked);
    setOpen(false);
  };
  const list = (group: readonly Event[]) => (
    <ul className="choice-list">
      {group.map((e) => (
        <li key={e.id}>
          <button
            type="button"
            className="choice-row"
            aria-current={e.id === value ? 'true' : undefined}
            onClick={() => pick(e.id)}
          >
            <Icon name="event" size={18} />
            <span className="choice-text">
              <span className="choice-name">{e.name}</span>
              {e.archivedAt !== null && <span className="choice-meta">{t('ds.archived')}</span>}
            </span>
            {e.id === value && <Icon name="check" size={18} className="tree-check" />}
          </button>
        </li>
      ))}
    </ul>
  );
  return (
    <>
      <PickerField
        id={id}
        label={t('tx.event')}
        compact
        placeholder={t('tx.event.none')}
        onOpen={() => setOpen(true)}
        value={
          current ? (
            <>
              <Icon name="event" size={18} />
              <span className="picker-text">{current.name}</span>
            </>
          ) : null
        }
      />
      <Sheet open={open} title={t('tx.event')} onClose={() => setOpen(false)}>
        <NoneChoice label={t('tx.event.none')} current={value === ''} onPick={() => pick('')} />
        {onDate.length > 0 && (
          <>
            <p className="tree-section">{t('tx.event.onDate')}</p>
            {list(onDate)}
          </>
        )}
        {others.length > 0 && (
          <>
            {onDate.length > 0 && <p className="tree-section">{t('tx.event.others')}</p>}
            {list(others)}
          </>
        )}
      </Sheet>
    </>
  );
}
