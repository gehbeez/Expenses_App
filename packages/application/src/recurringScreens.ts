// S20 screens (EP-018 PR B) and the Upcoming view (EP-032): forms, lists and projections over
// the recurring use cases. Nothing here posts: posting happens only in catch-up and confirmation.
import type {
  Asset,
  CategoryKind,
  CurrencyCode,
  DebtDirection,
  LocalDate,
  OccurrenceBlock,
  PostingMode,
  Priority,
  RecurringDefaults,
  RecurringEnd,
  RecurringFrequency,
  RecurringOccurrence,
  RecurringRule,
  RecurringRuleVersion,
  RecurringSchedule,
  ReminderDays,
  Template,
  Uuid,
  Wallet,
} from '@expense-planner/contracts';
import {
  addDays,
  calendarMonth,
  dayNumber,
  isCategoryArchived,
  localDateOf,
  normalizeSearchText,
  outstandingOf,
  scheduledInstant,
  upcomingDates,
  versionOn,
} from '@expense-planner/domain';
import { assetOfRule } from './assetLinks.ts';
import { schedulesByDebt } from './debtSchedules.ts';
import { assetChoices } from './transactions.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { reportSettings } from './settings.ts';
import type { WeekStart } from '@expense-planner/domain';
import {
  RecurringError,
  createRecurringRule,
  editRecurringRule,
  recurringRuleSummaries,
  type RecurringProblem,
  type RecurringRuleDraft,
  type RecurringRuleSummary,
  type RuleDisplayStatus,
} from './recurring.ts';
import {
  NOTE_MAX_LENGTH,
  amountText,
  categoryOptionOf,
  categoryOptionsInTreeOrder,
  openTransactionEditor,
  parsePositiveAmount,
  type CategoryOption,
  type EntryRef,
  type EntryType,
  type TransactionForm,
} from './transactions.ts';

const fail = (problem: RecurringProblem): never => {
  throw new RecurringError(problem, problem);
};

export type RecurringEndKind = RecurringEnd['kind'];

/** The S20 rule editor as the user edits it. Amounts are unsigned text in the wallet's currency. */
export interface RecurringForm {
  title: string;
  postingMode: PostingMode;
  type: EntryType;
  amount: string;
  walletId: string;
  destinationWalletId: string;
  categoryId: string;
  priority: Priority | null;
  note: string;
  fee: string;
  excludeFromBalance: boolean;
  frequency: RecurringFrequency;
  interval: string;
  /** Weekly only; 0 is Sunday. */
  weekdays: number[];
  dayOfMonth: string;
  month: string;
  /** "YYYY-MM-DD". */
  startDate: string;
  /** "HH:mm", 09:00 by default (D6). */
  localTime: string;
  endKind: RecurringEndKind;
  endDate: string;
  endCount: string;
  /** Edit only: the date the change applies from, today or later (ADR-016). */
  effectiveFrom: string;
  /** EP-033: days before each occurrence to remind; null for none (ADR-043). */
  reminderDaysBefore: ReminderDays | null;
}

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const isDate = (text: string) => {
  if (!LOCAL_DATE.test(text)) return false;
  const [y, m, d] = text.split('-').map(Number) as [number, number, number];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
};

/** Weekday of a local date, 0 for Sunday (1970-01-01 was a Thursday). */
export const weekdayOfDate = (date: LocalDate): number => (((dayNumber(date) + 4) % 7) + 7) % 7;

/**
 * The schedule fields a frequency starts with, taken from the start date: its weekday, its day of
 * the month and its month. Used when the user picks a frequency or a new start date.
 */
export function scheduleFieldsFor(
  frequency: RecurringFrequency,
  startDate: string,
): Pick<RecurringForm, 'frequency' | 'weekdays' | 'dayOfMonth' | 'month'> {
  const valid = isDate(startDate);
  return {
    frequency,
    weekdays: frequency === 'weekly' && valid ? [weekdayOfDate(startDate)] : [],
    dayOfMonth:
      (frequency === 'monthly' || frequency === 'yearly') && valid
        ? String(Number(startDate.slice(8, 10)))
        : '',
    month: frequency === 'yearly' && valid ? String(Number(startDate.slice(5, 7))) : '',
  };
}

