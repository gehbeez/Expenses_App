// EP-048 (ADR-022, D4, D5, D8): S04's split lines on Android. Each line has a category, an amount
// and an optional note; what is left to allocate is announced as it changes. A refused save is
// said next to Save, as on the rest of S04.
import { CurrencyAmountInput } from '../components/premium.tsx';
import {
  amountText,
  categoryPickerTree,
  parsePositiveAmount,
  splitRemainderMinor,
  type CategoryOption,
  type SplitLineForm,
  type TransactionEditor,
  type TransactionForm,
} from '@expense-planner/application';
import { normalizeSearchText } from '@expense-planner/domain';
import { formatAmount, toIsolatedText, type CategoryLook } from '@expense-planner/ui';
import { StyleSheet, View } from 'react-native';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Field } from '../components/Field.tsx';
import { CategorySelector } from '../components/selectors.tsx';
import { Text } from '../components/Text.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';

const EMPTY_LINE: SplitLineForm = { categoryId: '', amount: '', note: '' };

export function SplitLines({
  editor,
  form,
  categories,
  lookOf,
  recentIds,
  onChange,
}: {
  editor: TransactionEditor;
  form: TransactionForm;
  categories: readonly CategoryOption[];
  lookOf: (node: { id: string }) => CategoryLook;
  recentIds: readonly string[];
  onChange: (split: SplitLineForm[]) => void;
}) {
  const { t, language } = useLanguage();
  const colors = useTheme();
  const lines = form.split ?? [];
  const wallet = editor.wallets.find((w) => w.id === form.walletId);
  const left = splitRemainderMinor(editor, form);
  const money = (minor: number) =>
    wallet
      ? toIsolatedText(formatAmount({ currency: wallet.currency, amountMinor: minor }, language))
      : '';
  const update = (i: number, changes: Partial<SplitLineForm>) =>
    onChange(lines.map((l, j) => (j === i ? { ...l, ...changes } : l)));
  const restInto = (i: number) => {
    if (!wallet || left === null || left <= 0) return;
    const current = parsePositiveAmount(lines[i]?.amount ?? '', wallet.currency) ?? 0;
    update(i, { amount: amountText(current + left, wallet.currency) });
  };
  return (
    <View style={styles.block} testID="split-lines">
      <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">
        {t('tx.split.legend')}
      </Text>
      {lines.map((line, i) => {
        const n = String(i + 1);
        return (
          <Card key={i}>
            <View testID={`split-line-${i}`} style={styles.line}>
              <Text style={[styles.lineTitle, { color: colors.text }]}>
                {t('tx.split.line', { n })}
              </Text>
              <CategorySelector
                label={t('tx.split.category', { n })}
                nodes={categoryPickerTree(categories, { selectedId: line.categoryId || null })}
                value={line.categoryId || null}
                onChange={(categoryId) => update(i, { categoryId })}
                lookOf={lookOf}
                recentIds={recentIds}
                normalize={normalizeSearchText}
                testID={`split-category-${i}`}
              />
              <CurrencyAmountInput
                compact
                currency={wallet?.currency ?? ''}
                label={t('tx.split.amount', { n })}
                value={line.amount}
                onChange={(amount) => update(i, { amount })}
                keyboardType="numbers-and-punctuation"
                testID={`split-amount-${i}`}
              />
              <Field
                label={t('tx.split.note', { n })}
                value={line.note}
                onChangeText={(note) => update(i, { note })}
                testID={`split-note-${i}`}
              />
              <View style={styles.actions}>
                {left !== null && left > 0 && (
                  <Button
                    kind="secondary"
                    size="compact"
                    label={t('tx.split.rest')}
                    onPress={() => restInto(i)}
                    testID={`split-rest-${i}`}
                  />
                )}
                {lines.length > 2 && (
                  <Button
                    kind="secondary"
                    size="compact"
                    label={t('tx.split.remove', { n })}
                    onPress={() => onChange(lines.filter((_, j) => j !== i))}
                    testID={`split-remove-${i}`}
                  />
                )}
              </View>
            </View>
          </Card>
        );
      })}
      <Text
        accessibilityLiveRegion="polite"
        style={{ color: left !== null && left < 0 ? colors.expense : colors.textMuted }}
        testID="split-left"
      >
        {left === null
          ? ''
          : left === 0
            ? t('tx.split.done')
            : left > 0
              ? t('tx.split.left', { amount: money(left) })
              : t('tx.split.over', { amount: money(-left) })}
      </Text>
      <View style={styles.actions}>
        <Button
          kind="secondary"
          size="compact"
          label={t('tx.split.add')}
          onPress={() => onChange([...lines, EMPTY_LINE])}
          testID="split-add"
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  block: { gap: 8, marginBottom: 12 },
  title: { fontSize: 16, fontWeight: '600' },
  line: { gap: 8 },
  lineTitle: { fontWeight: '600' },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
});
