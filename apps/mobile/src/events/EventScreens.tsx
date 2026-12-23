import {
  archiveEvent,
  deleteEvent,
  eventDetail,
  eventFormProblem,
  eventIssueOf,
  eventList,
  historyFilterOptions,
  openEventEditor,
  restoreEvent,
  saveEvent,
  type EventDetail,
  type EventEditor,
  type EventForm,
  type EventIssue,
  type EventRow,
  EVENT_NOTE_MAX_LENGTH,
} from '@expense-planner/application';
import type { CurrencyCode, Event, Money } from '@expense-planner/contracts';
import type { EventBudgetUse, EventCurrencyFigures } from '@expense-planner/domain';
import {
  RADIUS,
  SPACE,
  TYPE,
  formatAmount,
  formatLocalDate,
  personDisplayName,
} from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Animated, I18nManager, Pressable, StyleSheet, View } from 'react-native';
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
import { useCategoryLooks } from '../components/categoryLooks.ts';
import { useEntrance } from '../components/motion.ts';
import {
  BalanceLines,
  CategoryIcon,
  CurrencyAmountInput,
  EmptyState,
  PremiumBalanceCard,
  TransactionListItem,
} from '../components/premium.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { detailRoute } from '../transactions/parts.ts';
import {
  EVENT_FIELDS,
  eventEditRoute,
  eventHistoryRoute,
  eventPersonRoute,
  eventMessageOf,
  eventRoute,
} from './parts.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';

/** "1 Dec 2026 to 5 Dec 2026", or "From 1 Dec 2026" for an open-ended event. */
export function useEventDates() {
  const { t, language } = useLanguage();
  const dates = useDates();
  return (event: Pick<Event, 'startDate' | 'endDate'>) => {
    const from = formatLocalDate(event.startDate, language, dates);
    return event.endDate === null
      ? t('event.from', { date: from })
      : event.endDate === event.startDate
        ? from
        : t('event.dates', { from, to: formatLocalDate(event.endDate, language, dates) });
  };
}

/** Spent ÷ budget for display: stops at 0% (ADR-025), rounded down. */
const percentOf = (utilizationBp: number) => Math.max(0, Math.floor(utilizationBp / 100));

const moneyOf = (currency: CurrencyCode, amountMinor: number): Money => ({
  currency,
  amountMinor,
});

/** Budget versus actual (D6): the bar stops at 0% and 100%; the percent keeps counting. */
export function BudgetBar({
  name,
  budget,
  onHero = false,
}: {
  name: string;
  budget: EventBudgetUse | null;
  onHero?: boolean;
}) {
  const colors = useTheme();
  const { t, language } = useLanguage();
  const fill = useEntrance();
  if (!budget) return null;
  const percent = percentOf(budget.utilizationBp);
  const width = Math.min(100, percent);
  const text = (amountMinor: number) =>
    formatAmount(moneyOf(budget.currency, amountMinor), language).text;
  const over = budget.leftMinor < 0;
  const ink = onHero ? colors.onHero : colors.text;
  return (
    <View style={styles.progress}>
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={name}
        accessibilityValue={{
          min: 0,
          max: 100,
          now: width,
          text: t('event.progressLabel', { name, percent: String(percent) }),
        }}
        style={[
          styles.track,
          { backgroundColor: onHero ? 'rgba(255,255,255,0.16)' : colors.surfaceAlt },
        ]}
        testID="event-progress"
      >
        <Animated.View
          style={[
            styles.fill,
            {
              width: `${width}%`,
              backgroundColor: over ? colors.expense : colors.income,
              transformOrigin: I18nManager.isRTL ? 'right' : 'left',
              transform: [{ scaleX: fill }],
            },
          ]}
        />
      </View>
      <View style={styles.figures}>
        <Text style={[styles.caption, { color: ink }]}>
          {t('event.budgetOf', { amount: text(budget.limitMinor) })}
        </Text>
        <Text style={[styles.caption, styles.bold, { color: ink }]} testID="event-percent">
          {t('event.percent', { percent: String(percent) })}
        </Text>
      </View>
      <View style={styles.flag} testID="event-left">
        {over && <Icon name="alert" size={14} color={onHero ? colors.onHero : colors.expense} />}
        <Text
          style={[
            styles.caption,
            over && styles.bold,
            { color: over && !onHero ? colors.expense : ink },
          ]}
        >
          {over
            ? t('event.over', { amount: text(-budget.leftMinor) })
            : t('event.left', { amount: text(budget.leftMinor) })}
        </Text>
      </View>
    </View>
  );
}

