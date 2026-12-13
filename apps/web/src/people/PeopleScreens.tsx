'use client';

import {
  EMPTY_PERSON_FORM,
  PersonError,
  archivePerson,
  drillDownFilter,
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
import { formatLocalDate, type ActionBinding, personDisplayName } from '@expense-planner/ui';
import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { useServices } from '../app-state/AppProvider.tsx';
import { AmountText } from '../components/AmountText.tsx';
import { CategoryIcon, EmptyState } from '../components/premium.tsx';
import { ConfirmDialog } from '../components/ConfirmDialog.tsx';
import { ScreenError } from '../components/ScreenError.tsx';
import { useFocusFirstInvalid } from '../components/useFocusFirstInvalid.ts';
import { DebtList } from '../debts/DebtScreens.tsx';
import { MemberBudgetItem } from '../budgets/MemberBudgets.tsx';
import { memberBudgetHref } from '../budgets/MemberBudgetEditor.tsx';
import { historyHref } from '../history/HistoryScreen.tsx';
import {
  debtEditHref,
  peopleHref,
  personEditHref,
  personHref,
  personMessageOf,
} from '../debts/parts.ts';
import { RecordNotFound } from '../navigation/RecordNotFound.tsx';
import {
  ActionCancelled,
  runBound,
  useBoundSave,
  useRecordAction,
} from '../navigation/recordIdentity.tsx';
import { useMalformedId, useScreenParams } from '../navigation/screenParams.ts';
import { useToast } from '../components/Toast.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { useDates } from '../language/useDates.ts';
import { detailHref } from '../transactions/parts.ts';
import { useFormInstance } from '../app-state/useFormInstance.ts';

const BUILT_IN_GROUPS = ['family', 'relatives', 'friends'] as const;

const todayOf = (timeZone: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone }).format(new Date());

function groupLabel(person: Person, t: ReturnType<typeof useLanguage>['t']): string | null {
  if (person.groupKey !== null) return t(`people.group.${person.groupKey}`);
  return person.customGroup;
}

