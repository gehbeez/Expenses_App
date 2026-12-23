import {
  EMPTY_PERSON_FORM,
  PersonError,
  archivePerson,
  drillDownFilter,
  historyFilterToParams,
  markSelf,
  personMonthSpending,
  filterPeople,
  peopleView,
  personDetail,
  personFormOf,
  personIssueOf,
  restorePerson,
  savePerson,
  type PersonDetail,
  type PersonForm,
  type PersonGroupChoice,
  type PersonIssue,
} from '@expense-planner/application';
import type { Person } from '@expense-planner/contracts';
import { RADIUS, SPACE, TYPE, formatLocalDate, personDisplayName } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Pressable, StyleSheet, Switch, View } from 'react-native';
import { Text } from '../components/Text.tsx';
import { useServices } from '../app-state/AppProvider.tsx';
import { AlertText } from '../components/AlertText.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { Button } from '../components/Button.tsx';
import { RecordRow } from '../components/ListRows.tsx';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { Card } from '../components/Card.tsx';
import { ChoiceList } from '../components/ChoiceList.tsx';
import { Field } from '../components/Field.tsx';
import { Screen } from '../components/Screen.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { DebtList } from '../debts/DebtScreens.tsx';
import { MemberBudgetItem, memberBudgetEditRoute } from '../budgets/MemberBudgets.tsx';
import { debtEditRoute, personEditRoute, personMessageOf, personRoute } from '../debts/parts.ts';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { useTheme } from '../theme/useTheme.ts';
import { detailRoute } from '../transactions/parts.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';

const BUILT_IN_GROUPS = ['family', 'relatives', 'friends'] as const;

const todayOf = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

function groupLabel(person: Person, t: ReturnType<typeof useLanguage>['t']): string | null {
  if (person.groupKey !== null) return t(`people.group.${person.groupKey}`);
  return person.customGroup;
}

/** EP-087: starts an import; the contacts permission is asked on the next screen, not here. */
function ImportButton() {
  const { t } = useLanguage();
  const router = useRouter();
  return (
    <Button
      kind="secondary"
      label={t('contacts.import')}
      onPress={() => router.push({ pathname: '/people-import', params: {} })}
      testID="people-import"
    />
  );
}

/** S14 people (EP-016, ADR-028) on the More stack. */
export function PeopleScreen() {
  const { active } = useServices();
  const { language, t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [text, setText] = useState('');
  const [group, setGroup] = useState('');
  const [archived, setArchived] = useState(false);
  const view = useQuery({
    queryKey: ['people', 'list'],
    queryFn: () => peopleView(active, todayOf(active.profile.timeZone)),
  });
  const rows = view.data
    ? filterPeople(view.data.rows, { text, group: group === '' ? null : group, archived })
    : [];
  return (
    <Screen title={t('screen.S14')} testID="screen-S14">
      <Text style={{ color: colors.textMuted }}>{t('people.hint')}</Text>
      {/* An empty list offers its one action in the empty state (EP-093), not twice. */}
      {view.data?.rows.length !== 0 && (
        <View style={styles.actions}>
          <Button
            label={t('people.add')}
            onPress={() => router.push(personEditRoute())}
            testID="person-add"
          />
          <ImportButton />
        </View>
      )}
      {view.isPending ? (
        <Text style={{ color: colors.text }}>{t('common.loading')}</Text>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : view.data.rows.length === 0 ? (
        <View testID="people-empty">
          <EmptyState
            icon="people"
            title={t('people.empty')}
            action={
              <View style={styles.actions}>
                <Button
                  label={t('people.add')}
                  onPress={() => router.push(personEditRoute())}
                  testID="person-add"
                />
                <ImportButton />
              </View>
            }
          />
        </View>
      ) : (
        <>
          <Field
            label={t('people.search')}
            value={text}
            onChangeText={setText}
            testID="people-search"
          />
          <ChoiceList
            label={t('people.group')}
            choices={[
              { value: '', label: t('people.group.all') },
              ...BUILT_IN_GROUPS.map((g) => ({ value: g, label: t(`people.group.${g}`) })),
              ...view.data.customGroups.map((name) => ({ value: `custom:${name}`, label: name })),
            ]}
            value={group}
            onChange={setGroup}
            testID="people-group"
          />
          <View style={styles.switchRow}>
            <Text style={{ color: colors.text, flex: 1 }}>{t('people.showArchived')}</Text>
            <Switch
              accessibilityLabel={t('people.showArchived')}
              value={archived}
              onValueChange={setArchived}
            />
          </View>
          {/* EP-040 (section 2.1): family members are the people in the Family group. */}
          <View style={styles.actions}>
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ selected: group === 'family' }}
              onPress={() => setGroup(group === 'family' ? '' : 'family')}
              testID="family-chip"
              style={[
                styles.chip,
                group === 'family'
                  ? { borderColor: colors.accent, backgroundColor: colors.accentSoft }
                  : { borderColor: colors.border },
              ]}
            >
              <Text style={{ color: colors.text }}>{t('people.familyChip')}</Text>
            </Pressable>
          </View>
          {rows.length === 0 ? (
            <Text style={[styles.empty, { color: colors.text }]}>{t('people.noResults')}</Text>
          ) : (
            rows.map(({ person, openDebts }) => {
              const details = [
                groupLabel(person, t),
                openDebts > 0 ? t('people.openDebts', { count: String(openDebts) }) : null,
              ].filter(Boolean);
              return (
                <RecordRow
                  key={person.id}
                  icon={<CategoryIcon icon="people" />}
                  title={personDisplayName(
                    person.name,
                    person.id === view.data.selfPersonId,
                    language,
                  )}
                  meta={details.length > 0 ? [details.join(' · ')] : []}
                  onPress={() => router.push(personRoute(person.id))}
                  testID={`person-row-${person.name}`}
                />
              );
            })
          )}
        </>
      )}
    </Screen>
  );
}

