import {
  BudgetError,
  budgetFormOverlaps,
  openBudgetEditor,
  saveBudget,
  type BudgetEditor,
  type BudgetForm,
  type BudgetProblem,
  categoryPickerTree,
  type CategoryPickerNode,
} from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { RADIUS, SPACE, TYPE, categoryLook } from '@expense-planner/ui';
import { normalizeSearchText } from '@expense-planner/domain';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { Icon } from '../components/Icon.tsx';
import { CategoryIcon, CurrencyAmountInput } from '../components/premium.tsx';
import { CategoryTreeSelector, Sheet } from '../components/selectors.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { AlertText } from '../components/AlertText.tsx';

/** S09 budget editor (EP-013), above the tabs: no id creates, an id edits. */
export function BudgetEditorScreen({ id }: { id: string | null }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const editor = useQuery({
    queryKey: ['budgets', 'editor', id ?? 'new'],
    queryFn: () => openBudgetEditor(active, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (editor.isError) {
    return (
      <Screen title={t('screen.S09')} testID="screen-S09">
        <ScreenError message={t('bud.error.notFound')} onRetry={() => void editor.refetch()} />
      </Screen>
    );
  }
  return <EditorForm editor={editor.data} />;
}

function EditorForm({ editor }: { editor: BudgetEditor }) {
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<BudgetForm>(editor.form);
  const [problem, setProblem] = useState<BudgetProblem | 'generic' | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<BudgetForm>) => setForm((f) => ({ ...f, ...changes }));
  const overlaps = budgetFormOverlaps(editor, form);
  const [picking, setPicking] = useState(false);
  // A listed archived category stays choosable, so it can be removed.
  const enable = (nodes: readonly CategoryPickerNode[]): CategoryPickerNode[] =>
    nodes.map((n) => ({
      ...n,
      disabled: n.disabled && !form.categoryIds.includes(n.id),
      children: enable(n.children),
    }));
  const nodes = enable(categoryPickerTree(editor.categories));
  const byId = new Map(editor.categories.map((o) => [o.category.id, o]));
  const lookOf = (node: { id: string }) => {
    const c = byId.get(node.id)?.category;
    return categoryLook({
      icon: c?.icon ?? null,
      color: c?.color ?? null,
      parentColor: c?.parentId ? (byId.get(c.parentId)?.category.color ?? null) : null,
    });
  };
  const toggle = (cid: string) =>
    set({
      categoryIds: form.categoryIds.includes(cid)
        ? form.categoryIds.filter((x) => x !== cid)
        : [...form.categoryIds, cid],
    });
  const err = (field: BudgetProblem) => (problem === field ? t(`bud.error.${field}`) : null);
  return (
    <Screen title={editor.budget ? t('screen.S09') : t('bud.add')} testID="screen-S09">
      <Text style={{ color: colors.textMuted }}>{t('bud.monthly')}</Text>
      <Field
        label={t('bud.name')}
        value={form.name}
        onChangeText={(name) => set({ name })}
        error={err('name')}
        testID="budget-name"
      />
      <CurrencyAmountInput
        compact
        currency={form.currency}
        label={t('bud.amount')}
        value={form.amount}
        onChange={(amount) => set({ amount })}
        keyboardType="decimal-pad"
        error={err('amount')}
        testID="budget-amount"
      />
      {editor.currencies.length > 1 && (
        <ChoiceList
          label={t('bud.currency')}
          choices={editor.currencies.map((c) => ({ value: c, label: c }))}
          value={form.currency}
          onChange={(c) => set({ currency: c as CurrencyCode })}
          testID="budget-currency"
        />
      )}
      {/* D2: the tree picker with checkboxes in a sheet; the chosen ones show as chips. */}
      <Text style={[styles.label, { color: colors.text }]}>{t('bud.categories')}</Text>
      <Text style={{ color: colors.textMuted, marginTop: SPACE.xs }}>
        {t('bud.categories.hint')}
      </Text>
      {form.categoryIds.length > 0 && (
        <View style={styles.chips}>
          {form.categoryIds.map((cid) => {
            const look = lookOf({ id: cid });
            const name = byId.get(cid)?.fullName ?? cid;
            return (
              <Pressable
                key={cid}
                accessibilityRole="button"
                accessibilityLabel={t('bud.removeCategory', { name })}
                onPress={() => toggle(cid)}
                hitSlop={{ top: 6, bottom: 6 }}
                testID={`budget-chosen-${cid}`}
                style={[
                  styles.chip,
                  { borderColor: colors.accent, backgroundColor: colors.accentSoft },
                ]}
              >
                <CategoryIcon icon={look.icon} colorKey={look.key} size={24} />
                <Text style={[styles.chipText, { color: colors.text }]}>{name}</Text>
                <Icon name="close" size={14} color={colors.text} />
              </Pressable>
            );
          })}
        </View>
      )}
      <View style={styles.choose}>
        <Button
          kind="secondary"
          size="compact"
          label={t('bud.chooseCategories')}
          onPress={() => setPicking(true)}
          testID="budget-categories"
        />
      </View>
      <Sheet
        open={picking}
        title={t('bud.categories')}
        onClose={() => setPicking(false)}
        testID="budget-category-sheet"
        footer={
          <Button
            label={t('bud.done')}
            onPress={() => setPicking(false)}
            testID="budget-categories-done"
          />
        }
      >
        <CategoryTreeSelector
          nodes={nodes}
          selected={form.categoryIds}
          onSelect={toggle}
          lookOf={lookOf}
          multiple
          normalize={normalizeSearchText}
        />
      </Sheet>
      {err('categories') && (
        <AlertText style={{ color: colors.expense }}>{err('categories')}</AlertText>
      )}
      {overlaps.length > 0 && (
        <View testID="budget-overlap">
          <Card>
            <Text style={{ color: colors.text }}>
              {t('bud.overlap', { names: overlaps.map((b) => b.name).join(', ') })}
            </Text>
          </Card>
        </View>
      )}
      {(problem === 'taken' ||
        problem === 'conflict' ||
        problem === 'notFound' ||
        problem === 'generic') && (
        <AlertText style={{ color: colors.expense }}>
          {problem === 'generic' ? t('error.generic') : t(`bud.error.${problem}`)}
        </AlertText>
      )}
      <View style={styles.actions}>
        <Button
          label={t('common.save')}
          disabled={busy}
          testID="budget-save"
          onPress={() => {
            setBusy(true);
            setProblem(null);
            saveBudget(deps, active, editor, form)
              .then(() => {
                toast.saved();
                router.back();
              })
              .catch((e: unknown) => setProblem(e instanceof BudgetError ? e.problem : 'generic'))
              .finally(() => setBusy(false));
          }}
        />
        <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.lg },
  label: { fontSize: TYPE.label.size, fontWeight: '600', marginTop: SPACE.lg },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
    minHeight: 36,
    maxWidth: '100%',
    paddingHorizontal: SPACE.sm,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
  },
  chipText: { fontSize: TYPE.label.size, fontWeight: '600', flexShrink: 1 },
  choose: { flexDirection: 'row', marginTop: SPACE.sm },
});