function EventRowView({ row }: { row: EventRow }) {
  const { t } = useLanguage();
  const router = useRouter();
  const datesOf = useEventDates();
  const { event, summary, timing } = row;
  const first = summary.currencies[0] ?? null;
  const net = first
    ? moneyOf(first.currency, first.netMinor)
    : summary.budget
      ? moneyOf(summary.budget.currency, 0)
      : null;
  return (
    <RecordRow
      icon={<CategoryIcon icon="event" />}
      title={event.name}
      meta={[
        event.archivedAt === null && timing !== 'past'
          ? `${datesOf(event)} · ${t(`event.timing.${timing}`)}`
          : datesOf(event),
      ]}
      amount={
        net ? (
          <View testID="event-net">
            <AmountText money={net} />
          </View>
        ) : undefined
      }
      onPress={() => router.push(eventRoute(event.id))}
      testID={`event-row-${event.name}`}
    >
      <BudgetBar name={event.name} budget={summary.budget} />
    </RecordRow>
  );
}

/** S29 (EP-039) on the More stack: current and upcoming, past, then archived (closed). */
export function EventsScreen() {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [showArchived, setShowArchived] = useState(false);
  const view = useQuery({ queryKey: ['events', 'list'], queryFn: () => eventList(deps, active) });
  const data = view.data;
  const empty =
    data && data.active.length === 0 && data.past.length === 0 && data.archived.length === 0;
  const heading = (label: string) => (
    <Text accessibilityRole="header" style={[styles.section, { color: colors.text }]}>
      {label}
    </Text>
  );
  return (
    <Screen title={t('screen.S29')} testID="screen-S29">
      <Text style={{ color: colors.textMuted }}>{t('event.hint')}</Text>
      {data && !empty && (
        <View style={styles.actions}>
          <Button
            label={t('event.add')}
            onPress={() => router.push(eventEditRoute())}
            testID="event-add"
          />
        </View>
      )}
      {view.isPending ? (
        <Text style={{ color: colors.text }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : empty || !data ? (
        <View testID="events-empty">
          <EmptyState
            icon="event"
            title={t('event.empty')}
            action={
              <Button
                label={t('event.emptyAction')}
                onPress={() => router.push(eventEditRoute())}
                testID="event-add"
              />
            }
          />
        </View>
      ) : (
        <>
          {data.active.length > 0 && (
            <View testID="events-active">
              {heading(t('event.active'))}
              {data.active.map((row) => (
                <EventRowView key={row.event.id} row={row} />
              ))}
            </View>
          )}
          {data.past.length > 0 && (
            <View testID="events-past">
              {heading(t('event.past'))}
              {data.past.map((row) => (
                <EventRowView key={row.event.id} row={row} />
              ))}
            </View>
          )}
          {data.archived.length > 0 && (
            <>
              <Button
                kind="secondary"
                label={`${showArchived ? '▾' : '▸'} ${t('event.archived')} (${data.archived.length})`}
                onPress={() => setShowArchived(!showArchived)}
                testID="events-archived"
              />
              {showArchived &&
                data.archived.map((row) => <EventRowView key={row.event.id} row={row} />)}
            </>
          )}
        </>
      )}
    </Screen>
  );
}

/** S29 event, above the tabs: figures, budget, by category, participants and transactions. */
export function EventDetailScreen({ id }: { id: string }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['events', 'detail', id],
    queryFn: () => eventDetail(deps, active, id),
  });
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError || detail.data === null) {
    return (
      <Screen title={t('screen.S29')} testID="screen-S29-detail">
        <ScreenError message={t('event.error.notFound')} onRetry={() => void detail.refetch()} />
      </Screen>
    );
  }
  return <EventDetailView detail={detail.data} />;
}

const LATEST = 5;

