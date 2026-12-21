import { assetOfRule } from './assetLinks.ts';
import {
  FEES_CATEGORY_KEY,
  RecurringDefaultsSchema,
  RecurringScheduleSchema,
  currencyInfo,
  type Category,
  type LocalDate,
  type OccurrenceBlock,
  type PostingMode,
  type RecurringDefaults,
  type RecurringOccurrence,
  type RecurringRule,
  type RecurringRuleVersion,
  type RecurringSchedule,
  type ReminderDays,
  type TransferInput,
  type UtcTimestamp,
  type Uuid,
  type Wallet,
} from '@expense-planner/contracts';
import {
  DomainError,
  deriveTransferRate,
  dueDates,
  isCategoryArchived,
  localDateOf,
  nextScheduledDate,
  occurrenceIdOf,
  postingIdsOf,
  resumeInstantOf,
  resumeIsDue,
  scheduledInstant,
  versionOn,
  type ScanInput,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type { OccurrencePostingPort } from './ports.ts';

// Recurring transactions (S20, EP-018): use cases over rules, versions and occurrences
// (ADR-016, ADR-027). Screens come in EP-018 PR B; these take values already in minor units.

/** At most this many postings per rule in one catch-up; then the rule turns confirm-first. */
export const CATCH_UP_LIMIT = 50;

export type RecurringProblem =
  | 'title'
  | 'amount'
  | 'wallet'
  | 'destinationWallet'
  | 'destinationAmount'
  | 'category'
  | 'priority'
  | 'fee'
  | 'schedule'
  /** An edit applies from today or later ("future only", ADR-016). */
  | 'effectiveDate'
  /** A transfer between currencies is confirm-first only (ADR-016). */
  | 'automaticCrossCurrency'
  | 'notFound'
  | 'conflict'
  | 'notPending'
  /** A pending occurrence is confirmed once its date and time have come (D2). */
  | 'notDue'
  /** The action needs an active rule (or a paused one, to resume). */
  | 'notActive'
  /** The rule has no scheduled date left. */
  | 'completed'
  | 'upgradeRequired'
  // S20 form fields (EP-018 PR B).
  | 'note'
  | 'interval'
  | 'weekdays'
  | 'dayOfMonth'
  | 'month'
  | 'startDate'
  | 'time'
  | 'endDate'
  | 'endCount'
  /** Upcoming (EP-032): a custom range ends on or after its start, at most 366 days later. */
  | 'range'
  /** EP-033: a pause ends on a valid date after today (ADR-027). */
  | 'pauseUntil';

export class RecurringError extends Error {
  constructor(
    readonly problem: RecurringProblem,
    message: string,
  ) {
    super(message);
    this.name = 'RecurringError';
  }
}

const fail = (problem: RecurringProblem, message: string = problem): never => {
  throw new RecurringError(problem, message);
};

const codeOf = (error: unknown): unknown =>
  typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined;

async function guarded<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    const code = codeOf(error);
    if (code === 'VERSION_CONFLICT') fail('conflict', String(error));
    if (code === 'NOT_FOUND') fail('notFound', String(error));
    if (code === 'UPGRADE_REQUIRED') fail('upgradeRequired', String(error));
    throw error;
  }
}

/** What the user enters for a rule (S20 editor). */
export interface RecurringRuleDraft {
  title: string;
  postingMode: PostingMode;
  defaults: RecurringDefaults;
  /** `anchorDate` is the start date. */
  schedule: RecurringSchedule;
  sourceTemplateId?: Uuid | null;
  /** EP-033: days before each occurrence to remind; null for none (ADR-043). */
  reminderDaysBefore?: ReminderDays | null;
}

/** Wallets and categories, read once for checks and postings. */
interface Lookups {
  wallets: Map<Uuid, Wallet>;
  categories: Map<Uuid, Category>;
  feeCategoryId: Uuid | null;
}

async function lookups({ session }: OpenProfile): Promise<Lookups> {
  const wallets = await session.wallets.list({ includeArchived: true });
  const categories = await session.categories.list({ includeArchived: true });
  return {
    wallets: new Map(wallets.map((w) => [w.id, w])),
    categories: new Map(categories.map((c) => [c.id, c])),
    feeCategoryId: categories.find((c) => c.seedKey === FEES_CATEGORY_KEY)?.id ?? null,
  };
}