/** S14 people (EP-016, ADR-028): search, group filter, archived people. */
export function PeopleScreen() {
  const { active } = useServices();
  const { language, t } = useLanguage();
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
    <section className="screen" data-screen-id="S14" aria-labelledby="screen-title">
      <div className="screen-header">
        <h1 id="screen-title" className="screen-title">
          {t('screen.S14')}
        </h1>
        {/* An empty list offers its one action in the empty state (EP-093), not twice. */}
        {view.data?.rows.length !== 0 && (
          <Link className="button-primary link-button" href={personEditHref()}>
            {t('people.add')}
          </Link>
        )}
      </div>
      <p className="hint">{t('people.hint')}</p>
      {view.isPending ? (
        <p role="status">{t('common.loading')}</p>
      ) : view.isError ? (
        <ScreenError message={t('error.generic')} onRetry={() => void view.refetch()} />
      ) : view.data.rows.length === 0 ? (
        <div className="card" data-testid="people-empty">
          <EmptyState
            icon="people"
            title={t('people.empty')}
            action={
              <Link className="button-primary link-button" href={personEditHref()}>
                {t('people.add')}
              </Link>
            }
          />
        </div>
      ) : (
        <>
          <div className="field-row">
            <div className="field">
              <label className="label" htmlFor="people-search">
                {t('people.search')}
              </label>
              <input
                id="people-search"
                className="input"
                type="search"
                value={text}
                onChange={(e) => setText(e.target.value)}
              />
            </div>
            <div className="field">
              <label className="label" htmlFor="people-group">
                {t('people.group')}
              </label>
              <select
                id="people-group"
                className="input"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
              >
                <option value="">{t('people.group.all')}</option>
                {BUILT_IN_GROUPS.map((g) => (
                  <option key={g} value={g}>
                    {t(`people.group.${g}`)}
                  </option>
                ))}
                {view.data.customGroups.map((name) => (
                  <option key={name} value={`custom:${name}`}>
                    {name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <label className="check">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => setArchived(e.target.checked)}
            />
            <span>{t('people.showArchived')}</span>
          </label>
          {/* EP-040 (section 2.1): family members are the people in the Family group. */}
          <div className="filter-chips">
            <button
              type="button"
              className="filter-chip"
              aria-pressed={group === 'family'}
              data-testid="family-chip"
              onClick={() => setGroup(group === 'family' ? '' : 'family')}
            >
              {t('people.familyChip')}
            </button>
          </div>
          {rows.length === 0 ? (
            <p className="empty card">{t('people.noResults')}</p>
          ) : (
            <ul className="record-list" data-testid="people">
              {rows.map(({ person, openDebts }) => {
                const details = [
                  groupLabel(person, t),
                  openDebts > 0 ? t('people.openDebts', { count: String(openDebts) }) : null,
                ].filter(Boolean);
                return (
                  <li
                    key={person.id}
                    className="record-item"
                    data-testid="person-row"
                    data-person={person.name}
                  >
                    <CategoryIcon icon="people" size="md" />
                    <Link className="record-title" href={personHref(person.id)}>
                      {personDisplayName(
                        person.name,
                        person.id === view.data.selfPersonId,
                        language,
                      )}
                    </Link>
                    <span />
                    {details.length > 0 && (
                      <div className="record-meta">
                        <p>{details.join(' · ')}</p>
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

/** S14 person: details, their debts and the transactions linked to them. */
/** EP-107 (ADR-046): the address names no person of this profile. */
function PersonNotFound() {
  return (
    <RecordNotFound
      screenId="S14"
      title="screen.S14"
      message="people.error.notFound"
      list={{ href: peopleHref, label: 'screen.S14' }}
    />
  );
}

export function PersonDetailScreen() {
  const id = useScreenParams('personDetail').id;
  const { active } = useServices();
  const { t } = useLanguage();
  const detail = useQuery({
    queryKey: ['people', 'detail', id],
    queryFn: async () => {
      const found = await personDetail(active, id ?? '', todayOf(active.profile.timeZone));
      if (!found) throw new PersonError('notFound', `person ${id} not found`);
      return found;
    },
    enabled: id !== undefined,
  });
  if (id === undefined || (detail.isError && personIssueOf(detail.error) === 'notFound')) {
    return <PersonNotFound />;
  }
  if (detail.isPending) return <p role="status">{t('common.loading')}</p>;
  if (detail.isError) {
    return (
      <section className="screen" data-screen-id="S14">
        <h1 className="screen-title">{t('screen.S14')}</h1>
        <ScreenError message={t('people.error.notFound')} onRetry={() => void detail.refetch()} />
      </section>
    );
  }
  return <PersonDetailView detail={detail.data} />;
}

function PersonDetailView({ detail }: { detail: PersonDetail }) {
  const { deps, active } = useServices();
  const { t, language } = useLanguage();
  const dates = useDates();
  const [confirming, setConfirming] = useState(false);
  const [problem, setProblem] = useState<PersonIssue | null>(null);
  const { person } = detail;
  const archived = person.archivedAt !== null;
  const thisMonth = todayOf(active.profile.timeZone).slice(0, 7);
  const month = useQuery({
    queryKey: ['family', 'person', person.id, thisMonth],
    queryFn: () => personMonthSpending(active, person.id, thisMonth),
  });
  // EP-107 (ADR-047): Archive is bound to this person when its confirmation opens, Restore at
  // the tap; each is checked again before it runs.
  const action = useRecordAction(person.id);
  const [bound, setBound] = useState<ActionBinding | null>(null);
  const [cancelled, setCancelled] = useState(false);
  const run = (binding: ActionBinding | null, work: () => Promise<unknown>) => {
    setProblem(null);
    setCancelled(false);
    runBound(action, binding, person.id, work, {
      busy: () => undefined,
      done: () => undefined,
      failed: (error) => setProblem(personIssueOf(error)),
      cancelled: () => setCancelled(true),
    });
  };
  return (
    <section className="screen" data-screen-id="S14" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {personDisplayName(person.name, month.data?.isSelf ?? false, language)}
      </h1>
      <div className="card">
        <dl className="facts">
          {groupLabel(person, t) && (
            <div className="fact">
              <dt className="hint">{t('people.group')}</dt>
              <dd>{groupLabel(person, t)}</dd>
            </div>
          )}
          {person.phone && (
            <div className="fact">
              <dt className="hint">{t('people.phone')}</dt>
              <dd>
                <bdi dir="ltr">{person.phone}</bdi>
              </dd>
            </div>
          )}
          {person.note && (
            <div className="fact">
              <dt className="hint">{t('people.note')}</dt>
              <dd>{person.note}</dd>
            </div>
          )}
          {archived && (
            <div className="fact">
              <dt className="hint">{t('people.archived')}</dt>
              <dd>{formatLocalDate(person.archivedAt!.slice(0, 10), language, dates)}</dd>
            </div>
          )}
        </dl>
      </div>
      {cancelled && <ActionCancelled />}
      {problem !== null && (
        <p className="field-error" role="alert">
          {t(personMessageOf(problem))}
        </p>
      )}
      <div className="actions actions-start">
        {!archived && (
          <Link className="button-primary link-button" href={debtEditHref({ personId: person.id })}>
            {t('people.addDebt')}
          </Link>
        )}
        <Link className="button-secondary link-button" href={personEditHref(person.id)}>
          {t('people.edit')}
        </Link>
        {archived ? (
          <button
            type="button"
            className="button-secondary"
            onClick={() => run(action.bind(), () => restorePerson(deps, active, person))}
          >
            {t('people.restore')}
          </button>
        ) : (
          <button
            type="button"
            className="button-secondary"
            onClick={() => {
              setConfirming(true);
              setBound(action.bind());
              setCancelled(false);
            }}
          >
            {t('people.archive')}
          </button>
        )}
      </div>

      {/* EP-040 (section 2.3, D6): what was spent for the person this month, and their budgets. */}
      <div className="card" data-testid="person-spent">
        <h2 className="card-title">{t('people.spentFor')}</h2>
        {month.data === undefined ? (
          <p role="status">{t('common.loading')}</p>
        ) : month.data.byCurrency.length === 0 ? (
          <p className="hint">{t('people.spentFor.none')}</p>
        ) : (
          <dl className="facts">
            {month.data.byCurrency.map(({ currency, figures }) => (
              <div className="fact" key={currency}>
                <dt className="hint">
                  <Link
                    href={historyHref(
                      drillDownFilter(month.data.period, currency, {
                        types: ['expense', 'refund'],
                        forPersonIds: [person.id],
                      }),
                    )}
                  >
                    {t('people.spentFor.see')}
                  </Link>
                </dt>
                <dd data-testid="person-spent-amount">
                  <AmountText money={{ currency, amountMinor: figures.netMinor }} />
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
      <div className="card" data-testid="person-member-budgets">
        <h2 className="card-title">{t('people.memberBudgets')}</h2>
        {month.data && month.data.budgets.length > 0 && (
          <ul className="budget-grid">
            {month.data.budgets.map((card) => (
              <MemberBudgetItem
                key={card.budget.id}
                card={card}
                month={month.data.month}
                showPerson={false}
              />
            ))}
          </ul>
        )}
        {!archived && (
          <Link
            className="button-secondary button-compact link-button"
            href={memberBudgetHref({ personId: person.id })}
          >
            {t('people.addMemberBudget')}
          </Link>
        )}
      </div>
      <div className="card">
        <h2 className="card-title">{t('people.debts')}</h2>
        {detail.debts.length === 0 ? (
          <p className="hint">{t('people.noDebts')}</p>
        ) : (
          <DebtList debts={detail.debts} />
        )}
      </div>
      <div className="card" data-testid="person-transactions">
        <h2 className="card-title">{t('people.transactions')}</h2>
        {detail.transactions.length === 0 ? (
          <p className="hint">{t('people.noTransactions')}</p>
        ) : (
          <ul className="history">
            {detail.transactions.map((tx) => (
              <li key={tx.id} className="history-item" data-testid="person-transaction">
                <Link
                  className="history-label"
                  href={detailHref({ type: 'transaction', id: tx.id })}
                >
                  {tx.note ?? t(`tx.type.${tx.kind}`)}
                </Link>
                <span className="history-delta">
                  <AmountText
                    money={{ currency: tx.currency, amountMinor: tx.amountMinor }}
                    kind={tx.kind}
                  />
                </span>
                <span className="hint">
                  {formatLocalDate(tx.occurredLocalDate, language, dates)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {confirming && (
        <ConfirmDialog
          message={t('people.archiveConfirm', { name: person.name })}
          confirmLabel={t('people.archive')}
          onCancel={() => setConfirming(false)}
          onConfirm={() => {
            setConfirming(false);
            run(bound, () => archivePerson(deps, active, person));
          }}
        />
      )}
    </section>
  );
}

/** S14 person form: /person/edit/ creates, ?id=… edits. */
export function PersonEditorScreen() {
  const id = useScreenParams('personEdit').id ?? null;
  const malformed = useMalformedId('personEdit');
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
  if (malformed || (loaded.isError && personIssueOf(loaded.error) === 'notFound')) {
    return <PersonNotFound />;
  }
  if (loaded.isPending) return <p role="status">{t('common.loading')}</p>;
  if (loaded.isError) {
    return (
      <section className="screen" data-screen-id="S14">
        <h1 className="screen-title">{t('people.edit')}</h1>
        <ScreenError message={t('people.error.notFound')} onRetry={() => void loaded.refetch()} />
      </section>
    );
  }
  // EP-109: keyed by the address, not by the editor's id, so a refresh keeps what was typed.
  return <PersonEditorForm key={id ?? 'new'} {...loaded.data} />;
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
  const router = useRouter();
  const [form, setForm] = useState<PersonForm>(person ? personFormOf(person) : EMPTY_PERSON_FORM);
  const wasSelf = selfId !== null && selfId === loadedId;
  const [isSelf, setIsSelf] = useState(wasSelf);
  const [confirmSelf, setConfirmSelf] = useState(false);
  const [problem, setProblem] = useState<PersonIssue | null>(null);
  const [busy, setBusy] = useState(false);
  const { save, cancelled } = useBoundSave(id, setBusy);
  useFocusFirstInvalid(problem, busy);
  const submit = () => {
    setConfirmSelf(false);
    setProblem(null);
    save(
      async () => {
        const saved = await savePerson(
          deps,
          active,
          { id, version: person?.version ?? null },
          form,
        );
        if (isSelf !== wasSelf) await markSelf(deps, active, isSelf ? saved.id : null);
        return saved;
      },
      (saved) => {
        toast.saved();
        router.replace(personHref(saved.id));
      },
      (err) => setProblem(personIssueOf(err)),
    );
  };
  const set = (changes: Partial<PersonForm>) => setForm((f) => ({ ...f, ...changes }));
  const error = (issue: PersonIssue) =>
    problem === issue ? (
      <p className="field-error" role="alert">
        {t(personMessageOf(issue))}
      </p>
    ) : null;
  return (
    <section className="screen" data-screen-id="S14" aria-labelledby="screen-title">
      <h1 id="screen-title" className="screen-title">
        {person ? t('people.edit') : t('people.add')}
      </h1>
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          // D2: moving "This is me" from another person is confirmed first.
          if (isSelf && !wasSelf && selfId !== null && !confirmSelf) {
            setConfirmSelf(true);
            return;
          }
          submit();
        }}
      >
        <div className="field">
          <label className="label" htmlFor="person-name">
            {t('people.name')}
          </label>
          <input
            id="person-name"
            className="input"
            maxLength={80}
            value={form.name}
            aria-invalid={problem === 'name' || undefined}
            onChange={(e) => set({ name: e.target.value })}
          />
          {error('name')}
        </div>
        <div className="field">
          <label className="label" htmlFor="person-phone">
            {t('people.phone')}
          </label>
          <input
            id="person-phone"
            className="input"
            dir="ltr"
            type="tel"
            maxLength={30}
            value={form.phone}
            aria-invalid={problem === 'phone' || undefined}
            onChange={(e) => set({ phone: e.target.value })}
          />
          {error('phone')}
        </div>
        <div className="field">
          <label className="label" htmlFor="person-group">
            {t('people.group')}
          </label>
          <select
            id="person-group"
            className="input"
            value={form.group}
            onChange={(e) => set({ group: e.target.value as PersonGroupChoice })}
          >
            <option value="none">{t('people.group.none')}</option>
            {BUILT_IN_GROUPS.map((g) => (
              <option key={g} value={g}>
                {t(`people.group.${g}`)}
              </option>
            ))}
            <option value="custom">{t('people.group.custom')}</option>
          </select>
        </div>
        {form.group === 'custom' && (
          <div className="field">
            <label className="label" htmlFor="person-custom-group">
              {t('people.customGroup')}
            </label>
            <input
              id="person-custom-group"
              className="input"
              maxLength={40}
              value={form.customGroup}
              aria-invalid={problem === 'customGroup' || undefined}
              onChange={(e) => set({ customGroup: e.target.value })}
            />
            {error('customGroup')}
          </div>
        )}
        <div className="field">
          <label className="label" htmlFor="person-note">
            {t('people.note')}
          </label>
          <textarea
            id="person-note"
            className="input textarea"
            rows={2}
            value={form.note}
            aria-invalid={problem === 'note' || undefined}
            onChange={(e) => set({ note: e.target.value })}
          />
          {error('note')}
        </div>
        <div className="field">
          <label className="check">
            <input
              type="checkbox"
              checked={isSelf}
              aria-describedby="person-self-hint"
              data-testid="person-self"
              onChange={(e) => setIsSelf(e.target.checked)}
            />
            <span>{t('people.isSelf')}</span>
          </label>
          <p className="hint" id="person-self-hint">
            {t('people.isSelf.hint')}
          </p>
        </div>
        {cancelled && <ActionCancelled />}
        {problem !== null && !['name', 'phone', 'customGroup', 'note'].includes(problem) && (
          <p className="field-error" role="alert">
            {t(personMessageOf(problem))}
          </p>
        )}
        <div className="actions">
          <button type="submit" className="button-primary" disabled={busy}>
            {t('people.save')}
          </button>
        </div>
      </form>
      {confirmSelf && (
        <ConfirmDialog
          message={t('people.moveSelf', { other: selfName ?? '', name: form.name.trim() })}
          confirmLabel={t('people.moveSelf.confirm')}
          onCancel={() => setConfirmSelf(false)}
          onConfirm={submit}
        />
      )}
    </section>
  );
}
