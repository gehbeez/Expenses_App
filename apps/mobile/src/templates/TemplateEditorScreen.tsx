import {
  TemplateError,
  categoryPickerTree,
  openTemplateEditor,
  saveTemplate,
  type TemplateEditor,
  type TemplateForm,
  type TemplateProblem,
} from '@expense-planner/application';
import type { HistoryType, Priority } from '@expense-planner/contracts';
import { normalizeSearchText } from '@expense-planner/domain';
import { SPACE, categoryLook } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, Switch, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { Button } from '../components/Button.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { CurrencyAmountInput } from '../components/premium.tsx';
import { CategorySelector, WalletSelector, type WalletChoice } from '../components/selectors.tsx';
import { Screen } from '../components/Screen.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { ScreenError } from '../components/ScreenError.tsx';
import { AlertText } from '../components/AlertText.tsx';

const TYPES: readonly HistoryType[] = ['expense', 'income', 'transfer'];
const PRIORITIES: readonly Priority[] = ['essential', 'normal', 'discretionary'];

/** S13 template editor (EP-015), above the tabs: no id creates, an id edits. */
export function TemplateEditorScreen({ id }: { id: string | null }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const editor = useQuery({
    queryKey: ['templates', 'editor', id ?? 'new'],
    queryFn: () => openTemplateEditor(active, id),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (editor.isError) {
    return (
      <Screen title={t('screen.S13')} testID="screen-S13">
        <ScreenError message={t('tpl.error.notFound')} onRetry={() => void editor.refetch()} />
      </Screen>
    );
  }
  return <EditorForm editor={editor.data} />;
}

function EditorForm({ editor }: { editor: TemplateEditor }) {
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<TemplateForm>(editor.form);
  const [problem, setProblem] = useState<TemplateProblem | 'generic' | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<TemplateForm>) => setForm((f) => ({ ...f, ...changes }));
  const isTransfer = form.type === 'transfer';
  const categories = form.type === 'transfer' ? [] : editor.categories[form.type];
  const source = editor.wallets.find((w) => w.id === form.walletId);
  const destination = editor.wallets.find((w) => w.id === form.destinationWalletId);
  const crossCurrency =
    isTransfer && source && destination && source.currency !== destination.currency;
  const err = (field: TemplateProblem) => (problem === field ? t(`tpl.error.${field}`) : null);
  // Batch 2 (B2-3): the S04 pickers, each with its empty choice, as defaults are optional.
  const walletChoices: WalletChoice[] = editor.wallets.map((w) => ({
    id: w.id,
    name: w.name,
    type: w.type,
    currency: w.currency,
  }));
  const categoryNodes = categoryPickerTree(categories, { selectedId: form.categoryId || null });
  const byId = new Map(categories.map((o) => [o.category.id, o.category]));
  const lookOf = (node: { id: string }) => {
    const c = byId.get(node.id);
    return categoryLook({
      icon: c?.icon ?? null,
      color: c?.color ?? null,
      parentColor: c?.parentId ? (byId.get(c.parentId)?.color ?? null) : null,
    });
  };
  const errorOf = (field: TemplateProblem) => {
    const text = err(field);
    return text === null ? {} : { error: text };
  };

  return (
    <Screen
      title={editor.template ? t('screen.S13') : t('tpl.add')}
      testID="screen-S13"
      footer={
        <>
          <View style={styles.grow}>
            <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
          </View>
          <View style={styles.grow}>
            <Button
              label={t('common.save')}
              disabled={busy}
              testID="tpl-save"
              onPress={() => {
                setBusy(true);
                setProblem(null);
                saveTemplate(deps, active, editor, form)
                  .then(() => {
                    toast.saved();
                    router.back();
                  })
                  .catch((e: unknown) =>
                    setProblem(e instanceof TemplateError ? e.problem : 'generic'),
                  )
                  .finally(() => setBusy(false));
              }}
            />
          </View>
        </>
      }
    >
      <Text style={{ color: colors.textMuted }}>{t('tpl.hint')}</Text>
      <Field
        label={t('tpl.title')}
        value={form.title}
        onChangeText={(title) => set({ title })}
        error={err('title')}
        testID="tpl-title"
      />
      <ChoiceList
        label={t('tx.type')}
        choices={TYPES.map((type) => ({ value: type, label: t(`tx.type.${type}`) }))}
        value={form.type}
        onChange={(v) => {
          const type = v as HistoryType;
          set({ type, categoryId: '', priority: type === 'expense' ? form.priority : null });
        }}
        testID="tpl-type"
      />
      <CurrencyAmountInput
        label={t('tpl.amount')}
        value={form.amount}
        currency={source?.currency ?? ''}
        onChange={(amount) => set({ amount })}
        testID="tpl-amount"
        {...errorOf('amount')}
      />
      <WalletSelector
        label={isTransfer ? t('tx.source') : t('tpl.wallet')}
        wallets={walletChoices}
        value={form.walletId || null}
        onChange={(walletId) => set({ walletId })}
        noneLabel={t('tpl.noWallet')}
        testID="tpl-wallet"
        {...errorOf('wallet')}
      />
      {isTransfer && (
        <WalletSelector
          label={t('tpl.destination')}
          wallets={walletChoices.filter((w) => w.id !== form.walletId)}
          value={form.destinationWalletId || null}
          onChange={(destinationWalletId) => set({ destinationWalletId })}
          noneLabel={t('tpl.noWallet')}
          testID="tpl-destination"
          {...errorOf('destinationWallet')}
        />
      )}
      {crossCurrency && (
        <Field
          label={t('tx.received')}
          value={form.destinationAmount}
          onChangeText={(destinationAmount) => set({ destinationAmount })}
          keyboardType="decimal-pad"
          ltr
          error={err('destinationAmount')}
          testID="tpl-received"
        />
      )}
      {!isTransfer && (
        <CategorySelector
          label={t('tpl.category')}
          nodes={categoryNodes}
          value={form.categoryId || null}
          onChange={(categoryId) => set({ categoryId })}
          lookOf={lookOf}
          normalize={normalizeSearchText}
          noneLabel={t('tpl.noCategory')}
          testID="tpl-category"
        />
      )}
      {form.type === 'expense' && (
        <ChoiceList
          label={t('tx.priority')}
          choices={[
            { value: '', label: t('priority.none') },
            ...PRIORITIES.map((p) => ({ value: p, label: t(`priority.${p}`) })),
          ]}
          value={form.priority ?? ''}
          onChange={(v) => set({ priority: (v || null) as Priority | null })}
          testID="tpl-priority"
        />
      )}
      {isTransfer && (
        <Field
          label={t('tx.fee')}
          value={form.fee}
          onChangeText={(fee) => set({ fee })}
          keyboardType="decimal-pad"
          ltr
          error={err('fee')}
          testID="tpl-fee"
        />
      )}
      {!isTransfer && (
        <View style={styles.switchRow}>
          <Text style={{ color: colors.text, flex: 1 }}>{t('tx.exclude')}</Text>
          <Switch
            accessibilityLabel={t('tx.exclude')}
            value={form.excludeFromBalance}
            onValueChange={(excludeFromBalance) => set({ excludeFromBalance })}
          />
        </View>
      )}
      <Field
        label={t('tx.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        multiline
        error={err('note')}
        testID="tpl-note"
      />
      {(problem === 'conflict' || problem === 'notFound' || problem === 'generic') && (
        <AlertText style={{ color: colors.expense }}>
          {problem === 'generic' ? t('error.generic') : t(`tpl.error.${problem}`)}
        </AlertText>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  switchRow: { flexDirection: 'row', alignItems: 'center', marginTop: SPACE.lg, gap: SPACE.md },
  grow: { flex: 1 },
});