const activeWallet = (l: Lookups, id: Uuid | null) => {
  const wallet = id === null ? undefined : l.wallets.get(id);
  return wallet && wallet.archivedAt === null ? wallet : null;
};

function crossCurrency(defaults: RecurringDefaults, l: Lookups): boolean {
  if (defaults.type !== 'transfer') return false;
  const source = l.wallets.get(defaults.walletId);
  const destination = l.wallets.get(defaults.destinationWalletId as Uuid);
  return (
    source !== undefined && destination !== undefined && source.currency !== destination.currency
  );
}

/**
 * Why these values cannot post now (D3): a wallet that is archived or deleted, or a category that
 * is archived, deleted or of the wrong kind. Null when they can.
 */
function blockOf(defaults: RecurringDefaults, l: Lookups): OccurrenceBlock | null {
  if (!activeWallet(l, defaults.walletId)) return 'walletUnavailable';
  if (defaults.type === 'transfer') {
    if (!activeWallet(l, defaults.destinationWalletId)) return 'walletUnavailable';
    if (defaults.feeMinor !== null && l.feeCategoryId === null) return 'categoryUnavailable';
    return null;
  }
  const category = l.categories.get(defaults.categoryId as Uuid);
  if (
    !category ||
    category.kind !== defaults.type ||
    isCategoryArchived(category.id, l.categories)
  ) {
    return 'categoryUnavailable';
  }
  return null;
}

const FIELD_PROBLEMS: Record<string, RecurringProblem> = {
  amountMinor: 'amount',
  walletId: 'wallet',
  destinationWalletId: 'destinationWallet',
  destinationAmountMinor: 'destinationAmount',
  categoryId: 'category',
  priority: 'priority',
  feeMinor: 'fee',
  note: 'title',
};

/** Checks a draft against the stored wallets and categories; throws the first problem. */
function checkDraft(draft: RecurringRuleDraft, l: Lookups): RecurringRuleDraft {
  const title = draft.title.trim();
  if (title.length < 1 || title.length > 80) fail('title');
  const defaults = RecurringDefaultsSchema.safeParse(draft.defaults);
  if (!defaults.success) {
    const field = String(defaults.error.issues[0]?.path[0] ?? '');
    fail(FIELD_PROBLEMS[field] ?? 'amount', defaults.error.message);
  }
  if (!RecurringScheduleSchema.safeParse(draft.schedule).success) fail('schedule');
  const d = draft.defaults;
  if (!activeWallet(l, d.walletId)) fail('wallet');
  if (d.type === 'transfer') {
    if (!activeWallet(l, d.destinationWalletId) || d.destinationWalletId === d.walletId) {
      fail('destinationWallet');
    }
    // The arriving amount of a transfer between currencies is entered at confirmation.
    if (d.destinationAmountMinor !== null) fail('destinationAmount');
    if (crossCurrency(d, l) && draft.postingMode === 'automatic') fail('automaticCrossCurrency');
    if (d.feeMinor !== null && l.feeCategoryId === null) fail('fee');
  } else if (blockOf(d, l) !== null) {
    fail('category');
  }
  return { ...draft, title };
}

/** Creates a rule from a draft. Its zone is the profile's (ADR-005). Nothing posts yet. */
export async function createRecurringRule(
  deps: AppDeps,
  open: OpenProfile,
  draft: RecurringRuleDraft,
): Promise<RecurringRule> {
  const checked = checkDraft(draft, await lookups(open));
  const { rule } = await guarded(() =>
    open.session.recurring.createRule(
      {
        title: checked.title,
        postingMode: checked.postingMode,
        timeZone: open.profile.timeZone,
        sourceTemplateId: checked.sourceTemplateId ?? null,
        // Left out when not set, so a rule without a reminder is stored as before (ADR-018).
        ...(checked.reminderDaysBefore == null
          ? {}
          : { reminderDaysBefore: checked.reminderDaysBefore }),
      },
      {
        effectiveFrom: checked.schedule.anchorDate,
        defaults: checked.defaults,
        schedule: checked.schedule,
      },
    ),
  );
  deps.events.emit(['recurring']);
  return rule;
}