export function emptyRecurringForm(today: LocalDate, walletId = ''): RecurringForm {
  return {
    title: '',
    postingMode: 'confirm',
    type: 'expense',
    amount: '',
    walletId,
    destinationWalletId: '',
    categoryId: '',
    priority: null,
    note: '',
    fee: '',
    excludeFromBalance: false,
    ...scheduleFieldsFor('monthly', today),
    interval: '1',
    startDate: today,
    localTime: '09:00',
    endKind: 'none',
    endDate: '',
    endCount: '',
    effectiveFrom: today,
    reminderDaysBefore: null,
  };
}

function formOfVersion(
  rule: RecurringRule,
  version: RecurringRuleVersion,
  wallets: readonly Wallet[],
  today: LocalDate,
): RecurringForm {
  const d = version.defaults;
  const s = version.schedule;
  const currency = wallets.find((w) => w.id === d.walletId)?.currency;
  const text = (minor: number | null) =>
    minor === null || currency === undefined ? '' : amountText(minor, currency);
  return {
    title: rule.title,
    postingMode: rule.postingMode,
    type: d.type,
    amount: text(d.amountMinor),
    walletId: d.walletId,
    destinationWalletId: d.destinationWalletId ?? '',
    categoryId: d.categoryId ?? '',
    priority: d.priority,
    note: d.note ?? '',
    fee: text(d.feeMinor),
    excludeFromBalance: d.excludeFromBalance,
    frequency: s.frequency,
    interval: String(s.interval),
    weekdays: [...s.weekdays],
    dayOfMonth: s.dayOfMonth === null ? '' : String(s.dayOfMonth),
    month: s.month === null ? '' : String(s.month),
    startDate: s.anchorDate,
    localTime: s.localTime,
    endKind: s.end.kind,
    endDate: s.end.kind === 'until' ? s.end.date : '',
    endCount: s.end.kind === 'count' ? String(s.end.count) : '',
    effectiveFrom: today,
    reminderDaysBefore: rule.reminderDaysBefore ?? null,
  };
}

/** "Make recurring" from S04 or S05 (EP-032): the entry's values, starting today, at 09:00. */
export function recurringFormOfTransaction(
  form: TransactionForm,
  today: LocalDate,
  title = '',
): RecurringForm {
  const isTransfer = form.type === 'transfer';
  return {
    ...emptyRecurringForm(today, form.walletId),
    title,
    type: form.type,
    amount: form.amount,
    destinationWalletId: isTransfer ? form.destinationWalletId : '',
    categoryId: isTransfer ? '' : form.categoryId,
    priority: form.type === 'expense' ? form.priority : null,
    note: form.note,
    fee: isTransfer ? form.fee : '',
    excludeFromBalance: isTransfer ? false : form.excludeFromBalance,
  };
}

/** "Make recurring" from a template (S12): its defaults, copied once (ADR-027). */
export function recurringFormOfTemplate(
  template: Template,
  wallets: readonly Wallet[],
  today: LocalDate,
): RecurringForm {
  const currency = wallets.find((w) => w.id === template.walletId)?.currency;
  const text = (minor: number | null) =>
    minor === null || currency === undefined ? '' : amountText(minor, currency);
  const isTransfer = template.type === 'transfer';
  return {
    ...emptyRecurringForm(today, template.walletId ?? ''),
    title: template.title,
    type: template.type,
    amount: text(template.amountMinor),
    destinationWalletId: isTransfer ? (template.destinationWalletId ?? '') : '',
    categoryId: isTransfer ? '' : (template.categoryId ?? ''),
    priority: template.type === 'expense' ? template.priority : null,
    note: template.note ?? '',
    fee: isTransfer ? text(template.feeMinor) : '',
    excludeFromBalance: isTransfer ? false : template.excludeFromBalance,
  };
}

const intIn = (text: string, min: number, max: number, problem: RecurringProblem): number => {
  const trimmed = text.trim();
  if (!/^\d+$/.test(trimmed)) return fail(problem);
  const value = Number(trimmed);
  return value >= min && value <= max ? value : fail(problem);
};

