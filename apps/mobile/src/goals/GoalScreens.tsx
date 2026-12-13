import {
  addGoalEntry,
  completeGoal,
  deleteGoal,
  deleteGoalEntry,
  goalDetail,
  goalFormProblem,
  goalIssueOf,
  goalWalletOptions,
  goalsView,
  openGoalEditor,
  reopenGoal,
  saveGoal,
  type GoalDetail,
  type GoalEditor,
  type GoalEntryForm,
  type GoalForm,
  type GoalIssue,
  type GoalSummary,
} from '@expense-planner/application';
import type { GoalEntry } from '@expense-planner/contracts';
import { RADIUS, SPACE, TYPE, formatAmount, formatLocalDate } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Animated, I18nManager, StyleSheet, View } from 'react-native';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { Card } from '../components/Card.tsx';
import { CheckList } from '../components/CheckList.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { DateField } from '../components/DateField.tsx';
import { Field } from '../components/Field.tsx';
import { Icon } from '../components/Icon.tsx';
import { RecordRow } from '../components/ListRows.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { Text } from '../components/Text.tsx';
import { useToast } from '../components/Toast.tsx';
import { useEntrance } from '../components/motion.ts';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import {
  GOAL_FIELDS,
  goalEditRoute,
  goalMessageOf,
  goalRoute,
  goalsRoute,
  todayOf,
} from './parts.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';

/**
 * A goal's progress (ADR-041): the bar, what is reached of the target, and what is left or
 * "Reached". The bar stops at 100%; the percent keeps counting.
 */
export function GoalProgress({
  summary,
  compact = false,
}: {
  summary: GoalSummary;
  compact?: boolean;
}) {
  const colors = useTheme();
  const { t, language } = useLanguage();
  const dates = useDates();
  const fill = useEntrance();
  const { goal, progress, need } = summary;
  const text = (amountMinor: number) =>
    formatAmount({ currency: goal.currency, amountMinor }, language).text;
  const width = Math.max(0, Math.min(100, progress.percent));
  const percent = t('goal.percent', { percent: String(progress.percent) });
  return (
    <View style={styles.progress}>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={goal.name}
        accessibilityValue={{
          min: 0,
          max: 100,
          now: width,
          text: t('goal.progressLabel', { name: goal.name, percent: String(progress.percent) }),
        }}
        style={[styles.track, { backgroundColor: colors.surfaceAlt }]}
      >
        {/* EP-099: the bar fills from the start of the line, off under reduced motion. */}
        <Animated.View
          style={[
            styles.fill,
            {
              width: `${width}%`,
              backgroundColor: colors.income,
              transformOrigin: I18nManager.isRTL ? 'right' : 'left',
              transform: [{ scaleX: fill }],
            },
          ]}
        />
      </View>
      <View style={styles.figures}>
        <Text style={[styles.body, { color: colors.text }]} testID="goal-saved">
          {t('goal.saved', { amount: text(progress.savedMinor), target: text(goal.targetMinor) })}
        </Text>
        <Text style={[styles.body, styles.bold, { color: colors.text }]} testID="goal-percent">
          {percent}
        </Text>
      </View>
      {progress.reached ? (
        <View style={styles.flag} testID="goal-status">
          <Icon name="check" size={14} color={colors.income} />
          <Text style={[styles.caption, styles.bold, { color: colors.income }]}>
            {t('goal.reached')}
          </Text>
        </View>
      ) : (
        <Text style={[styles.caption, { color: colors.textMuted }]} testID="goal-status">
          {t('goal.left', { amount: text(progress.leftMinor) })}
        </Text>
      )}
      {!compact && need.kind === 'perMonth' && goal.targetDate && (
        <Text style={[styles.caption, { color: colors.text }]} testID="goal-need">
          {t('goal.perMonth', {
            amount: text(need.amountMinor),
            date: formatLocalDate(goal.targetDate, language, dates),
          })}
        </Text>
      )}
      {!compact && need.kind === 'passed' && goal.targetDate && (
        <Text style={[styles.caption, { color: colors.warning }]} testID="goal-need">
          {t('goal.passed', { date: formatLocalDate(goal.targetDate, language, dates) })}
        </Text>
      )}
      {!compact && progress.savedMinor < 0 && (
        <Text style={[styles.caption, { color: colors.textMuted }]} testID="goal-below-zero">
          {`${t('goal.belowZero')} ${text(progress.savedMinor)}`}
        </Text>
      )}
    </View>
  );
}