const sameSchedule = (a: RecurringSchedule, b: RecurringSchedule) =>
  JSON.stringify({ ...a, anchorDate: '' }) === JSON.stringify({ ...b, anchorDate: '' });

/**
 * Edits a rule from `fromDate` on (ADR-016): today or later. Earlier occurrences, and everything
 * already posted, stay as they were. A changed schedule counts from `fromDate` (D5); an unchanged
 * one keeps its start.
 */
export async function editRecurringRule(
  deps: AppDeps,
  open: OpenProfile,
  ruleId: Uuid,
  expectedVersion: number,
  draft: Omit<RecurringRuleDraft, 'sourceTemplateId'>,
  fromDate: LocalDate,
): Promise<RecurringRule> {
  const { rule, versions } = await ruleWithVersions(open, ruleId);
  if (fromDate < localDateOf(deps.clock.now(), rule.timeZone)) fail('effectiveDate');
  const current = versionOn(versions, fromDate) ?? (versions[0] as RecurringRuleVersion);
  const anchorDate = sameSchedule(current.schedule, draft.schedule)
    ? current.schedule.anchorDate
    : draft.schedule.anchorDate > fromDate
      ? draft.schedule.anchorDate
      : fromDate;
  const checked = checkDraft(
    { ...draft, schedule: { ...draft.schedule, anchorDate } },
    await lookups(open),
  );
  // A save that changes only the title, mode or reminder adds no version (EP-033).
  const unchanged =
    JSON.stringify(current.defaults) === JSON.stringify(checked.defaults) &&
    JSON.stringify(current.schedule) === JSON.stringify(checked.schedule);
  const reminder =
    draft.reminderDaysBefore === undefined ||
    (draft.reminderDaysBefore ?? null) === (rule.reminderDaysBefore ?? null)
      ? {}
      : { reminderDaysBefore: draft.reminderDaysBefore };
  const next = await guarded(() =>
    open.session.recurring.updateRule(
      ruleId,
      expectedVersion,
      { title: checked.title, postingMode: checked.postingMode, ...reminder },
      unchanged
        ? {}
        : {
            version: {
              effectiveFrom: fromDate,
              defaults: checked.defaults,
              schedule: checked.schedule,
            },
          },
    ),
  );
  deps.events.emit(['recurring']);
  return next;
}

async function ruleWithVersions(
  { session }: OpenProfile,
  ruleId: Uuid,
): Promise<{ rule: RecurringRule; versions: RecurringRuleVersion[] }> {
  const rule = await session.recurring.getRule(ruleId);
  if (!rule) return fail('notFound', `recurring rule ${ruleId} not found`);
  const versions = await session.recurring.listVersions(ruleId);
  if (versions.length === 0) return fail('notFound', `recurring rule ${ruleId} has no version`);
  return { rule, versions };
}

async function scanInput(
  { session }: OpenProfile,
  rule: RecurringRule,
  versions: RecurringRuleVersion[],
): Promise<ScanInput> {
  const withCount = versions.some((v) => v.schedule.end.kind === 'count');
  const { last, count } = await session.recurring.latestOf(rule.id, { withCount });
  return { rule, versions, lastDate: last?.scheduledDate ?? null, existingCount: count };
}

/** The ledger payload an occurrence posts: the version's values on the scheduled date. */
export interface OccurrenceValues extends RecurringDefaults {
  occurredAt: UtcTimestamp;
}

function defaultsOf(values: OccurrenceValues): RecurringDefaults {
  return {
    type: values.type,
    amountMinor: values.amountMinor,
    walletId: values.walletId,
    destinationWalletId: values.destinationWalletId,
    destinationAmountMinor: values.destinationAmountMinor,
    categoryId: values.categoryId,
    priority: values.priority,
    note: values.note,
    excludeFromBalance: values.excludeFromBalance,
    feeMinor: values.feeMinor,
  };
}

