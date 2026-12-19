// EP-045 (ADR-053): the merchant field of S04 and S18 and the product field of S18 items, on
// Android. A field that opens the shared sheet with a search, "None", every choice by name, and
// "Add …" when the search names none. Choosing posts nothing; adding makes the record at once.
import { normalizeSearchText } from '@expense-planner/domain';
import { RADIUS, SPACE, TYPE, type IconName } from '@expense-planner/ui';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { AlertText } from '../components/AlertText.tsx';
import { Icon } from '../components/Icon.tsx';
import { Text } from '../components/Text.tsx';
import { SearchBar } from '../components/premium.tsx';
import { NoneChoice, PickerField, Sheet } from '../components/selectors.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

export interface NamedChoice {
  id: string;
  name: string;
  meta?: string | null;
}

export function NamedSelector({
  label,
  icon,
  choices,
  value,
  noneLabel,
  searchLabel,
  addLabel,
  initialQuery = '',
  maxLength = 80,
  onChange,
  onCreate,
  testID,
}: {
  label: string;
  icon: IconName;
  choices: readonly NamedChoice[];
  value: string;
  noneLabel: string;
  searchLabel: string;
  addLabel?: (name: string) => string;
  /** The search text the sheet opens with (an item's description for its product). */
  initialQuery?: string;
  maxLength?: number;
  onChange: (id: string) => void;
  /** Absent (an asset, EP-042, needs its own form): the sheet offers no "Add …". */
  onCreate?: (name: string) => Promise<NamedChoice>;
  testID: string;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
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
        label={label}
        placeholder={noneLabel}
        onOpen={() => {
          setQuery(current ? '' : initialQuery);
          setFailed(false);
          setOpen(true);
        }}
        testID={testID}
        value={
          current ? (
            <>
              <Icon name={icon} size={18} color={colors.textMuted} />
              <Text numberOfLines={1} style={[styles.body, styles.flex, { color: colors.text }]}>
                {current.name}
              </Text>
            </>
          ) : null
        }
      />
      <Sheet open={open} title={label} onClose={() => setOpen(false)} testID={`${testID}-sheet`}>
        <SearchBar
          value={query}
          onChange={setQuery}
          label={searchLabel}
          placeholder={searchLabel}
          testID={`${testID}-search`}
        />
        {canAdd && (
          <Pressable
            accessibilityRole="button"
            disabled={busy}
            onPress={add}
            testID={`${testID}-add`}
            style={styles.choice}
          >
            <Icon name="add" size={18} color={colors.accentText} />
            <Text style={[styles.body, styles.bold, styles.flex, { color: colors.text }]}>
              {addLabel?.(name) ?? name}
            </Text>
          </Pressable>
        )}
        {failed && (
          <AlertText style={{ color: colors.expense }}>{t('merchant.error.name')}</AlertText>
        )}
        <NoneChoice label={noneLabel} current={value === ''} onPick={() => pick('')} />
        {shown.length === 0 && q !== '' && !canAdd ? (
          <Text style={{ color: colors.textMuted }}>{t('ds.noMatches')}</Text>
        ) : (
          shown.map((c) => {
            const on = c.id === value;
            return (
              <Pressable
                key={c.id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                onPress={() => pick(c.id)}
                testID={`${testID}-choice-${c.name}`}
                style={[styles.choice, on && { backgroundColor: colors.accentSoft }]}
              >
                <Icon name={icon} size={18} color={colors.textMuted} />
                <View style={styles.flex}>
                  <Text style={[styles.body, { color: colors.text }]}>{c.name}</Text>
                  {c.meta ? (
                    <Text style={[styles.caption, { color: colors.textMuted }]}>{c.meta}</Text>
                  ) : null}
                </View>
                {on && <Icon name="check" size={18} color={colors.accentText} />}
              </Pressable>
            );
          })
        )}
      </Sheet>
    </>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 0 },
  bold: { fontWeight: '600' },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  choice: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.md,
    minHeight: 56,
    paddingHorizontal: SPACE.sm,
    borderRadius: RADIUS.md,
  },
});