function GoalRow({ summary }: { summary: GoalSummary }) {
  const { t, language } = useLanguage();
  const dates = useDates();
  const router = useRouter();
  const { goal } = summary;
  const when =
    goal.completedAt !== null
      ? t('goal.completedOn', {
          date: formatLocalDate(goal.completedAt.slice(0, 10), language, dates),
        })
      : goal.targetDate
        ? t('goal.by', { date: formatLocalDate(goal.targetDate, language, dates) })
        : null;
  return (
    <RecordRow
      icon={<CategoryIcon icon="target" />}
      title={goal.name}
      meta={when ? [when] : []}
      onPress={() => router.push(goalRoute(goal.id))}
      testID={`goal-row-${goal.name}`}
    >
      <GoalProgress summary={summary} compact />
    </RecordRow>
  );
}

/** S28 (EP-095) on the More stack: active goals, then the completed ones. */
export function GoalsScreen() {
  const { active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [showCompleted, setShowCompleted] = useState(false);
  const view = useQuery({
    queryKey: ['goals', 'list'],
    queryFn: () => goalsView(active, todayOf(active.profile.timeZone)),
  });
  const empty = view.data && view.data.active.length === 0 && view.data.completed.length === 0;
  return (
    <Screen title={t('screen.S28')} testID="screen-S28">
      <Text style={{ color: colors.textMuted }}>{t('goal.hint')}</Text>
      {/* An empty list offers its one action in the empty state (EP-093), not twice. */}
      {view.data && !empty && (
        <View style={styles.actions}>
          <Button
            label={t('goal.add')}
            onPress={() => router.push(goalEditRoute())}
            testID="goal-add"
          />
        </View>
      )}
      {view.isPending ? (
        <Text style={{ color: colors.text }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : empty ? (
        <View testID="goals-empty">
          <EmptyState
            icon="target"
            title={t('goal.empty')}
            action={
              <Button
                label={t('goal.emptyAction')}
                onPress={() => router.push(goalEditRoute())}
                testID="goal-add"
              />
            }
          />
        </View>
      ) : (
        <>
          {view.data.active.map((summary) => (
            <GoalRow key={summary.goal.id} summary={summary} />
          ))}
          {view.data.completed.length > 0 && (
            <>
              <Button
                kind="secondary"
                label={`${showCompleted ? '▾' : '▸'} ${t('goal.completed')} (${view.data.completed.length})`}
                onPress={() => setShowCompleted(!showCompleted)}
                testID="goals-completed"
              />
              {showCompleted &&
                view.data.completed.map((summary) => (
                  <GoalRow key={summary.goal.id} summary={summary} />
                ))}
            </>
          )}
        </>
      )}
    </Screen>
  );
}

/** S28 goal, above the tabs: progress, linked wallets or set-aside entries, and actions. */
export function GoalDetailScreen({ id }: { id: string }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['goals', 'detail', id],
    queryFn: () => goalDetail(active, id, todayOf(active.profile.timeZone)),
  });
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError) {
    return (
      <Screen title={t('screen.S28')} testID="screen-S28-detail">
        <ScreenError message={t('goal.error.notFound')} onRetry={() => void detail.refetch()} />
      </Screen>
    );
  }
  return <GoalDetailView detail={detail.data} />;
}