function postingOf(
  rule: RecurringRule,
  occurrence: { id: Uuid; scheduledDate: LocalDate },
  values: OccurrenceValues,
  l: Lookups,
): OccurrencePostingPort {
  const ids = postingIdsOf(occurrence.id);
  const when = {
    occurredAt: values.occurredAt,
    occurredTz: rule.timeZone,
    occurredLocalDate: localDateOf(values.occurredAt, rule.timeZone),
  };
  if (values.type === 'transfer') {
    const source = l.wallets.get(values.walletId) as Wallet;
    const destination = l.wallets.get(values.destinationWalletId as Uuid) as Wallet;
    let destinationAmountMinor = values.amountMinor;
    let rate: TransferInput['rate'] = null;
    if (source.currency !== destination.currency) {
      destinationAmountMinor = values.destinationAmountMinor ?? fail('destinationAmount');
      try {
        rate = deriveTransferRate(
          { currency: source.currency, amountMinor: values.amountMinor },
          { currency: destination.currency, amountMinor: destinationAmountMinor },
          {
            source: currencyInfo(source.currency).exponent,
            destination: currencyInfo(destination.currency).exponent,
          },
        );
      } catch (error) {
        if (error instanceof DomainError) fail('destinationAmount');
        throw error;
      }
    }
    return {
      type: 'transfer.record',
      payload: {
        transferId: ids.transferId,
        sourceWalletId: source.id,
        destinationWalletId: destination.id,
        sourceAmountMinor: values.amountMinor,
        destinationAmountMinor,
        rate,
        note: values.note,
        fee:
          values.feeMinor === null
            ? null
            : {
                transactionId: ids.feeId,
                amountMinor: values.feeMinor,
                categoryId: l.feeCategoryId ?? fail('fee'),
              },
        ...when,
      },
    };
  }
  return {
    type: 'transaction.record',
    payload: {
      transactionId: ids.transactionId,
      kind: values.type,
      walletId: values.walletId,
      categoryId: values.categoryId,
      amountMinor: values.amountMinor,
      note: values.note,
      priority: values.type === 'expense' ? values.priority : null,
      affectsBalance: !values.excludeFromBalance,
      inReports: true,
      origin: 'recurring',
      ...when,
    },
  };
}

export interface CatchUpRuleResult {
  ruleId: Uuid;
  title: string;
  posted: number;
  /** Pending occurrences this catch-up created. */
  pending: number;
  /** The rule reached the limit of 50 and became confirm-first. */
  switchedToConfirm: boolean;
}

export interface CatchUpSummary {
  rules: CatchUpRuleResult[];
  posted: number;
  pending: number;
}

/**
 * Creates every due occurrence of one rule (ADR-016). Automatic rules post each on its own date,
 * at most 50 in one run; after that the rule turns confirm-first and the rest wait. An automatic
 * occurrence that cannot post waits with its reason (D3). Idempotent: dates that already have an
 * occurrence are never created again.
 */
async function catchUpRule(
  open: OpenProfile,
  start: RecurringRule,
  versions: RecurringRuleVersion[],
  l: Lookups,
  now: UtcTimestamp,
): Promise<CatchUpRuleResult> {
  const { recurring } = open.session;
  let rule = start;
  const result: CatchUpRuleResult = {
    ruleId: rule.id,
    title: rule.title,
    posted: 0,
    pending: 0,
    switchedToConfirm: false,
  };
  const ruleAsset = await assetOfRule(open, rule.id);
  for (const { date, version } of dueDates(await scanInput(open, rule, versions), now)) {
    const occurrence = {
      id: occurrenceIdOf(rule.id, date),
      ruleId: rule.id,
      scheduledDate: date,
      versionId: version.id,
    };
    if (rule.postingMode === 'automatic' && result.posted >= CATCH_UP_LIMIT) {
      rule = await switchToConfirm(open, rule, now);
      result.switchedToConfirm = true;
    }
    let blockedReason: OccurrenceBlock | null = null;
    if (rule.postingMode === 'automatic' && !crossCurrency(version.defaults, l)) {
      blockedReason = blockOf(version.defaults, l);
      if (blockedReason === null) {
        const values = {
          ...version.defaults,
          occurredAt: scheduledInstant(date, version.schedule, rule.timeZone),
        };
        try {
          const posted = await recurring.post(occurrence, postingOf(rule, occurrence, values, l));
          await linkToRuleAsset(open, ruleAsset, posted);
          result.posted += 1;
          continue;
        } catch (error) {
          const code = codeOf(error);
          if (code !== 'VALIDATION_ERROR' && code !== 'NOT_FOUND') throw error;
          blockedReason = 'rejected';
        }
      }
    }
    const { created } = await recurring.addOccurrence({
      ...occurrence,
      status: 'pending',
      blockedReason,
    });
    if (created) result.pending += 1;
  }
  return result;
}