/** Checks an S20 form and turns it into a rule draft; throws the first RecurringError. */
export function recurringDraftOf(
  form: RecurringForm,
  wallets: readonly Wallet[],
): Omit<RecurringRuleDraft, 'sourceTemplateId'> {
  const title = form.title.trim();
  if (title === '' || title.length > 80) fail('title');
  const wallet = wallets.find((w) => w.id === form.walletId) ?? fail('wallet');
  const amountMinor = parsePositiveAmount(form.amount, wallet.currency) ?? fail('amount');
  const isTransfer = form.type === 'transfer';
  let destinationWalletId: Uuid | null = null;
  if (isTransfer) {
    const destination = wallets.find((w) => w.id === form.destinationWalletId);
    if (!destination || destination.id === wallet.id) fail('destinationWallet');
    destinationWalletId = destination!.id;
  } else if (form.categoryId === '') {
    fail('category');
  }
  const feeMinor =
    isTransfer && form.fee.trim() !== ''
      ? (parsePositiveAmount(form.fee, wallet.currency) ?? fail('fee'))
      : null;
  const note = form.note.trim();
  if (note.length > NOTE_MAX_LENGTH) fail('note');
  const defaults: RecurringDefaults = {
    type: form.type,
    amountMinor,
    walletId: wallet.id,
    destinationWalletId,
    destinationAmountMinor: null,
    categoryId: isTransfer ? null : form.categoryId,
    priority: form.type === 'expense' ? form.priority : null,
    note: note === '' ? null : note,
    excludeFromBalance: isTransfer ? false : form.excludeFromBalance,
    feeMinor,
  };

  if (!isDate(form.startDate)) fail('startDate');
  if (!LOCAL_TIME.test(form.localTime)) fail('time');
  const interval = intIn(form.interval, 1, 100, 'interval');
  const f = form.frequency;
  const weekdays = f === 'weekly' ? [...new Set(form.weekdays)].sort((a, b) => a - b) : [];
  if (f === 'weekly' && weekdays.length === 0) fail('weekdays');
  const dayOfMonth =
    f === 'monthly' || f === 'yearly' ? intIn(form.dayOfMonth, 1, 31, 'dayOfMonth') : null;
  const month = f === 'yearly' ? intIn(form.month, 1, 12, 'month') : null;
  let end: RecurringEnd = { kind: 'none' };
  if (form.endKind === 'until') {
    if (!isDate(form.endDate) || form.endDate < form.startDate) fail('endDate');
    end = { kind: 'until', date: form.endDate };
  } else if (form.endKind === 'count') {
    end = { kind: 'count', count: intIn(form.endCount, 1, 1000, 'endCount') };
  }
  const schedule: RecurringSchedule = {
    frequency: f,
    interval,
    weekdays,
    dayOfMonth,
    month,
    anchorDate: form.startDate,
    localTime: form.localTime,
    end,
  };
  return {
    title,
    postingMode: form.postingMode,
    defaults,
    schedule,
    reminderDaysBefore: form.reminderDaysBefore,
  };
}

/** Where the S20 editor's values come from. */
export type RecurringEditorRequest =
  | { action: 'create'; initial?: RecurringForm; templateId?: Uuid; entry?: EntryRef }
  | { action: 'edit'; ruleId: Uuid };

/** What the S20 editor needs. */
export interface RecurringEditor {
  rule: RecurringRule | null;
  /** Today in the rule's zone (or the profile's), for the "from" date of an edit. */
  today: LocalDate;
  wallets: Wallet[];
  categories: Record<CategoryKind, CategoryOption[]>;
  sourceTemplateId: Uuid | null;
  form: RecurringForm;
  /** EP-042 part 2: assets a rule may name (ADR-029), and the one it names; posts nothing. */
  assets: Asset[];
  assetId: Uuid | null;
}