function EventDetailView({ detail }: { detail: EventDetail }) {
  const { deps, active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const datesOf = useEventDates();
  const looks = useCategoryLooks();
  const names = useQuery({
    queryKey: ['categories', 'filter-options'],
    queryFn: () => historyFilterOptions(active),
  });
  const [problem, setProblem] = useState<EventIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { event, summary, participants, transactions } = detail;
  const archived = event.archivedAt !== null;
  const categoryName = (id: string) =>
    names.data?.categories.expense.find((c) => c.id === id)?.name ??
    names.data?.categories.income.find((c) => c.id === id)?.name ??
    t('txlist.noCategory');
  const run = (work: () => Promise<unknown>) => {
    setBusy(true);
    setProblem(null);
    work()
      .catch((error: unknown) => setProblem(eventIssueOf(error)))
      .finally(() => setBusy(false));
  };
  const first = summary.currencies[0] ?? null;
  const others = summary.currencies.slice(1);
  // Gross and Refunds show only when refunds exist (as S02, S08 and S10).
  const lines = (figures: EventCurrencyFigures) => [
    ...(figures.refundsMinor > 0
      ? [
          {
            label: t('event.gross'),
            money: moneyOf(figures.currency, figures.grossMinor),
            testID: 'event-gross',
          },
          {
            label: t('event.refunds'),
            money: moneyOf(figures.currency, figures.refundsMinor),
            testID: 'event-refunds',
          },
        ]
      : []),
    ...(figures.incomeMinor > 0
      ? [
          {
            label: t('event.income'),
            money: moneyOf(figures.currency, figures.incomeMinor),
            testID: 'event-income',
          },
        ]
      : []),
  ];
  const plainLines = (figures: EventCurrencyFigures) =>
    lines(figures).map((line) => (
      <View key={line.label} style={styles.figures} testID={line.testID}>
        <Text style={[styles.caption, { color: colors.textMuted }]}>{line.label}</Text>
        <AmountText money={line.money} size="label" />
      </View>
    ));
  return (
    <Screen title={event.name} testID="screen-S29-detail">
      <Text style={{ color: colors.textMuted }} testID="event-dates">
        {archived ? `${datesOf(event)} · ${t('ds.archived')}` : datesOf(event)}
      </Text>
      {first || summary.budget ? (
        <PremiumBalanceCard
          label={t('event.netSpent')}
          money={
            first ? moneyOf(first.currency, first.netMinor) : moneyOf(summary.budget!.currency, 0)
          }
          icon="event"
          amountTestID="event-net"
        >
          {first && lines(first).length > 0 && <BalanceLines lines={lines(first)} />}
          <BudgetBar name={event.name} budget={summary.budget} onHero />
        </PremiumBalanceCard>
      ) : (
        <Card>
          <Text style={{ color: colors.textMuted }}>{t('event.noSpending')}</Text>
        </Card>
      )}
      {others.length > 0 && (
        <View testID="event-other-currencies">
          <Card title={t('event.otherCurrencies')}>
            <Text style={[styles.caption, { color: colors.textMuted }]}>
              {t('event.notConverted')}
            </Text>
            {others.map((figures) => (
              <View key={figures.currency} style={[styles.row, { borderColor: colors.border }]}>
                <View style={styles.figures}>
                  <Text style={{ color: colors.text }}>{t('event.netSpent')}</Text>
                  <AmountText money={moneyOf(figures.currency, figures.netMinor)} />
                </View>
                {plainLines(figures)}
              </View>
            ))}
          </Card>
        </View>
      )}
      {problem !== null && (
        <AlertText style={{ color: colors.expense }}>{t(eventMessageOf(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        <Button
          kind="secondary"
          label={t('event.edit')}
          onPress={() => router.push(eventEditRoute(event.id))}
          testID="event-edit"
        />
        <Button
          kind="secondary"
          label={archived ? t('event.restore') : t('event.archive')}
          disabled={busy}
          testID={archived ? 'event-restore' : 'event-archive'}
          onPress={() =>
            run(() =>
              archived
                ? restoreEvent(deps, active, event.id, event.version)
                : archiveEvent(deps, active, event.id, event.version),
            )
          }
        />
        <Button
          kind="secondary"
          label={t('event.delete')}
          disabled={busy}
          testID="event-delete"
          onPress={() =>
            Alert.alert(t('event.deleteConfirm', { n: String(transactions.length) }), undefined, [
              { text: t('common.cancel'), style: 'cancel' },
              {
                text: t('event.delete'),
                style: 'destructive',
                onPress: () =>
                  run(async () => {
                    await deleteEvent(deps, active, event.id, event.version);
                    router.back();
                  }),
              },
            ])
          }
        />
      </View>
      {summary.currencies.some((c) => c.byCategory.length > 0) && (
        <View testID="event-categories">
          <Card title={t('event.byCategory')}>
            {summary.currencies.map((figures) =>
              figures.byCategory.map((line) => {
                const look = looks.get(line.categoryId);
                return (
                  <View
                    key={`${figures.currency}-${line.categoryId}`}
                    style={styles.categoryLine}
                    testID="event-category"
                  >
                    <CategoryIcon
                      icon={look?.icon ?? 'folder'}
                      {...(look ? { colorKey: look.key } : {})}
                      size={32}
                    />
                    <Text style={[styles.title, { color: colors.text }]}>
                      {categoryName(line.categoryId)}
                    </Text>
                    <AmountText money={moneyOf(figures.currency, line.netMinor)} />
                  </View>
                );
              }),
            )}
          </Card>
        </View>
      )}
      {/* EP-040 (D9): by person; rows add up to the event's net spending. */}
      {detail.byPerson.length > 0 && (
        <View testID="event-by-person">
          <Card title={t('event.byPerson')}>
            {detail.byPerson.map((group) => (
              <View key={group.currency}>
                {group.rows.map((row) => (
                  <Pressable
                    key={row.personId}
                    accessibilityRole="link"
                    onPress={() =>
                      router.push(eventPersonRoute(event.id, group.currency, row.personId))
                    }
                    style={styles.personRow}
                    testID={`event-person-${row.name}`}
                  >
                    <Text style={[styles.title, { color: colors.text }]}>
                      {`${personDisplayName(row.name, row.isSelf, language)}${
                        row.archived ? ` (${t('family.archived')})` : ''
                      }`}
                    </Text>
                    <AmountText money={moneyOf(group.currency, row.figures.netMinor)} />
                  </Pressable>
                ))}
                <Pressable
                  accessibilityRole="link"
                  onPress={() => router.push(eventPersonRoute(event.id, group.currency, null))}
                  style={styles.personRow}
                  testID="event-person-none"
                >
                  <Text style={[styles.title, { color: colors.text }]}>
                    {t('family.notAttributed')}
                  </Text>
                  <AmountText money={moneyOf(group.currency, group.notAttributed.netMinor)} />
                </Pressable>
                {group.unallocated.netMinor !== 0 && (
                  <View style={styles.personRow} testID="event-person-unallocated">
                    <Text style={[styles.title, { color: colors.text }]}>
                      {t('family.unallocated')}
                    </Text>
                    <AmountText money={moneyOf(group.currency, group.unallocated.netMinor)} />
                  </View>
                )}
              </View>
            ))}
            <Text style={{ color: colors.textMuted }}>{t('family.reconcile')}</Text>
          </Card>
        </View>
      )}
      {participants.length > 0 && (
        <View testID="event-participants">
          <Card title={t('event.participantsTitle')}>
            <Text style={{ color: colors.text }}>
              {participants.map((p) => p.name).join(' · ')}
            </Text>
          </Card>
        </View>
      )}
      <View testID="event-transactions">
        <Card title={t('event.transactions')}>
          {transactions.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>{t('event.noTransactions')}</Text>
          ) : (
            <>
              {transactions.slice(0, LATEST).map((tx) => {
                const categoryId = tx.allocations?.[0]?.categoryId ?? tx.categoryId;
                const look = categoryId ? looks.get(categoryId) : undefined;
                return (
                  <TransactionListItem
                    key={tx.id}
                    icon={look?.icon ?? 'folder'}
                    colorKey={look?.key}
                    title={
                      tx.allocations
                        ? t('txlist.split')
                        : categoryId
                          ? categoryName(categoryId)
                          : t('txlist.noCategory')
                    }
                    note={tx.note}
                    money={moneyOf(tx.currency, tx.amountMinor)}
                    kind={tx.kind}
                    onPress={() => router.push(detailRoute({ type: 'transaction', id: tx.id }))}
                    voided={tx.status === 'void'}
                    {...(tx.status === 'void' ? { status: t('tx.voided') } : {})}
                    testID="event-transaction"
                  />
                );
              })}
              <Button
                kind="secondary"
                size="compact"
                label={t('event.seeAll', { n: String(transactions.length) })}
                onPress={() => router.push(eventHistoryRoute(event.id))}
                testID="event-see-all"
              />
            </>
          )}
        </Card>
      </View>
    </Screen>
  );
}

/** S29 event form, above the tabs: no id adds, an id edits. */
export function EventEditorScreen({ id }: { id: string | null }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const loaded = useQuery({
    queryKey: ['events', 'editor', id ?? 'new', instance],
    queryFn: async () => ({
      id: id ?? deps.ids.newId(),
      editor: await openEventEditor(deps, active, id),
    }),
    staleTime: Infinity,
    gcTime: 0,
  });
  if (loaded.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (loaded.isError) {
    return (
      <Screen title={t('event.edit')} testID="screen-S29-edit">
        <ScreenError message={t('event.error.notFound')} onRetry={() => void loaded.refetch()} />
      </Screen>
    );
  }
  return <EventEditorForm {...loaded.data} />;
}

function EventEditorForm({ id: loadedId, editor }: { id: string; editor: EventEditor }) {
  // EP-109: a new event keeps the id the form opened with.
  const [id] = useState(loadedId);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<EventForm>(editor.form);
  const [problem, setProblem] = useState<EventIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const editing = editor.event !== null;
  const set = (changes: Partial<EventForm>) => setForm((f) => ({ ...f, ...changes }));
  const err = (issue: EventIssue) => (problem === issue ? t(eventMessageOf(issue)) : null);
  return (
    <Screen
      title={editing ? t('event.edit') : t('event.add')}
      testID="screen-S29-edit"
      avoidKeyboard
      footerNote={
        problem !== null && !EVENT_FIELDS.includes(problem) ? (
          <AlertText style={{ color: colors.expense }}>{t(eventMessageOf(problem))}</AlertText>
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
              testID="event-save"
              onPress={() => {
                const first = eventFormProblem(form);
                if (first) {
                  setProblem(first);
                  return;
                }
                setBusy(true);
                setProblem(null);
                saveEvent(deps, active, { id, version: editor.event?.version ?? null }, form)
                  .then((saved) => {
                    toast.saved();
                    router.replace(eventRoute(saved.id));
                  })
                  .catch((e: unknown) => setProblem(eventIssueOf(e)))
                  .finally(() => setBusy(false));
              }}
            />
          </View>
        </>
      }
    >
      <Field
        label={t('event.name')}
        value={form.name}
        onChangeText={(name) => set({ name })}
        maxLength={80}
        error={err('name')}
        testID="event-name"
      />
      <DateField
        hijri
        label={t('event.startDate')}
        value={form.startDate}
        onChange={(startDate) => set({ startDate })}
        testID="event-start"
      />
      {err('startDate') && (
        <AlertText style={{ color: colors.expense }}>{err('startDate')}</AlertText>
      )}
      {form.endDate === '' ? (
        <Button
          kind="secondary"
          label={t('event.endDate')}
          onPress={() => set({ endDate: form.startDate })}
          testID="event-end-add"
        />
      ) : (
        <>
          <DateField
            hijri
            label={t('event.endDate.label')}
            value={form.endDate}
            onChange={(endDate) => set({ endDate })}
            testID="event-end"
          />
          <Button
            kind="secondary"
            label={t('event.endDate.clear')}
            onPress={() => set({ endDate: '' })}
            testID="event-end-clear"
          />
        </>
      )}
      {err('endDate') && <AlertText style={{ color: colors.expense }}>{err('endDate')}</AlertText>}
      <CurrencyAmountInput
        label={t('event.budget')}
        value={form.budget}
        currency={form.budgetCurrency || editor.currencies[0] || ''}
        onChange={(budget) => set({ budget })}
        {...(problem === 'budget' ? { error: t('event.error.budget') } : {})}
        testID="event-budget"
      />
      {editor.currencies.length > 1 && (
        <ChoiceList
          label={t('event.budgetCurrency')}
          choices={editor.currencies.map((c) => ({ value: c, label: c }))}
          value={form.budgetCurrency}
          onChange={(c) => set({ budgetCurrency: c as CurrencyCode })}
          error={err('budgetCurrency')}
          testID="event-currency"
        />
      )}
      <Text style={[styles.caption, { color: colors.textMuted }]}>{t('event.budget.hint')}</Text>
      <Field
        label={t('event.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        multiline
        maxLength={EVENT_NOTE_MAX_LENGTH}
        error={err('note')}
        testID="event-note"
      />
      {editor.people.length === 0 ? (
        <Text style={[styles.caption, { color: colors.textMuted }]}>
          {t('event.participants.none')}
        </Text>
      ) : (
        <CheckList
          label={t('event.participants')}
          items={editor.people.map((p) => ({ value: p.id, label: p.name }))}
          selected={form.participantIds}
          onToggle={(personId) =>
            set({
              participantIds: form.participantIds.includes(personId)
                ? form.participantIds.filter((p) => p !== personId)
                : [...form.participantIds, personId],
            })
          }
          testID="event-people"
        />
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  personRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
    minHeight: 48,
  },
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
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  bold: { fontWeight: '700' },
  title: { flex: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  section: { fontSize: TYPE.label.size, fontWeight: '700', marginTop: SPACE.md },
  row: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: SPACE.xs,
  },
  categoryLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: SPACE.sm,
    paddingVertical: SPACE.xs,
  },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
  grow: { flex: 1 },
});