/**
 * ADR-029: an income or expense a rule generates is linked to the rule's asset, dated with the
 * transaction so it does not show Edited. The link's id comes from what it connects, so two
 * devices generating the same occurrence make the same link. A separate write after the posting:
 * if it fails, the transaction stays posted without the link (as with a person, EP-016).
 */
async function linkToRuleAsset(
  open: OpenProfile,
  assetId: Uuid | null,
  posted: RecurringOccurrence,
): Promise<void> {
  if (assetId === null || posted.transactionId === null) return;
  try {
    const t = await open.session.transactions.get(posted.transactionId);
    if (!t || (t.kind !== 'income' && t.kind !== 'expense')) return;
    const asset = await open.session.assets.get(assetId);
    if (!asset || asset.status === 'void' || asset.deletedAt !== null) return;
    const existing = await open.session.links.listBySource(t.id);
    if (existing.some((l) => l.linkType === 'forAsset' && l.targetId === assetId)) return;
    await open.session.links.link(
      {
        sourceType: 'transaction',
        sourceId: t.id,
        linkType: 'forAsset',
        targetType: 'asset',
        targetId: assetId,
        shareBp: null,
        shareMinor: null,
      },
      { at: t.createdAt },
    );
  } catch {
    // The posting stands; the link can be set on S04.
  }
}

/** Turns a rule confirm-first after the catch-up limit; another tab may have done it already. */
async function switchToConfirm(
  { session }: OpenProfile,
  rule: RecurringRule,
  now: UtcTimestamp,
): Promise<RecurringRule> {
  const change = { postingMode: 'confirm' as const, autoSwitchedAt: now };
  try {
    return await session.recurring.updateRule(rule.id, rule.version, change);
  } catch (error) {
    if (codeOf(error) !== 'VERSION_CONFLICT') throw error;
    const fresh = await session.recurring.getRule(rule.id);
    if (!fresh) throw error;
    if (fresh.postingMode === 'confirm') return fresh;
    return session.recurring.updateRule(fresh.id, fresh.version, change);
  }
}

/**
 * Catches up every active rule (ADR-016): run when the app opens, returns to the foreground and
 * on a timer while open (D8). Safe to run any number of times, in several tabs at once.
 */
export async function catchUpRecurring(deps: AppDeps, open: OpenProfile): Promise<CatchUpSummary> {
  const now = deps.clock.now();
  const all = await open.session.recurring.listRules();
  const resumed = await resumeDue(open, all, now);
  if (resumed > 0) deps.events.emit(['recurring']);
  const rules = (resumed > 0 ? await open.session.recurring.listRules() : all).filter(
    (r) => r.status === 'active',
  );
  const summary: CatchUpSummary = { rules: [], posted: 0, pending: 0 };
  if (rules.length === 0) return summary;
  const versions = await open.session.recurring.allVersions();
  const l = await lookups(open);
  for (const rule of rules) {
    const own = versions.get(rule.id) ?? [];
    if (own.length === 0) continue;
    const result = await guarded(() => catchUpRule(open, rule, own, l, now));
    if (result.posted + result.pending === 0 && !result.switchedToConfirm) continue;
    summary.rules.push(result);
    summary.posted += result.posted;
    summary.pending += result.pending;
  }
  if (summary.posted > 0) deps.events.emit(['transactions', 'ledger', 'recurring']);
  else if (summary.rules.length > 0) deps.events.emit(['recurring']);
  return summary;
}

