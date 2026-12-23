// EP-040 (ADR-028; Batch 11 D6) on Android: S08's Member budgets section, below the category
// budgets and never in their totals, the same card on S14, and the member budget form. A member
// budget is the person's share of spending in a month; it never posts.
import {
  MemberBudgetError,
  archiveMemberBudget,
  categoryPickerTree,
  drillDownFilter,
  historyFilterToParams,
  memberBudgetMonth,
  openMemberBudgetEditor,
  saveMemberBudgetForm,
  unarchiveMemberBudget,
  type CategoryPickerNode,
  type MemberBudgetCard,
  type MemberBudgetEditor,
  type MemberBudgetForm,
  type MemberBudgetProblem,
} from '@expense-planner/application';
import type { CurrencyCode } from '@expense-planner/contracts';
import { normalizeSearchText, periodOf } from '@expense-planner/domain';
import { RADIUS, SPACE, TYPE, categoryLook, personDisplayName } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { Icon } from '../components/Icon.tsx';
import { CategoryIcon, CurrencyAmountInput } from '../components/premium.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { CategoryTreeSelector, Sheet } from '../components/selectors.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useTheme } from '../theme/useTheme.ts';
import { usePersonLabel } from '../transactions/ForField.tsx';

export const memberBudgetEditRoute = (target: { id?: string; personId?: string } = {}) => ({
  pathname: '/member-budget-edit' as const,
  params: {
    ...(target.id ? { id: target.id } : {}),
    ...(target.personId ? { person: target.personId } : {}),
  },
});