export async function openRecurringEditor(
  deps: AppDeps,
  open: OpenProfile,
  request: RecurringEditorRequest,
): Promise<RecurringEditor> {
  const { session, profile } = open;
  const now = deps.clock.now();
  const rule = request.action === 'edit' ? await session.recurring.getRule(request.ruleId) : null;
  if (request.action === 'edit' && !rule) fail('notFound');
  const versions = rule ? await session.recurring.listVersions(rule.id) : [];
  if (rule && versions.length === 0) fail('notFound');
  const today = localDateOf(now, rule?.timeZone ?? profile.timeZone);
  const allWallets = await session.wallets.list({ includeArchived: true });
  const current = rule
    ? (versionOn(versions, today) ?? (versions[0] as RecurringRuleVersion))
    : null;
  const kept = new Set(
    [current?.defaults.walletId, current?.defaults.destinationWalletId].filter(Boolean),
  );
  const wallets = allWallets.filter((w) => w.archivedAt === null || kept.has(w.id));
  const all = await session.categories.list({ includeArchived: true });
  const byId = new Map(all.map((c) => [c.id, c]));
  const keptCategory = current?.defaults.categoryId ?? null;
  const options = (kind: CategoryKind) =>
    categoryOptionsInTreeOrder(
      all,
      kind,
      profile.locale,
      (c) => !isCategoryArchived(c.id, byId) || c.id === keptCategory,
    );
  const categories = { expense: options('expense'), income: options('income') };
  const active = allWallets.filter((w) => w.archivedAt === null);
  let form: RecurringForm;
  let sourceTemplateId: Uuid | null = rule?.sourceTemplateId ?? null;
  if (rule && current) {
    form = formOfVersion(rule, current, allWallets, today);
  } else if (request.action === 'create' && request.templateId) {
    const template = await session.templates.get(request.templateId);
    if (!template) return fail('notFound');
    form = recurringFormOfTemplate(template, active, today);
    sourceTemplateId = template.id;
  } else if (request.action === 'create' && request.entry) {
    const entry = await openTransactionEditor(deps, open, {
      action: 'duplicate',
      ref: request.entry,
    });
    const category = entry.form.type === 'transfer' ? undefined : byId.get(entry.form.categoryId);
    const title = category ? categoryOptionOf(category, byId, profile.locale).name : '';
    form = recurringFormOfTransaction(entry.form, today, title);
  } else if (request.action === 'create' && request.initial) {
    form = { ...request.initial, startDate: today, effectiveFrom: today };
  } else {
    form = emptyRecurringForm(today, active[0]?.id ?? '');
  }
  // A new rule never starts on an archived wallet or category.
  if (!rule) {
    if (!active.some((w) => w.id === form.walletId))
      form = { ...form, walletId: active[0]?.id ?? '' };
    if (form.destinationWalletId && !active.some((w) => w.id === form.destinationWalletId)) {
      form = { ...form, destinationWalletId: '' };
    }
    if (
      form.type !== 'transfer' &&
      !categories[form.type].some((o) => o.category.id === form.categoryId)
    ) {
      form = { ...form, categoryId: '' };
    }
  }
  const assets = assetChoices(await session.assets.list());
  const assetId = rule ? await assetOfRule(open, rule.id) : null;
  return { rule, today, wallets, categories, sourceTemplateId, form, assets, assetId };
}

/** Saves the S20 editor: a new rule, or an edit from `form.effectiveFrom` on. */
export async function saveRecurringRule(
  deps: AppDeps,
  open: OpenProfile,
  editor: RecurringEditor,
  form: RecurringForm,
): Promise<RecurringRule> {
  const draft = recurringDraftOf(form, editor.wallets);
  if (!editor.rule) {
    return createRecurringRule(deps, open, { ...draft, sourceTemplateId: editor.sourceTemplateId });
  }
  if (!isDate(form.effectiveFrom)) fail('effectiveDate');
  return editRecurringRule(
    deps,
    open,
    editor.rule.id,
    editor.rule.version,
    draft,
    form.effectiveFrom,
  );
}

/** Names shown with a rule or an occurrence. */
export interface RecurringLabels {
  walletName: string | null;
  destinationName: string | null;
  categoryName: string | null;
  currency: CurrencyCode | null;
  /** A transfer between currencies: its arriving amount is entered at confirmation. */
  crossCurrency: boolean;
}