/**
 * Resumes each paused rule whose date to resume has come (ADR-027, EP-033). The values come only
 * from the rule and its date, so another device or tab resuming it makes the same change; a
 * version conflict means it was resumed already.
 */
async function resumeDue(
  { session }: OpenProfile,
  rules: readonly RecurringRule[],
  now: UtcTimestamp,
): Promise<number> {
  let resumed = 0;
  for (const rule of rules) {
    if (!resumeIsDue(rule, now)) continue;
    try {
      await session.recurring.updateRule(rule.id, rule.version, {
        status: 'active',
        pausedAt: null,
        pausedUntil: null,
        resumedAt: resumeInstantOf(rule.pausedUntil as LocalDate, rule.timeZone),
      });
      resumed += 1;
    } catch (error) {
      if (codeOf(error) !== 'VERSION_CONFLICT') throw error;
    }
  }
  return resumed;
}

/** Catches up one rule before an action that depends on what it already generated. */
async function catchUpOne(deps: AppDeps, open: OpenProfile, ruleId: Uuid) {
  const { rule, versions } = await ruleWithVersions(open, ruleId);
  if (rule.status !== 'active') return { rule, versions };
  const result = await guarded(async () =>
    catchUpRule(open, rule, versions, await lookups(open), deps.clock.now()),
  );
  if (result.posted > 0) deps.events.emit(['transactions', 'ledger']);
  return ruleWithVersions(open, ruleId);
}

/**
 * Pauses a rule after catching it up: dates that pass while paused are never generated. With
 * `until`, a local date after today, it resumes by itself on that date (ADR-027, EP-033).
 */
export async function pauseRecurringRule(
  deps: AppDeps,
  open: OpenProfile,
  ruleId: Uuid,
  until: LocalDate | null = null,
): Promise<RecurringRule> {
  const { rule } = await catchUpOne(deps, open, ruleId);
  if (rule.status !== 'active') fail('notActive');
  const now = deps.clock.now();
  if (until !== null && !(isLocalDate(until) && until > localDateOf(now, rule.timeZone))) {
    fail('pauseUntil');
  }
  const next = await guarded(() =>
    open.session.recurring.updateRule(rule.id, rule.version, {
      status: 'paused',
      pausedAt: now,
      ...(until === null ? {} : { pausedUntil: until }),
    }),
  );
  deps.events.emit(['recurring']);
  return next;
}