function GoalDetailView({ detail }: { detail: GoalDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const [problem, setProblem] = useState<GoalIssue | null>(null);
  const { goal } = detail;
  const completed = goal.completedAt !== null;
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    work().catch((error: unknown) => setProblem(goalIssueOf(error)));
  };
  const confirm = (message: string, label: string, work: () => Promise<unknown>) =>
    Alert.alert(message, undefined, [
      { text: t('common.cancel'), style: 'cancel' },
      { text: label, style: 'destructive', onPress: () => run(work) },
    ]);
  const fact = (label: string, value: string) => (
    <Text style={{ color: colors.text }}>{`${label}: ${value}`}</Text>
  );
  return (
    <Screen title={goal.name} testID="screen-S28-detail">
      <Card>
        {fact(
          t('goal.target'),
          formatAmount({ currency: goal.currency, amountMinor: goal.targetMinor }, language).text,
        )}
        {fact(
          t('goal.targetDate.label'),
          goal.targetDate
            ? formatLocalDate(goal.targetDate, language, dates)
            : t('goal.targetDate.clear'),
        )}
        {fact(t('goal.source'), t(`goal.source.${goal.source}`))}
        {completed &&
          fact(
            t('goal.completed'),
            formatLocalDate(goal.completedAt!.slice(0, 10), language, dates),
          )}
        <GoalProgress summary={detail} />
      </Card>
      {problem !== null && (
        <AlertText style={{ color: colors.expense }}>{t(goalMessageOf(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        {!completed && (
          <Button
            kind="secondary"
            label={t('goal.editAction')}
            onPress={() => router.push(goalEditRoute(goal.id))}
            testID="goal-edit"
          />
        )}
        <Button
          kind="secondary"
          label={completed ? t('goal.reopen') : t('goal.complete')}
          testID={completed ? 'goal-reopen' : 'goal-complete'}
          onPress={() =>
            run(() =>
              completed ? reopenGoal(deps, active, goal) : completeGoal(deps, active, goal),
            )
          }
        />
        <Button
          kind="secondary"
          label={t('goal.delete')}
          testID="goal-delete"
          onPress={() =>
            confirm(t('goal.deleteConfirm'), t('goal.delete'), async () => {
              await deleteGoal(deps, active, goal);
              router.back();
            })
          }
        />
      </View>
      {goal.source === 'wallets' ? (
        <Card title={t('goal.wallets')}>
          {detail.wallets.map((line) => (
            <View
              key={line.walletId}
              style={[styles.row, { borderColor: colors.border }]}
              testID="goal-wallet"
            >
              <Text
                style={[styles.title, { color: line.deleted ? colors.textMuted : colors.text }]}
              >
                {line.deleted || !line.wallet
                  ? t('goal.wallet.deleted')
                  : `${line.wallet.name}${line.wallet.archivedAt !== null ? ` · ${t('goal.wallet.archived')}` : ''}`}
              </Text>
              <AmountText money={{ currency: goal.currency, amountMinor: line.balanceMinor }} />
            </View>
          ))}
        </Card>
      ) : (
        <Card title={t('goal.entries')}>
          {!completed && <GoalEntryFormView detail={detail} />}
          {detail.entries.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>{t('goal.entry.none')}</Text>
          ) : (
            detail.entries.map((entry: GoalEntry) => (
              <View
                key={entry.id}
                style={[styles.row, { borderColor: colors.border }]}
                testID="goal-entry"
              >
                <View style={styles.inline}>
                  <Text style={[styles.title, { color: colors.text }]}>
                    {`${entry.amountMinor > 0 ? t('goal.entry.added') : t('goal.entry.takenBack')}${entry.note ? ` · ${entry.note}` : ''}`}
                  </Text>
                  {/* A set-aside amount is never income or expense (ADR-041): no kind. */}
                  <AmountText
                    money={{ currency: goal.currency, amountMinor: Math.abs(entry.amountMinor) }}
                  />
                </View>
                <Text style={[styles.caption, { color: colors.textMuted }]}>
                  {formatLocalDate(entry.date, language, dates)}
                </Text>
                {!completed && (
                  <Button
                    kind="secondary"
                    size="compact"
                    label={t('goal.entry.delete')}
                    onPress={() =>
                      confirm(t('goal.entry.deleteConfirm'), t('goal.entry.delete'), () =>
                        deleteGoalEntry(deps, active, entry),
                      )
                    }
                  />
                )}
              </View>
            ))
          )}
        </Card>
      )}
    </Screen>
  );
}

function GoalEntryFormView({ detail }: { detail: GoalDetail }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const toast = useToast();
  const today = todayOf(active.profile.timeZone);
  const empty: GoalEntryForm = { direction: 'add', amount: '', date: today, note: '' };
  const [form, setForm] = useState<GoalEntryForm>(empty);
  const [key, setKey] = useState(() => deps.ids.newId());
  const [problem, setProblem] = useState<GoalIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (changes: Partial<GoalEntryForm>) => setForm((f) => ({ ...f, ...changes }));
  return (
    <View style={styles.entryForm} testID="goal-entry-form">
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('goal.entry.hint')}</Text>
      <ChoiceList
        label={t('goal.entry.direction')}
        choices={[
          { value: 'add', label: t('goal.entry.add') },
          { value: 'takeBack', label: t('goal.entry.takeBack') },
        ]}
        value={form.direction}
        onChange={(v) => set({ direction: v as GoalEntryForm['direction'] })}
        testID="goal-entry-direction"
      />
      <Field
        label={t('goal.entry.amount')}
        value={form.amount}
        onChangeText={(amount) => set({ amount })}
        keyboardType="decimal-pad"
        ltr
        error={problem === 'amount' ? t('goal.error.amount') : null}
        testID="goal-entry-amount"
      />
      <DateField
        hijri
        label={t('goal.entry.date')}
        value={form.date}
        onChange={(date) => set({ date })}
        testID="goal-entry-date"
      />
      <Field
        label={t('goal.entry.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        maxLength={200}
        testID="goal-entry-note"
      />
      {problem !== null && problem !== 'amount' && (
        <AlertText style={{ color: colors.expense }}>
          {t(problem === 'targetDate' ? 'goal.error.targetDate' : goalMessageOf(problem))}
        </AlertText>
      )}
      <Button
        label={t('goal.entry.save')}
        disabled={busy}
        testID="goal-entry-save"
        onPress={() => {
          setBusy(true);
          setProblem(null);
          addGoalEntry(deps, active, detail.goal, key, form)
            .then(() => {
              toast.saved();
              setForm(empty);
              setKey(deps.ids.newId());
            })
            .catch((e: unknown) => setProblem(goalIssueOf(e)))
            .finally(() => setBusy(false));
        }}
      />
    </View>
  );
}

/** S28 goal form, above the tabs: no id adds, an id edits. */
export function GoalEditorScreen({ id }: { id: string | null }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const loaded = useQuery({
    queryKey: ['goals', 'editor', id ?? 'new', instance],
    queryFn: async () => ({ id: id ?? deps.ids.newId(), editor: await openGoalEditor(active, id) }),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (loaded.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (loaded.isError) {
    return (
      <Screen title={t('goal.edit')} testID="screen-S28-edit">
        <ScreenError message={t('goal.error.notFound')} onRetry={() => void loaded.refetch()} />
      </Screen>
    );
  }
  return <GoalEditorForm {...loaded.data} />;
}

function GoalEditorForm({ id: loadedId, editor }: { id: string; editor: GoalEditor }) {
  // EP-109: a new goal keeps the id the form opened with.
  const [id] = useState(loadedId);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<GoalForm>(editor.form);
  const [problem, setProblem] = useState<GoalIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const editing = editor.goal !== null;
  const set = (changes: Partial<GoalForm>) => setForm((f) => ({ ...f, ...changes }));
  const err = (issue: GoalIssue) => (problem === issue ? t(goalMessageOf(issue)) : null);
  const options = goalWalletOptions(editor, form.currency);
  // D4: a wallet another active goal uses is not offered; the form says which goal has it.
  const free = options.filter((o) => o.usedBy === null || form.walletIds.includes(o.wallet.id));
  const taken = options.filter((o) => o.usedBy !== null && !form.walletIds.includes(o.wallet.id));
  const missing = form.walletIds.filter((w) => !options.some((o) => o.wallet.id === w));
  const toggle = (walletId: string) =>
    set({
      walletIds: form.walletIds.includes(walletId)
        ? form.walletIds.filter((w) => w !== walletId)
        : [...form.walletIds, walletId],
    });
  return (
    <Screen
      title={editing ? t('goal.edit') : t('goal.add')}
      testID="screen-S28-edit"
      avoidKeyboard
      footerNote={
        problem !== null && !GOAL_FIELDS.includes(problem) ? (
          <AlertText style={{ color: colors.expense }}>{t(goalMessageOf(problem))}</AlertText>
        ) : null
      }
      footer={
        <>
          <View style={styles.grow}>
            <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
          </View>
          <View style={styles.grow}>
            <Button
              label={t('common.save')}
              disabled={busy}
              testID="goal-save"
              onPress={() => {
                const first = goalFormProblem(form);
                if (first) {
                  setProblem(first);
                  return;
                }
                setBusy(true);
                setProblem(null);
                saveGoal(deps, active, { id, version: editor.goal?.version ?? null }, form)
                  .then((saved) => {
                    toast.saved();
                    router.replace(goalRoute(saved.id));
                  })
                  .catch((e: unknown) => setProblem(goalIssueOf(e)))
                  .finally(() => setBusy(false));
              }}
            />
          </View>
        </>
      }
    >
      <Field
        label={t('goal.name')}
        value={form.name}
        onChangeText={(name) => set({ name })}
        maxLength={80}
        error={err('name')}
        testID="goal-name"
      />
      {editing ? (
        <Text style={{ color: colors.text }}>{`${t('goal.currency')}: ${form.currency}`}</Text>
      ) : (
        <ChoiceList
          label={t('goal.currency')}
          choices={editor.currencies.map((c) => ({ value: c, label: c }))}
          value={form.currency}
          onChange={(c) => set({ currency: c as GoalForm['currency'], walletIds: [] })}
          error={err('currency')}
          testID="goal-currency"
        />
      )}
      <Field
        label={t('goal.target')}
        value={form.amount}
        onChangeText={(amount) => set({ amount })}
        keyboardType="decimal-pad"
        ltr
        error={err('amount')}
        testID="goal-amount"
      />
      {form.targetDate === '' ? (
        <Button
          kind="secondary"
          label={t('goal.targetDate')}
          onPress={() => set({ targetDate: todayOf(active.profile.timeZone) })}
          testID="goal-date-add"
        />
      ) : (
        <>
          <DateField
            hijri
            label={t('goal.targetDate')}
            value={form.targetDate}
            onChange={(targetDate) => set({ targetDate })}
            testID="goal-date"
          />
          <Button
            kind="secondary"
            label={t('goal.targetDate.clear')}
            onPress={() => set({ targetDate: '' })}
            testID="goal-date-clear"
          />
        </>
      )}
      {editing ? (
        <>
          <Text style={{ color: colors.text }}>
            {`${t('goal.source')}: ${t(`goal.source.${form.source}`)}`}
          </Text>
          <Text style={[styles.caption, { color: colors.textMuted }]}>{t('goal.fixedHint')}</Text>
        </>
      ) : (
        <>
          <ChoiceList
            label={t('goal.source')}
            choices={[
              { value: 'wallets', label: t('goal.source.wallets') },
              { value: 'manual', label: t('goal.source.manual') },
            ]}
            value={form.source}
            onChange={(v) => set({ source: v as GoalForm['source'], walletIds: [] })}
            testID="goal-source"
          />
          <Text style={[styles.caption, { color: colors.textMuted }]}>
            {form.source === 'wallets' ? t('goal.source.walletsHint') : t('goal.source.manualHint')}
          </Text>
        </>
      )}
      {form.source === 'wallets' && (
        <>
          {options.length === 0 && missing.length === 0 ? (
            <Text style={{ color: colors.textMuted }} testID="goal-wallets-none">
              {t('goal.wallet.none', { currency: form.currency })}
            </Text>
          ) : free.length === 0 && missing.length === 0 ? null : (
            <CheckList
              label={t('goal.wallets')}
              items={[
                ...free.map(({ wallet, balanceMinor }) => ({
                  value: wallet.id,
                  label: `${wallet.name} · ${formatAmount({ currency: wallet.currency, amountMinor: balanceMinor }, language).text}`,
                })),
                // A linked wallet deleted since stays listed until unlinked (D8).
                ...missing.map((w) => ({ value: w, label: t('goal.wallet.deleted') })),
              ]}
              selected={form.walletIds}
              onToggle={toggle}
              testID="goal-wallets"
            />
          )}
          {taken.map(({ wallet, usedBy }) => (
            <Text
              key={wallet.id}
              style={[styles.caption, { color: colors.textMuted }]}
              testID="goal-wallet-taken"
            >
              {`${wallet.name}: ${t('goal.wallet.usedBy', { name: usedBy ?? '' })}`}
            </Text>
          ))}
          {problem === 'wallets' && (
            <AlertText style={{ color: colors.expense }}>{t('goal.error.wallets')}</AlertText>
          )}
        </>
      )}
      {err('targetDate') && (
        <AlertText style={{ color: colors.expense }}>{err('targetDate')}</AlertText>
      )}
    </Screen>
  );
}

/** The Home Goals card (D9): up to three active goals in the Home currency. */
export function GoalsCard({
  summaries,
  count,
}: {
  summaries: readonly GoalSummary[];
  count: number;
}) {
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  return (
    <View testID="widget-goals">
      <Card title={t('goal.home')}>
        {summaries.map((summary) => (
          <View
            key={summary.goal.id}
            style={styles.homeGoal}
            testID={`home-goal-${summary.goal.name}`}
          >
            <Text style={[styles.title, { color: colors.text }]}>{summary.goal.name}</Text>
            <GoalProgress summary={summary} compact />
          </View>
        ))}
        <Button
          kind="secondary"
          size="compact"
          label={t('goal.home.all', { n: String(count) })}
          onPress={() => router.push(goalsRoute)}
          testID="home-goals-all"
        />
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  progress: { gap: SPACE.xs, marginTop: SPACE.sm },
  track: { height: 8, borderRadius: RADIUS.pill, overflow: 'hidden' },
  fill: { height: 8, borderRadius: RADIUS.pill },
  figures: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    gap: SPACE.sm,
  },
  flag: { flexDirection: 'row', alignItems: 'center', gap: SPACE.xs },
  body: { fontSize: TYPE.body.size, lineHeight: TYPE.body.lineHeight },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  bold: { fontWeight: '700' },
  title: { flexShrink: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  row: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: SPACE.xs,
  },
  inline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
  entryForm: { gap: SPACE.sm, marginBottom: SPACE.md },
  homeGoal: { gap: SPACE.xs, marginBottom: SPACE.md },
  grow: { flex: 1 },
});