interface Names {
  wallets: Map<Uuid, Wallet>;
  label(defaults: RecurringDefaults): RecurringLabels;
}

async function names({ session, profile }: OpenProfile): Promise<Names> {
  const wallets = new Map(
    (await session.wallets.list({ includeArchived: true })).map((w) => [w.id, w]),
  );
  const categories = await session.categories.list({ includeArchived: true });
  const byId = new Map(categories.map((c) => [c.id, c]));
  return {
    wallets,
    label(d) {
      const source = wallets.get(d.walletId);
      const destination = d.destinationWalletId ? wallets.get(d.destinationWalletId) : undefined;
      const category = d.categoryId ? byId.get(d.categoryId) : undefined;
      return {
        walletName: source?.name ?? null,
        destinationName: destination?.name ?? null,
        categoryName: category ? categoryOptionOf(category, byId, profile.locale).fullName : null,
        currency: source?.currency ?? null,
        crossCurrency:
          source !== undefined &&
          destination !== undefined &&
          source.currency !== destination.currency,
      };
    },
  };
}

export type RuleStatusFilter = RuleDisplayStatus | 'all';
export type RuleSort = 'next' | 'name';

export interface RuleListQuery {
  text: string;
  status: RuleStatusFilter;
  sort: RuleSort;
}

export interface RecurringRuleRow extends RecurringRuleSummary, RecurringLabels {}

/**
 * S20 list: rules matching the search (title and note) and status, sorted by next date (rules
 * with none last) or by name.
 */
export async function recurringRuleList(
  deps: AppDeps,
  open: OpenProfile,
  query: RuleListQuery,
): Promise<RecurringRuleRow[]> {
  const summaries = await recurringRuleSummaries(deps, open);
  const n = await names(open);
  const q = normalizeSearchText(query.text);
  const collator = new Intl.Collator(open.profile.locale);
  return summaries
    .filter((s) => query.status === 'all' || s.status === query.status)
    .filter(
      (s) =>
        q === '' ||
        normalizeSearchText(s.rule.title).includes(q) ||
        normalizeSearchText(s.version.defaults.note ?? '').includes(q),
    )
    .sort((a, b) => {
      if (query.sort === 'next' && a.next !== b.next) {
        if (a.next === null) return 1;
        if (b.next === null) return -1;
        return a.next < b.next ? -1 : 1;
      }
      return collator.compare(a.rule.title, b.rule.title);
    })
    .map((s) => ({ ...s, ...n.label(s.version.defaults) }));
}

/** A pending occurrence as S20 and the Upcoming view show it. */
export interface PendingItem extends RecurringLabels {
  occurrence: RecurringOccurrence;
  ruleId: Uuid;
  title: string;
  type: EntryType;
  amountMinor: number;
  /** Its date and time have come, so it can be confirmed (D2). */
  due: boolean;
  blockedReason: OccurrenceBlock | null;
}

async function pendingItems(deps: AppDeps, open: OpenProfile, n: Names): Promise<PendingItem[]> {
  const { recurring } = open.session;
  const now = deps.clock.now();
  const pending = await recurring.occurrencesIn('pending');
  if (pending.length === 0) return [];
  const rules = new Map((await recurring.listRules()).map((r) => [r.id, r]));
  const versions = await recurring.allVersions();
  const items: PendingItem[] = [];
  for (const occurrence of pending) {
    const rule = rules.get(occurrence.ruleId);
    const own = versions.get(occurrence.ruleId) ?? [];
    const version = versionOn(own, occurrence.scheduledDate) ?? own[0];
    if (!rule || !version) continue;
    items.push({
      ...n.label(version.defaults),
      occurrence,
      ruleId: rule.id,
      title: rule.title,
      type: version.defaults.type,
      amountMinor: version.defaults.amountMinor,
      due: scheduledInstant(occurrence.scheduledDate, version.schedule, rule.timeZone) <= now,
      blockedReason: occurrence.blockedReason,
    });
  }
  return items.sort((a, b) =>
    a.occurrence.scheduledDate === b.occurrence.scheduledDate
      ? a.title.localeCompare(b.title)
      : a.occurrence.scheduledDate < b.occurrence.scheduledDate
        ? -1
        : 1,
  );
}

