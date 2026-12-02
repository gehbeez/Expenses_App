// EP-039 PR B (B1, D11): the S04 tag and event fields on Android. Choosing a tag or an event is a
// metadata change that posts nothing (ADR-020, ADR-045); these fields only pick ids.
import type { Event, Tag } from '@expense-planner/contracts';
import { eventCovers, normalizeSearchText } from '@expense-planner/domain';
import { RADIUS, SPACE, TYPE } from '@expense-planner/ui';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AlertText } from '../components/AlertText.tsx';
import { Button } from '../components/Button.tsx';
import { Icon } from '../components/Icon.tsx';
import { Text } from '../components/Text.tsx';
import { SearchBar } from '../components/premium.tsx';
import { NoneChoice, PickerField, Sheet } from '../components/selectors.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

type TagChoice = Pick<Tag, 'id' | 'name'>;

/**
 * Tags (B1): a field that opens a sheet with a search, one check box per tag and "Add tag" when
 * the search names no tag; the chosen tags show as chips under the field, each removable.
 */
export function TagSelector({
  tags,
  value,
  onChange,
  onCreate,
}: {
  tags: readonly TagChoice[];
  value: readonly string[];
  onChange: (ids: string[]) => void;
  /** Makes the tag (or finds the one with that name, D4) and returns it. */
  onCreate: (name: string) => Promise<TagChoice>;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const chosen = value
    .map((v) => tags.find((tag) => tag.id === v))
    .filter((tag): tag is TagChoice => tag !== undefined);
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
        label={t('tx.tags')}
        placeholder={t('tx.tags.none')}
        onOpen={() => setOpen(true)}
        testID="tx-tags"
        value={
          chosen.length > 0 ? (
            <>
              <Icon name="tag" size={18} color={colors.textMuted} />
              <Text numberOfLines={1} style={[styles.body, styles.flex, { color: colors.text }]}>
                {chosen.map((tag) => tag.name).join(', ')}
              </Text>
            </>
          ) : null
        }
      />
      {chosen.length > 0 && (
        <View style={styles.chips} testID="tx-tag-chips">
          {chosen.map((tag) => (
            <Pressable
              key={tag.id}
              accessibilityRole="button"
              accessibilityLabel={t('tx.tags.remove', { name: tag.name })}
              onPress={() => toggle(tag.id)}
              style={[
                styles.chip,
                { borderColor: colors.accent, backgroundColor: colors.accentSoft },
              ]}
            >
              <Text style={[styles.label, styles.bold, { color: colors.text }]}>{tag.name}</Text>
              <Icon name="close" size={14} color={colors.text} />
            </Pressable>
          ))}
        </View>
      )}
      <Sheet
        open={open}
        title={t('tx.tags.choose')}
        onClose={() => setOpen(false)}
        testID="tag-sheet"
        footer={
          <Button label={t('tx.tags.done')} onPress={() => setOpen(false)} testID="tag-done" />
        }
      >
        <SearchBar
          value={query}
          onChange={setQuery}
          label={t('tag.search')}
          placeholder={t('tag.search')}
          testID="tag-search"
        />
        {canAdd && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={add}
            testID="tag-add"
            style={styles.choice}
          >
            <Icon name="add" size={18} color={colors.accentText} />
            <Text style={[styles.body, styles.bold, styles.flex, { color: colors.text }]}>
              {t('tx.tags.add', { name })}
            </Text>
          </Pressable>
        )}
        {failed && <AlertText style={{ color: colors.expense }}>{t('tag.error.name')}</AlertText>}
        {tags.length === 0 && !canAdd ? (
          <Text style={{ color: colors.textMuted }}>{t('tx.tags.empty')}</Text>
        ) : shown.length === 0 && !canAdd ? (
          <Text style={{ color: colors.textMuted }}>{t('ds.noMatches')}</Text>
        ) : (
          shown.map((tag) => {
            const checked = value.includes(tag.id);
            return (
              <Pressable
                key={tag.id}
                accessibilityRole="checkbox"
                accessibilityState={{ checked }}
                onPress={() => toggle(tag.id)}
                testID={`tag-choice-${tag.name}`}
                style={[styles.choice, checked && { backgroundColor: colors.accentSoft }]}
              >
                <Icon name="tag" size={18} color={colors.textMuted} />
                <Text style={[styles.body, styles.flex, { color: colors.text }]}>{tag.name}</Text>
                {checked && <Icon name="check" size={18} color={colors.accentText} />}
              </Pressable>
            );
          })
        )}
      </Sheet>
    </>
  );
}

/**
 * The event of an income or expense (D5: one). Events covering the transaction's date come
 * first under "On this date" (D11); nothing is chosen for the user.
 */
export function EventSelector({
  events,
  date,
  value,
  onChange,
}: {
  events: readonly Event[];
  /** The transaction's local date, YYYY-MM-DD. */
  date: string;
  value: string;
  onChange: (id: string) => void;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  const [open, setOpen] = useState(false);
  const current = events.find((e) => e.id === value) ?? null;
  const onDate = events.filter((e) => eventCovers(e, date));
  const others = events.filter((e) => !eventCovers(e, date));
  const pick = (picked: string) => {
    onChange(picked);
    setOpen(false);
  };
  const section = (label: string) => (
    <Text
      accessibilityRole="header"
      style={[styles.caption, styles.bold, { color: colors.textMuted }]}
    >
      {label}
    </Text>
  );
  const list = (group: readonly Event[]) =>
    group.map((e) => {
      const on = e.id === value;
      return (
        <Pressable
          key={e.id}
          accessibilityRole="button"
          accessibilityState={{ selected: on }}
          onPress={() => pick(e.id)}
          testID={`event-choice-${e.name}`}
          style={[styles.choice, on && { backgroundColor: colors.accentSoft }]}
        >
          <Icon name="event" size={18} color={colors.textMuted} />
          <View style={styles.flex}>
            <Text style={[styles.body, { color: colors.text }]}>{e.name}</Text>
            {e.archivedAt !== null && (
              <Text style={[styles.caption, { color: colors.textMuted }]}>{t('ds.archived')}</Text>
            )}
          </View>
          {on && <Icon name="check" size={18} color={colors.accentText} />}
        </Pressable>
      );
    });
  return (
    <>
      <PickerField
        label={t('tx.event')}
        placeholder={t('tx.event.none')}
        onOpen={() => setOpen(true)}
        testID="tx-event"
        value={
          current ? (
            <>
              <Icon name="event" size={18} color={colors.textMuted} />
              <Text numberOfLines={1} style={[styles.body, styles.flex, { color: colors.text }]}>
                {current.name}
              </Text>
            </>
          ) : null
        }
      />
      <Sheet open={open} title={t('tx.event')} onClose={() => setOpen(false)} testID="event-sheet">
        <NoneChoice label={t('tx.event.none')} current={value === ''} onPick={() => pick('')} />
        {onDate.length > 0 && (
          <>
            {section(t('tx.event.onDate'))}
            {list(onDate)}
          </>
        )}
        {others.length > 0 && (
          <>
            {onDate.length > 0 && section(t('tx.event.others'))}
            {list(others)}
          </>
        )}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  bold: { fontWeight: '600' },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  label: { fontSize: TYPE.label.size, lineHeight: TYPE.label.lineHeight },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
    minHeight: 48,
    paddingHorizontal: SPACE.md,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
  },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    minHeight: 56,
    paddingHorizontal: SPACE.sm,
    borderRadius: RADIUS.md,
  },
});