export function MemberBudgetsSection({ month }: { month: string }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const view = useQuery({
    queryKey: ['family', 'budgets', month],
    queryFn: () => memberBudgetMonth(active, month),
    placeholderData: (previous) => previous,
  });
  return (
    <View style={styles.section} testID="member-budgets">
      <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>
        {t('member.section')}
      </Text>
      <Text style={{ color: colors.textMuted }}>{t('member.sectionHint')}</Text>
      <View style={styles.actions}>
        <Button
          kind="secondary"
          size="compact"
          label={t('member.add')}
          onPress={() => router.push(memberBudgetEditRoute())}
          testID="member-budget-add"
        />
      </View>
      {view.isPending ? (
        <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : view.data.cards.length === 0 ? (
        <Text style={{ color: colors.textMuted }} testID="member-budgets-empty">
          {t('member.empty')}
        </Text>
      ) : (
        view.data.cards.map((card) => (
          <MemberBudgetItem key={card.budget.id} card={card} month={month} />
        ))
      )}
      {view.data && view.data.archived.length > 0 && (
        <Card title={t('member.archivedTitle')}>
          {view.data.archived.map((b) => (
            <Button
              key={b.id}
              kind="secondary"
              size="compact"
              label={b.name}
              onPress={() => router.push(memberBudgetEditRoute({ id: b.id }))}
              testID={`member-budget-archived-${b.name}`}
            />
          ))}
        </Card>
      )}
    </View>
  );
}

/** One member budget's month: spent, limit, left or over, and the status in words. */
export function MemberBudgetItem({
  card,
  month,
  showPerson = true,
}: {
  card: MemberBudgetCard;
  month: string;
  showPerson?: boolean;
}) {
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const { budget, use } = card;
  const money = (amountMinor: number) => ({ currency: budget.currency, amountMinor });
  const percent = Math.floor(use.utilizationBp / 100);
  const fill =
    use.status === 'exceeded'
      ? colors.expense
      : use.status === 'approaching'
        ? colors.warning
        : colors.income;
  const period = periodOf('month', `${month}-01`);
  const line = (label: string, amountMinor: number, testID?: string) => (
    <View style={styles.inline} {...(testID ? { testID } : {})}>
      <Text style={{ color: colors.textMuted }}>{label}</Text>
      <AmountText money={money(amountMinor)} />
    </View>
  );
  return (
    <View
      testID={`member-budget-${budget.name}`}
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
    >
      <Pressable
        accessibilityRole="link"
        onPress={() =>
          router.push({
            pathname: '/transactions',
            params: historyFilterToParams(
              drillDownFilter(period, budget.currency, {
                types: ['expense', 'refund'],
                forPersonIds: [budget.personId],
                categoryIds: budget.categoryIds,
              }),
            ),
          })
        }
        style={styles.head}
      >
        <CategoryIcon icon="people" />
        <Text style={[styles.title, { color: colors.text }]}>{budget.name}</Text>
      </Pressable>
      <View style={[styles.status, { borderColor: fill }]}>
        <Icon name={use.status === 'onTrack' ? 'check' : 'alert'} size={14} color={fill} />
        <Text style={[styles.statusText, { color: fill }]}>{t(`bud.status.${use.status}`)}</Text>
      </View>
      {showPerson && (
        <Text style={{ color: colors.textMuted }}>
          {t('member.for', {
            name: personDisplayName(card.personName, card.isSelf, language),
          })}
        </Text>
      )}
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={budget.name}
        accessibilityValue={{
          min: 0,
          max: 100,
          now: Math.min(percent, 100),
          text: t('bud.used', { percent: String(percent) }),
        }}
        style={[styles.meter, { backgroundColor: colors.border }]}
      >
        <View
          style={{ width: `${Math.min(percent, 100)}%`, height: '100%', backgroundColor: fill }}
        />
      </View>
      <Text style={{ color: colors.text }}>{t('bud.used', { percent: String(percent) })}</Text>
      {line(t('bud.limit'), budget.limitMinor)}
      {line(t('bud.spent'), use.spentMinor, 'member-budget-spent')}
      {line(use.leftMinor < 0 ? t('bud.over') : t('bud.remaining'), Math.abs(use.leftMinor))}
      <View style={styles.actions}>
        <Button
          kind="secondary"
          size="compact"
          label={t('bud.edit')}
          accessibilityLabel={`${t('bud.edit')}: ${budget.name}`}
          onPress={() => router.push(memberBudgetEditRoute({ id: budget.id }))}
          testID={`member-budget-edit-${budget.name}`}
        />
      </View>
    </View>
  );
}

/** The member budget form, above the tabs: no id adds (optionally for a person), an id edits. */
export function MemberBudgetEditorScreen({
  id,
  personId,
}: {
  id: string | null;
  personId: string | null;
}) {
  const { active } = useServices();
  const { t } = useLanguage();
  const editor = useQuery({
    queryKey: ['budgets', 'member', 'editor', id ?? 'new', personId ?? ''],
    queryFn: () => openMemberBudgetEditor(active, id, personId),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (editor.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (editor.isError) {
    const notFound =
      editor.error instanceof MemberBudgetError && editor.error.problem === 'notFound';
    return (
      <Screen title={t('member.title')} testID="screen-S08-member">
        <ScreenError
          message={t(notFound ? 'member.error.notFound' : 'error.generic')}
          onRetry={() => void editor.refetch()}
        />
      </Screen>
    );
  }
  return <MemberBudgetFormView editor={editor.data} />;
}

function MemberBudgetFormView({ editor }: { editor: MemberBudgetEditor }) {
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  // EP-109: a new member budget keeps the id the form opened with.
  const [id] = useState(() => editor.budget?.id ?? deps.ids.newId());
  const [form, setForm] = useState<MemberBudgetForm>(editor.form);
  const [problem, setProblem] = useState<MemberBudgetProblem | 'generic' | null>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const label = usePersonLabel(editor.selfPersonId);
  const set = (changes: Partial<MemberBudgetForm>) => setForm((f) => ({ ...f, ...changes }));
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
  const err = (field: MemberBudgetProblem) =>
    problem === field ? t(`member.error.${field}`) : null;
  const fail = (e: unknown) => setProblem(e instanceof MemberBudgetError ? e.problem : 'generic');
  const budget = editor.budget;
  const archived = budget?.archivedAt != null;
  const runArchive = () => {
    if (!budget) return;
    setBusy(true);
    setProblem(null);
    (archived
      ? unarchiveMemberBudget(deps, active, budget)
      : archiveMemberBudget(deps, active, budget)
    )
      .then(() => router.back())
      .catch(fail)
      .finally(() => setBusy(false));
  };
  return (
    <Screen
      title={budget ? t('member.title') : t('member.add')}
      testID="screen-S08-member"
      avoidKeyboard
    >
      <Text style={{ color: colors.textMuted }}>{t('member.hint')}</Text>
      {budget ? (
        <View style={styles.block}>
          <Text style={{ color: colors.textMuted }}>{t('member.person')}</Text>
          <Text style={{ color: colors.text }} testID="member-person-fixed">
            {(() => {
              const p = editor.people.find((x) => x.id === form.personId);
              return p ? label(p) : '—';
            })()}
          </Text>
          <Text style={{ color: colors.textMuted }}>{t('member.personFixed')}</Text>
        </View>
      ) : (
        <ChoiceList
          label={t('member.person')}
          choices={editor.people.map((p) => ({ value: p.id, label: label(p) }))}
          value={form.personId}
          onChange={(personId) => set({ personId })}
          testID="member-person"
        />
      )}
      {err('person') && <AlertText style={{ color: colors.expense }}>{err('person')}</AlertText>}
      <Field
        label={t('bud.name')}
        value={form.name}
        onChangeText={(name) => set({ name })}
        maxLength={80}
        error={err('name')}
        testID="member-name"
      />
      <CurrencyAmountInput
        compact
        currency={form.currency}
        label={t('bud.amount')}
        value={form.amount}
        onChange={(amount) => set({ amount })}
        keyboardType="decimal-pad"
        error={err('amount')}
        testID="member-amount"
      />
      {editor.currencies.length > 1 && (
        <ChoiceList
          label={t('bud.currency')}
          choices={editor.currencies.map((c) => ({ value: c, label: c }))}
          value={form.currency}
          onChange={(c) => set({ currency: c as CurrencyCode })}
          testID="member-currency"
        />
      )}
      <Text style={[styles.label, { color: colors.text }]}>{t('bud.categories')}</Text>
      <Text style={{ color: colors.textMuted }}>{t('member.categories.hint')}</Text>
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
      <View style={styles.actions}>
        <Button
          kind="secondary"
          size="compact"
          label={t('bud.chooseCategories')}
          onPress={() => setPicking(true)}
          testID="member-categories"
        />
      </View>
      <Sheet
        open={picking}
        title={t('bud.categories')}
        onClose={() => setPicking(false)}
        testID="member-category-sheet"
        footer={
          <Button
            label={t('bud.done')}
            onPress={() => setPicking(false)}
            testID="member-categories-done"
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
      {(problem === 'conflict' ||
        problem === 'notFound' ||
        problem === 'upgradeRequired' ||
        problem === 'generic') && (
        <AlertText style={{ color: colors.expense }}>
          {problem === 'generic' ? t('error.generic') : t(`member.error.${problem}`)}
        </AlertText>
      )}
      {budget && (
        <View style={styles.actions}>
          <Button
            kind="secondary"
            label={archived ? t('member.restore') : t('member.archive')}
            disabled={busy}
            testID="member-archive"
            onPress={() =>
              archived
                ? runArchive()
                : Alert.alert(t('member.archiveConfirm', { name: budget.name }), undefined, [
                    { text: t('common.cancel'), style: 'cancel' },
                    { text: t('member.archive'), style: 'destructive', onPress: runArchive },
                  ])
            }
          />
        </View>
      )}
      <View style={styles.actions}>
        <Button
          label={t('common.save')}
          disabled={busy || archived}
          testID="member-save"
          onPress={() => {
            setBusy(true);
            setProblem(null);
            saveMemberBudgetForm(deps, active, id, editor, form)
              .then(() => {
                toast.saved();
                router.back();
              })
              .catch(fail)
              .finally(() => setBusy(false));
          }}
        />
        <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  section: { gap: SPACE.sm, marginTop: SPACE.lg },
  sectionTitle: { fontSize: TYPE.title.size, fontWeight: '700' },
  block: { gap: 2, marginTop: SPACE.md },
  card: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.lg,
    gap: SPACE.sm,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: SPACE.md, minHeight: 48 },
  title: { fontSize: TYPE.label.size, fontWeight: '700', flexShrink: 1 },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: SPACE.xs,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.sm,
    paddingVertical: 2,
  },
  statusText: { fontSize: TYPE.caption.size, fontWeight: '600' },
  meter: { height: 8, borderRadius: RADIUS.pill, overflow: 'hidden' },
  inline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  label: { marginTop: SPACE.md, fontSize: TYPE.label.size, fontWeight: '600' },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.xs,
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.sm,
    minHeight: 40,
  },
  chipText: { fontSize: TYPE.caption.size },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
});