/** S20 "Waiting for you": every pending occurrence, oldest first. */
export async function pendingOccurrenceList(
  deps: AppDeps,
  open: OpenProfile,
): Promise<PendingItem[]> {
  return pendingItems(deps, open, await names(open));
}

/** S20 rule detail: the rule, its versions and every occurrence, newest first. */
export interface RecurringRuleDetail {
  summary: RecurringRuleRow;
  versions: RecurringRuleVersion[];
  occurrences: RecurringOccurrence[];
}

export async function recurringRuleDetail(
  deps: AppDeps,
  open: OpenProfile,
  ruleId: Uuid,
): Promise<RecurringRuleDetail> {
  const summaries = await recurringRuleSummaries(deps, open);
  const summary = summaries.find((s) => s.rule.id === ruleId) ?? fail('notFound');
  const n = await names(open);
  const versions = await open.session.recurring.listVersions(ruleId);
  const occurrences = (await open.session.recurring.occurrencesOf(ruleId)).sort((a, b) =>
    a.scheduledDate < b.scheduledDate ? 1 : a.scheduledDate > b.scheduledDate ? -1 : 0,
  );
  return { summary: { ...summary, ...n.label(summary.version.defaults) }, versions, occurrences };
}

/** Upcoming range (EP-032): the next 7 or 30 days, or a custom one of at most 366 days. */
export type UpcomingRange = { days: 7 | 30 } | { from: LocalDate; to: LocalDate };

export const UPCOMING_MAX_DAYS = 366;

export interface UpcomingItem extends RecurringLabels {
  ruleId: Uuid;
  title: string;
  date: LocalDate;
  type: EntryType;
  amountMinor: number;
  postingMode: PostingMode;
  /** A pending occurrence held early ("Edit next"), or a date still to be generated. */
  pending: RecurringOccurrence | null;
}

/** Expected amounts per currency. Never actual: they are not in any balance, budget or report. */
export interface ExpectedTotals {
  currency: CurrencyCode;
  incomeMinor: number;
  expenseMinor: number;
}

export interface UpcomingView {
  from: LocalDate;
  to: LocalDate;
  /** Pending occurrences whose time has come, whatever the range. */
  overdue: PendingItem[];
  items: UpcomingItem[];
  /** Over the overdue items and the items in the range; transfers are not counted. */
  totals: ExpectedTotals[];
}

/**
 * The Upcoming view (EP-032, F-04.08): overdue pending occurrences, then every scheduled date of
 * the active rules in the range. A projection only: nothing is created or posted.
 */
export async function upcomingOccurrences(
  deps: AppDeps,
  open: OpenProfile,
  range: UpcomingRange,
): Promise<UpcomingView> {
  const now = deps.clock.now();
  const today = localDateOf(now, open.profile.timeZone);
  const from = 'days' in range ? today : range.from;
  const to = 'days' in range ? addDays(today, range.days - 1) : range.to;
  if (!isDate(from) || !isDate(to) || to < from) fail('range');
  if (dayNumber(to) - dayNumber(from) + 1 > UPCOMING_MAX_DAYS) fail('range');
  const { recurring } = open.session;
  const n = await names(open);
  const pending = await pendingItems(deps, open, n);
  const overdue = pending.filter((p) => p.due);
  const items: UpcomingItem[] = [];
  // Pending occurrences held early sit in the range like any other date.
  for (const p of pending) {
    if (p.due || p.occurrence.scheduledDate < from || p.occurrence.scheduledDate > to) continue;
    const rule = await recurring.getRule(p.ruleId);
    items.push({
      ...p,
      date: p.occurrence.scheduledDate,
      postingMode: rule?.postingMode ?? 'confirm',
      pending: p.occurrence,
    });
  }
  const rules = (await recurring.listRules()).filter((r) => r.status === 'active');
  const versions = await recurring.allVersions();
  for (const rule of rules) {
    const own = versions.get(rule.id) ?? [];
    if (own.length === 0) continue;
    const withCount = own.some((v) => v.schedule.end.kind === 'count');
    const { last, count } = await recurring.latestOf(rule.id, { withCount });
    const input = {
      rule,
      versions: own,
      lastDate: last?.scheduledDate ?? null,
      existingCount: count,
    };
    for (const { date, version } of upcomingDates(input, now, to)) {
      if (date < from) continue;
      items.push({
        ...n.label(version.defaults),
        ruleId: rule.id,
        title: rule.title,
        date,
        type: version.defaults.type,
        amountMinor: version.defaults.amountMinor,
        postingMode: rule.postingMode,
        pending: null,
      });
    }
  }
  items.sort((a, b) =>
    a.date === b.date ? a.title.localeCompare(b.title) : a.date < b.date ? -1 : 1,
  );
  const totals = new Map<CurrencyCode, ExpectedTotals>();
  for (const item of [...overdue, ...items]) {
    if (item.type === 'transfer' || item.currency === null) continue;
    const t = totals.get(item.currency) ?? {
      currency: item.currency,
      incomeMinor: 0,
      expenseMinor: 0,
    };
    if (item.type === 'income') t.incomeMinor += item.amountMinor;
    else t.expenseMinor += item.amountMinor;
    totals.set(item.currency, t);
  }
  return {
    from,
    to,
    overdue,
    items,
    totals: [...totals.values()].sort((a, b) => (a.currency < b.currency ? -1 : 1)),
  };
}