function isLocalDate(text: string): boolean {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return false;
  const [y, m, d] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

/** Resumes a paused rule from its next scheduled date after now (ADR-016). */
export async function resumeRecurringRule(
  deps: AppDeps,
  open: OpenProfile,
  ruleId: Uuid,
  expectedVersion: number,
): Promise<RecurringRule> {
  const { rule } = await ruleWithVersions(open, ruleId);
  if (rule.status !== 'paused') fail('notActive');
  const next = await guarded(() =>
    open.session.recurring.updateRule(rule.id, expectedVersion, {
      status: 'active',
      pausedAt: null,
      pausedUntil: null,
      resumedAt: deps.clock.now(),
    }),
  );
  deps.events.emit(['recurring']);
  return next;
}

/** Stops a rule for good. Pending occurrences are cancelled; posted transactions stay (D4). */
export async function stopRecurringRule(
  deps: AppDeps,
  open: OpenProfile,
  ruleId: Uuid,
  expectedVersion: number,
): Promise<RecurringRule> {
  const { rule } = await ruleWithVersions(open, ruleId);
  if (rule.status === 'stopped') fail('notActive');
  const next = await guarded(() =>
    open.session.recurring.updateRule(
      rule.id,
      expectedVersion,
      { status: 'stopped', pausedAt: null },
      { cancelPending: true },
    ),
  );
  deps.events.emit(['recurring']);
  return next;
}

/** Deletes a rule definition, after the screen's confirmation. Posted transactions stay (D4). */
export async function deleteRecurringRule(
  deps: AppDeps,
  open: OpenProfile,
  ruleId: Uuid,
  expectedVersion: number,
): Promise<void> {
  await ruleWithVersions(open, ruleId);
  await guarded(() =>
    open.session.recurring.updateRule(
      ruleId,
      expectedVersion,
      { deletedAt: deps.clock.now() },
      { cancelPending: true },
    ),
  );
  deps.events.emit(['recurring']);
}

/** A new rule with the same title, mode and current values, starting today or at its own start. */
export async function duplicateRecurringRule(
  deps: AppDeps,
  open: OpenProfile,
  ruleId: Uuid,
): Promise<RecurringRule> {
  const { rule, versions } = await ruleWithVersions(open, ruleId);
  const today = localDateOf(deps.clock.now(), rule.timeZone);
  const latest = versions.at(-1) as RecurringRuleVersion;
  const anchorDate = latest.schedule.anchorDate > today ? latest.schedule.anchorDate : today;
  return createRecurringRule(deps, open, {
    title: rule.title,
    postingMode: rule.postingMode,
    defaults: latest.defaults,
    schedule: { ...latest.schedule, anchorDate },
    sourceTemplateId: rule.sourceTemplateId,
    reminderDaysBefore: rule.reminderDaysBefore ?? null,
  });
}

async function holdNext(
  deps: AppDeps,
  open: OpenProfile,
  ruleId: Uuid,
  status: 'pending' | 'skipped',
): Promise<RecurringOccurrence> {
  const { rule, versions } = await catchUpOne(deps, open, ruleId);
  if (rule.status !== 'active') fail('notActive');
  const next = nextScheduledDate(await scanInput(open, rule, versions), deps.clock.now());
  if (!next) return fail('completed');
  const { occurrence } = await guarded(() =>
    open.session.recurring.addOccurrence({
      id: occurrenceIdOf(rule.id, next.date),
      ruleId: rule.id,
      scheduledDate: next.date,
      status,
      versionId: next.version.id,
      blockedReason: null,
    }),
  );
  deps.events.emit(['recurring']);
  return occurrence;
}

/** Skips the rule's next scheduled date before it comes (S20 "Skip next"). */
export function skipNextOccurrence(deps: AppDeps, open: OpenProfile, ruleId: Uuid) {
  return holdNext(deps, open, ruleId, 'skipped');
}

/**
 * The blueprint's "edit next occurrence": the next date is created now as pending, so it waits for
 * confirmation, where it can be edited, even on an automatic rule.
 */
export function holdNextOccurrence(deps: AppDeps, open: OpenProfile, ruleId: Uuid) {
  return holdNext(deps, open, ruleId, 'pending');
}

async function pendingWithRule(open: OpenProfile, occurrenceId: Uuid) {
  const occurrence = await open.session.recurring.getOccurrence(occurrenceId);
  if (!occurrence) return fail('notFound', `occurrence ${occurrenceId} not found`);
  if (occurrence.status !== 'pending') fail('notPending', `occurrence is ${occurrence.status}`);
  const { rule, versions } = await ruleWithVersions(open, occurrence.ruleId);
  const version =
    versionOn(versions, occurrence.scheduledDate) ?? (versions[0] as RecurringRuleVersion);
  return { occurrence, rule, version };
}

/**
 * The values a pending occurrence would post, from the version in force on its date. A cross-
 * currency transfer has no arriving amount yet; it is entered at confirmation.
 */
export async function occurrenceValues(
  open: OpenProfile,
  occurrenceId: Uuid,
): Promise<{ occurrence: RecurringOccurrence; rule: RecurringRule; values: OccurrenceValues }> {
  const { occurrence, rule, version } = await pendingWithRule(open, occurrenceId);
  return {
    occurrence,
    rule,
    values: {
      ...version.defaults,
      occurredAt: scheduledInstant(occurrence.scheduledDate, version.schedule, rule.timeZone),
    },
  };
}

/**
 * Confirms a pending occurrence, with the user's changes if any (ADR-016). It posts with the ids
 * derived from the occurrence (ADR-027), so a retry or another tab posts nothing more.
 */
export async function confirmOccurrence(
  deps: AppDeps,
  open: OpenProfile,
  occurrenceId: Uuid,
  changes: Partial<OccurrenceValues> = {},
): Promise<RecurringOccurrence> {
  const { occurrence, rule, values } = await occurrenceValues(open, occurrenceId);
  if (values.occurredAt > deps.clock.now()) fail('notDue');
  const merged: OccurrenceValues = { ...values, ...changes, type: values.type };
  const l = await lookups(open);
  const checked = RecurringDefaultsSchema.safeParse(defaultsOf(merged));
  if (!checked.success) {
    const field = String(checked.error.issues[0]?.path[0] ?? '');
    fail(FIELD_PROBLEMS[field] ?? 'amount', checked.error.message);
  }
  const block = blockOf(merged, l);
  if (block === 'walletUnavailable') {
    fail(activeWallet(l, merged.walletId) ? 'destinationWallet' : 'wallet');
  }
  if (block === 'categoryUnavailable') fail(merged.type === 'transfer' ? 'fee' : 'category');
  if (merged.type === 'transfer' && merged.destinationWalletId === merged.walletId) {
    fail('destinationWallet');
  }
  const posting = postingOf(rule, occurrence, merged, l);
  const posted = await guarded(() =>
    open.session.recurring.post(
      {
        id: occurrence.id,
        ruleId: occurrence.ruleId,
        scheduledDate: occurrence.scheduledDate,
        versionId: occurrence.versionId,
      },
      posting,
    ),
  );
  await linkToRuleAsset(open, await assetOfRule(open, rule.id), posted);
  deps.events.emit(['transactions', 'ledger', 'recurring', 'assets']);
  return posted;
}

/** Skips a pending occurrence; it is never generated again. */
export async function skipOccurrence(
  deps: AppDeps,
  open: OpenProfile,
  occurrenceId: Uuid,
): Promise<RecurringOccurrence> {
  const { occurrence } = await pendingWithRule(open, occurrenceId);
  const skipped = await guarded(() =>
    open.session.recurring.skip(occurrence.id, occurrence.version),
  );
  deps.events.emit(['recurring']);
  return skipped;
}

/** S20 status: Completed is derived, Cancelled is a stopped rule (F-04.07). */
export type RuleDisplayStatus = 'active' | 'paused' | 'completed' | 'cancelled';

export interface RecurringRuleSummary {
  rule: RecurringRule;
  /** The version in force today, or the first one if the rule starts later. */
  version: RecurringRuleVersion;
  status: RuleDisplayStatus;
  next: LocalDate | null;
  /** Latest scheduled date already generated (posted, pending or skipped). */
  last: LocalDate | null;
  /** Occurrences left for a count end; null otherwise. */
  remaining: number | null;
  pending: number;
}

/** S20 list rows, in creation order (the screen sorts and filters). */
export async function recurringRuleSummaries(
  deps: AppDeps,
  open: OpenProfile,
): Promise<RecurringRuleSummary[]> {
  const now = deps.clock.now();
  const { recurring } = open.session;
  const rules = await recurring.listRules();
  const versions = await recurring.allVersions();
  const pending = await recurring.occurrencesIn('pending');
  const summaries: RecurringRuleSummary[] = [];
  for (const rule of rules) {
    const own = versions.get(rule.id) ?? [];
    if (own.length === 0) continue;
    const input = await scanInput(open, rule, own);
    const today = localDateOf(now, rule.timeZone);
    const version = versionOn(own, today) ?? (own[0] as RecurringRuleVersion);
    const next = rule.status === 'stopped' ? null : nextScheduledDate(input, now);
    // A count end needs the real count even when the scan did not ask for it.
    const end = version.schedule.end;
    const count =
      end.kind === 'count' ? (await recurring.occurrencesOf(rule.id)).length : input.existingCount;
    summaries.push({
      rule,
      version,
      status:
        rule.status === 'stopped'
          ? 'cancelled'
          : next === null && dueDates(input, now).length === 0
            ? 'completed'
            : rule.status,
      next: next?.date ?? null,
      last: input.lastDate,
      remaining: end.kind === 'count' ? Math.max(0, end.count - count) : null,
      pending: pending.filter((o) => o.ruleId === rule.id).length,
    });
  }
  return summaries;
}
