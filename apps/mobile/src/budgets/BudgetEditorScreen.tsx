import {
  BudgetError,
  budgetFormOverlaps,
  openBudgetEditor,
  saveBudget,
  type BudgetEditor,
  type BudgetForm,
  type BudgetProblem,
} from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { SPACE } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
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
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<BudgetForm>(editor.form);
  const [problem, setProblem] = useState<BudgetProblem | 'generic' | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<BudgetForm>) => setForm((f) => ({ ...f, ...changes }));
  const overlaps = budgetFormOverlaps(editor, form);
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
      <Field
        label={t('bud.amount')}
        value={form.amount}
        onChangeText={(amount) => set({ amount })}
        keyboardType="decimal-pad"
        ltr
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
      <CheckList
        label={t('bud.categories')}
        items={editor.categories.map((o) => ({ value: o.category.id, label: o.fullName }))}
        selected={form.categoryIds}
        onToggle={(id) =>
          set({
            categoryIds: form.categoryIds.includes(id)
              ? form.categoryIds.filter((x) => x !== id)
              : [...form.categoryIds, id],
          })
        }
        testID="budget-category"
      />
      <Text style={{ color: colors.textMuted, marginTop: SPACE.xs }}>
        {t('bud.categories.hint')}
      </Text>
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
              .then(() => router.back())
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
});