// ---------------------------------------------------------------------------------------------
// Calendar (S20, EP-033): a month of scheduled, generated and due items. Nothing here posts, and
// it has no totals of its own (Upcoming keeps the expected totals, EP-032).
// ---------------------------------------------------------------------------------------------

/** D8: 12 months back to 366 days ahead. */
export const CALENDAR_MONTHS_BACK = 12;

export type CalendarItemKind = 'scheduled' | 'pending' | 'posted' | 'skipped' | 'debt';

export interface CalendarItem {
  date: LocalDate;
  kind: CalendarItemKind;
  title: string;
  ruleId: Uuid | null;
  debtId: Uuid | null;
  type: EntryType | null;
  /** Debts only. */
  direction: DebtDirection | null;
  /** The rule's amount, or what a debt still owes; null when unknown. */
  amountMinor: number | null;
  currency: CurrencyCode | null;
  /** EP-038: an installment's place in its schedule; `amountMinor` is its principal still due. */
  installment?: { itemId: Uuid; sequence: number; count: number };
}

export interface CalendarView {
  year: number;
  month: number;
  today: LocalDate;
  weekStart: WeekStart;
  weeks: (LocalDate | null)[][];
  /** By date, in date order; each day's items by title. */
  items: CalendarItem[];
  /** Whether the previous and next months are inside the range (D8). */
  hasPrevious: boolean;
  hasNext: boolean;
}

const monthIndex = (year: number, month: number) => year * 12 + (month - 1);
const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** The month to open on: today's. */
export function calendarToday(deps: AppDeps, open: OpenProfile): { year: number; month: number } {
  const today = localDateOf(deps.clock.now(), open.profile.timeZone);
  return { year: Number(today.slice(0, 4)), month: Number(today.slice(5, 7)) };
}