/** S14 person, above the tabs. */
export function PersonDetailScreen({ id }: { id: string }) {
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['people', 'detail', id],
    queryFn: async () => {
      const found = await personDetail(active, id, todayOf(active.profile.timeZone));
      if (!found) throw new PersonError('notFound', `person ${id} not found`);
      return found;
    },
  });
  if (detail.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (detail.isError) {
    return (
      <Screen title={t('screen.S14')} testID="screen-S14-detail">
        <ScreenError message={t('people.error.notFound')} onRetry={() => void detail.refetch()} />
      </Screen>
    );
  }
  return <PersonDetailView detail={detail.data} />;
}

function PersonDetailView({ detail }: { detail: PersonDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const colors = useTheme();
  const router = useRouter();
  const [problem, setProblem] = useState<PersonIssue | null>(null);
  const { person } = detail;
  const archived = person.archivedAt !== null;
  const run = (work: () => Promise<unknown>) => {
    setProblem(null);
    work().catch((error: unknown) => setProblem(personIssueOf(error)));
  };
  const group = groupLabel(person, t);
  const thisMonth = todayOf(active.profile.timeZone).slice(0, 7);
  const month = useQuery({
    queryKey: ['family', 'person', person.id, thisMonth],
    queryFn: () => personMonthSpending(active, person.id, thisMonth),
  });
  return (
    <Screen
      title={personDisplayName(person.name, month.data?.isSelf ?? false, language)}
      testID="screen-S14-detail"
    >
      <Card>
        {group && <Text style={{ color: colors.text }}>{`${t('people.group')}: ${group}`}</Text>}
        {person.phone && (
          <Text style={{ color: colors.text }}>
            {`${t('people.phone')}: `}
            <Text style={{ writingDirection: 'ltr' }}>{person.phone}</Text>
          </Text>
        )}
        {person.note && <Text style={{ color: colors.text }}>{person.note}</Text>}
        {archived && <Text style={{ color: colors.textMuted }}>{t('people.archived')}</Text>}
      </Card>
      {problem !== null && (
        <AlertText style={{ color: colors.expense }}>{t(personMessageOf(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        {!archived && (
          <Button
            label={t('people.addDebt')}
            onPress={() => router.push(debtEditRoute({ personId: person.id }))}
            testID="person-add-debt"
          />
        )}
        <Button
          kind="secondary"
          label={t('people.edit')}
          onPress={() => router.push(personEditRoute(person.id))}
          testID="person-edit"
        />
        {archived ? (
          <Button
            kind="secondary"
            label={t('people.restore')}
            onPress={() => run(() => restorePerson(deps, active, person))}
            testID="person-restore"
          />
        ) : (
          <Button
            kind="secondary"
            label={t('people.archive')}
            testID="person-archive"
            onPress={() =>
              Alert.alert(t('people.archiveConfirm', { name: person.name }), undefined, [
                { text: t('common.cancel'), style: 'cancel' },
                {
                  text: t('people.archive'),
                  style: 'destructive',
                  onPress: () => run(() => archivePerson(deps, active, person)),
                },
              ])
            }
          />
        )}
      </View>
      {/* EP-040 (section 2.3, D6): what was spent for the person this month, and their budgets. */}
      <Card title={t('people.spentFor')}>
        <View testID="person-spent">
          {month.data === undefined ? (
            <Text style={{ color: colors.textMuted }}>{t('common.loading')}</Text>
          ) : month.data.byCurrency.length === 0 ? (
            <Text style={{ color: colors.textMuted }}>{t('people.spentFor.none')}</Text>
          ) : (
            month.data.byCurrency.map(({ currency, figures }) => (
              <View key={currency} style={styles.inline}>
                <Button
                  kind="secondary"
                  size="compact"
                  label={t('people.spentFor.see')}
                  onPress={() =>
                    router.push({
                      pathname: '/transactions',
                      params: historyFilterToParams(
                        drillDownFilter(month.data.period, currency, {
                          types: ['expense', 'refund'],
                          forPersonIds: [person.id],
                        }),
                      ),
                    })
                  }
                  testID={`person-spent-see-${currency}`}
                />
                <View testID="person-spent-amount">
                  <AmountText money={{ currency, amountMinor: figures.netMinor }} />
                </View>
              </View>
            ))
          )}
        </View>
      </Card>
      <Card title={t('people.memberBudgets')}>
        <View testID="person-member-budgets">
          {month.data?.budgets.map((card) => (
            <MemberBudgetItem
              key={card.budget.id}
              card={card}
              month={month.data.month}
              showPerson={false}
            />
          ))}
          {!archived && (
            <View style={styles.actions}>
              <Button
                kind="secondary"
                size="compact"
                label={t('people.addMemberBudget')}
                onPress={() => router.push(memberBudgetEditRoute({ personId: person.id }))}
                testID="person-add-member-budget"
              />
            </View>
          )}
        </View>
      </Card>
      <Card title={t('people.debts')}>
        {detail.debts.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>{t('people.noDebts')}</Text>
        ) : (
          <DebtList debts={detail.debts} />
        )}
      </Card>
      <Card title={t('people.transactions')}>
        {detail.transactions.length === 0 ? (
          <Text style={{ color: colors.textMuted }}>{t('people.noTransactions')}</Text>
        ) : (
          detail.transactions.map((tx) => (
            <Pressable
              key={tx.id}
              accessibilityRole="link"
              onPress={() => router.push(detailRoute({ type: 'transaction', id: tx.id }))}
              style={[styles.row, { borderColor: colors.border }]}
            >
              <View style={styles.inline}>
                <Text style={[styles.title, { color: colors.text }]}>
                  {tx.note ?? t(`tx.type.${tx.kind}`)}
                </Text>
                <AmountText
                  money={{ currency: tx.currency, amountMinor: tx.amountMinor }}
                  kind={tx.kind}
                />
              </View>
              <Text style={[styles.caption, { color: colors.textMuted }]}>
                {formatLocalDate(tx.occurredLocalDate, language, dates)}
              </Text>
            </Pressable>
          ))
        )}
      </Card>
    </Screen>
  );
}

/** S14 person form, above the tabs: no id adds, an id edits. */
export function PersonEditorScreen({ id }: { id: string | null }) {
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const instance = useFormInstance();
  const loaded = useQuery({
    queryKey: ['people', 'editor', id ?? 'new', instance],
    queryFn: async () => {
      // EP-040 (D2): who is marked "This is me" now, so moving the mark can be confirmed.
      const selfId = await active.session.household.selfPersonId();
      const self = selfId === null ? null : await active.session.people.get(selfId);
      const selfName = self?.name ?? null;
      if (id === null) return { id: deps.ids.newId(), person: null, selfId, selfName };
      const person = await active.session.people.get(id);
      if (!person) throw new PersonError('notFound', `person ${id} not found`);
      return { id, person, selfId, selfName };
    },
    staleTime: Infinity,
    gcTime: 0,
  });
  if (loaded.isPending) return <Screen title={t('common.loading')}>{null}</Screen>;
  if (loaded.isError) {
    return (
      <Screen title={t('people.edit')} testID="screen-S14-edit">
        <ScreenError message={t('people.error.notFound')} onRetry={() => void loaded.refetch()} />
      </Screen>
    );
  }
  return <PersonEditorForm {...loaded.data} />;
}

function PersonEditorForm({
  id: loadedId,
  person,
  selfId,
  selfName,
}: {
  id: string;
  person: Person | null;
  selfId: string | null;
  selfName: string | null;
}) {
  // EP-109: a new person keeps the id the form opened with.
  const [id] = useState(loadedId);
  const toast = useToast();
  const { deps, active } = useServices();
  const { t } = useLanguage();
  const colors = useTheme();
  const router = useRouter();
  const [form, setForm] = useState<PersonForm>(person ? personFormOf(person) : EMPTY_PERSON_FORM);
  const [problem, setProblem] = useState<PersonIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const wasSelf = selfId !== null && selfId === loadedId;
  const [isSelf, setIsSelf] = useState(wasSelf);
  const submit = () => {
    setBusy(true);
    setProblem(null);
    savePerson(deps, active, { id, version: person?.version ?? null }, form)
      .then(async (saved) => {
        if (isSelf !== wasSelf) await markSelf(deps, active, isSelf ? saved.id : null);
        toast.saved();
        router.replace(personRoute(saved.id));
      })
      .catch((e: unknown) => setProblem(personIssueOf(e)))
      .finally(() => setBusy(false));
  };
  const set = (changes: Partial<PersonForm>) => setForm((f) => ({ ...f, ...changes }));
  const err = (issue: PersonIssue) => (problem === issue ? t(personMessageOf(issue)) : null);
  return (
    <Screen
      title={person ? t('people.edit') : t('people.add')}
      testID="screen-S14-edit"
      avoidKeyboard
    >
      <Field
        label={t('people.name')}
        value={form.name}
        onChangeText={(name) => set({ name })}
        maxLength={80}
        error={err('name')}
        testID="person-name"
      />
      <Field
        label={t('people.phone')}
        value={form.phone}
        onChangeText={(phone) => set({ phone })}
        keyboardType="phone-pad"
        ltr
        maxLength={30}
        error={err('phone')}
        testID="person-phone"
      />
      <ChoiceList
        label={t('people.group')}
        choices={[
          { value: 'none', label: t('people.group.none') },
          ...BUILT_IN_GROUPS.map((g) => ({ value: g, label: t(`people.group.${g}`) })),
          { value: 'custom', label: t('people.group.custom') },
        ]}
        value={form.group}
        onChange={(v) => set({ group: v as PersonGroupChoice })}
        testID="person-group"
      />
      {form.group === 'custom' && (
        <Field
          label={t('people.customGroup')}
          value={form.customGroup}
          onChangeText={(customGroup) => set({ customGroup })}
          maxLength={40}
          error={err('customGroup')}
          testID="person-custom-group"
        />
      )}
      <Field
        label={t('people.note')}
        value={form.note}
        onChangeText={(note) => set({ note })}
        multiline
        error={err('note')}
        testID="person-note"
      />
      <View style={styles.switchRow}>
        <Text style={{ color: colors.text, flex: 1 }}>{t('people.isSelf')}</Text>
        <Switch
          accessibilityLabel={t('people.isSelf')}
          accessibilityHint={t('people.isSelf.hint')}
          value={isSelf}
          onValueChange={setIsSelf}
          testID="person-self"
        />
      </View>
      <Text style={{ color: colors.textMuted }}>{t('people.isSelf.hint')}</Text>
      {problem !== null && !['name', 'phone', 'customGroup', 'note'].includes(problem) && (
        <AlertText style={{ color: colors.expense }}>{t(personMessageOf(problem))}</AlertText>
      )}
      <View style={styles.actions}>
        <Button
          label={t('people.save')}
          disabled={busy}
          testID="person-save"
          onPress={() => {
            // D2: moving "This is me" from another person is confirmed first.
            if (isSelf && !wasSelf && selfId !== null) {
              Alert.alert(
                t('people.moveSelf', { other: selfName ?? '', name: form.name.trim() }),
                undefined,
                [
                  { text: t('common.cancel'), style: 'cancel' },
                  { text: t('people.moveSelf.confirm'), onPress: submit },
                ],
              );
              return;
            }
            submit();
          }}
        />
        <Button kind="secondary" label={t('common.cancel')} onPress={() => router.back()} />
      </View>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: {
    marginTop: SPACE.sm,
    padding: SPACE.md,
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: RADIUS.md,
    gap: 2,
  },
  inline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: SPACE.sm,
  },
  title: { flexShrink: 1, fontSize: TYPE.label.size, fontWeight: '600' },
  caption: { fontSize: TYPE.caption.size, lineHeight: TYPE.caption.lineHeight },
  empty: { marginTop: SPACE.lg, fontSize: TYPE.body.size },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: SPACE.sm, marginTop: SPACE.md },
  chip: {
    borderWidth: 1,
    borderRadius: RADIUS.pill,
    paddingHorizontal: SPACE.md,
    minHeight: 40,
    justifyContent: 'center',
  },
  switchRow: { flexDirection: 'row', alignItems: 'center', marginTop: SPACE.lg, gap: SPACE.md },
});