export async function calendarView(
  deps: AppDeps,
  open: OpenProfile,
  at: { year: number; month: number },
): Promise<CalendarView> {
  const { session, profile } = open;
  const now = deps.clock.now();
  const today = localDateOf(now, profile.timeZone);
  const current = monthIndex(Number(today.slice(0, 4)), Number(today.slice(5, 7)));
  const last = addDays(today, UPCOMING_MAX_DAYS - 1);
  const lastIndex = monthIndex(Number(last.slice(0, 4)), Number(last.slice(5, 7)));
  const index = monthIndex(at.year, at.month);
  if (!Number.isInteger(index) || index < current - CALENDAR_MONTHS_BACK || index > lastIndex) {
    fail('range');
  }
  const { weekStart } = await reportSettings(session);
  const first = `${pad(at.year, 4)}-${pad(at.month)}-01`;
  const end = addDays(
    `${pad(at.month === 12 ? at.year + 1 : at.year, 4)}-${pad((at.month % 12) + 1)}-01`,
    -1,
  );
  const n = await names(open);
  const { recurring } = session;
  const items: CalendarItem[] = [];
  const rules = new Map((await recurring.listRules()).map((r) => [r.id, r]));
  const versions = await recurring.allVersions();
  const ruleItem = (
    o: Pick<RecurringOccurrence, 'ruleId' | 'scheduledDate'>,
    kind: CalendarItemKind,
  ): CalendarItem | null => {
    const rule = rules.get(o.ruleId);
    const own = versions.get(o.ruleId) ?? [];
    const version = versionOn(own, o.scheduledDate) ?? own[0];
    if (!rule || !version) return null;
    return {
      date: o.scheduledDate,
      kind,
      title: rule.title,
      ruleId: rule.id,
      debtId: null,
      type: version.defaults.type,
      direction: null,
      amountMinor: version.defaults.amountMinor,
      currency: n.label(version.defaults).currency,
    };
  };
  for (const status of ['posted', 'skipped', 'pending'] as const) {
    for (const o of await recurring.occurrencesIn(status)) {
      if (o.scheduledDate < first || o.scheduledDate > end) continue;
      const item = ruleItem(o, status);
      if (item) items.push(item);
    }
  }
  // Dates still to be generated, from today on.
  const from = first > today ? first : today;
  const to = end < last ? end : last;
  if (from <= to) {
    const upcoming = await upcomingOccurrences(deps, open, { from, to });
    for (const u of upcoming.items) {
      if (u.pending) continue; // already listed as pending
      items.push({
        date: u.date,
        kind: 'scheduled',
        title: u.title,
        ruleId: u.ruleId,
        debtId: null,
        type: u.type,
        direction: null,
        amountMinor: u.amountMinor,
        currency: u.currency,
      });
    }
  }
  const allDebts = await session.debts.list();
  // EP-038: a debt with a schedule shows its installments still due, in place of its due date.
  const schedules = await schedulesByDebt(deps, open, {
    debts: allDebts,
    settlements: await session.debts.listSettlements(),
  });
  const debtNames = new Map((await session.people.list()).map((p) => [p.id, p.name]));
  for (const d of allDebts) {
    const schedule = schedules.get(d.id);
    if (!schedule) continue;
    schedule.rows.forEach((row, n) => {
      const due = row.item.dueDate;
      if (row.remainingMinor <= 0 || row.status === 'closed' || due < first || due > end) return;
      items.push({
        date: due,
        kind: 'debt',
        title: (d.personId === null ? d.counterpartyName : debtNames.get(d.personId)) ?? '',
        ruleId: null,
        debtId: d.id,
        type: null,
        direction: d.direction,
        amountMinor: row.remainingMinor,
        currency: d.currency,
        installment: { itemId: row.item.id, sequence: n + 1, count: schedule.rows.length },
      });
    });
  }
  const debts = allDebts.filter(
    (d) =>
      d.status === 'posted' &&
      !schedules.has(d.id) &&
      d.dueDate !== null &&
      d.dueDate >= first &&
      d.dueDate <= end,
  );
  if (debts.length > 0) {
    const settlements = await session.debts.listSettlements();
    const people = debtNames;
    for (const d of debts) {
      const own = settlements.filter((s) => s.debtId === d.id);
      items.push({
        date: d.dueDate as LocalDate,
        kind: 'debt',
        title: (d.personId === null ? d.counterpartyName : people.get(d.personId)) ?? '',
        ruleId: null,
        debtId: d.id,
        type: null,
        direction: d.direction,
        amountMinor: outstandingOf(d, own),
        currency: d.currency,
      });
    }
  }
  const collator = new Intl.Collator(profile.locale);
  items.sort((a, b) =>
    a.date === b.date ? collator.compare(a.title, b.title) : a.date < b.date ? -1 : 1,
  );
  return {
    year: at.year,
    month: at.month,
    today,
    weekStart,
    weeks: calendarMonth(at.year, at.month, weekStart),
    items,
    hasPrevious: index > current - CALENDAR_MONTHS_BACK,
    hasNext: index < lastIndex,
  };
}
