// Savings goal use cases (EP-095, ADR-041): S28 and the Home Goals card. A goal only tracks:
// nothing here posts, and no figure here feeds a report, budget or ADR-024 savings figure.
import {
  LocalDateSchema,
  type CurrencyCode,
  type Goal,
  type GoalEntry,
  type GoalSource,
  type LocalDate,
  type Uuid,
  type Wallet,
} from '@expense-planner/contracts';
import {
  balanceFromDayTotals,
  goalProgress,
  monthlyNeed,
  setAsideTotal,
  walletsSaved,
  type GoalProgress,
  type MonthlyNeed,
  type WalletDayTotal,
} from '@expense-planner/domain';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import { amountText, parsePositiveAmount } from './transactions.ts';

const CHANGED = ['goals'] as const;

export type GoalField = 'name' | 'amount' | 'currency' | 'targetDate' | 'wallets';
export type GoalEntryField = 'amount' | 'date' | 'note';

export type GoalIssue =
  | GoalField
  /** D4: another active goal uses a chosen wallet. */
  | 'walletInUse'
  /** D3: a chosen wallet is in another currency. */
  | 'walletCurrency'
  /** A chosen wallet is gone. */
  | 'walletMissing'
  /** D5: more would be taken back than is set aside. */
  | 'belowZero'
  /** D2: currency and source are fixed once saved. */
  | 'fixed'
  | 'notManual'
  | 'completed'
  | 'conflict'
  | 'notFound'
  | 'upgradeRequired'
  | 'generic';

export class GoalError extends Error {
  constructor(
    readonly issue: GoalIssue,
    message: string,
  ) {
    super(message);
    this.name = 'GoalError';
  }
}

const RULES: ReadonlySet<string> = new Set([
  'walletInUse',
  'walletCurrency',
  'walletMissing',
  'belowZero',
  'fixed',
  'notManual',
  'completed',
]);

/** What a screen shows for an error from a goal use case. */
export function goalIssueOf(error: unknown): GoalIssue {
  if (error instanceof GoalError) return error.issue;
  if (typeof error !== 'object' || error === null) return 'generic';
  // A repository rule (GoalRuleError); application does not import data-access (ADR-014).
  const rule = 'rule' in error ? error.rule : null;
  if (typeof rule === 'string' && RULES.has(rule)) return rule as GoalIssue;
  const code = 'code' in error ? error.code : null;
  if (code === 'UPGRADE_REQUIRED') return 'upgradeRequired';
  if (code === 'VERSION_CONFLICT') return 'conflict';
  if (code === 'NOT_FOUND') return 'notFound';
  return 'generic';
}

export interface GoalForm {
  name: string;
  amount: string;
  currency: CurrencyCode | '';
  /** A local date, or '' for none. */
  targetDate: string;
  source: GoalSource;
  walletIds: Uuid[];
}

/** The first problem of a goal form, so the screen can focus its field. */
export function goalFormProblem(form: GoalForm): GoalField | null {
  const name = form.name.trim();
  if (name === '' || name.length > 80) return 'name';
  if (form.currency === '') return 'currency';
  if (parsePositiveAmount(form.amount, form.currency) === null) return 'amount';
  if (form.targetDate !== '' && !LocalDateSchema.safeParse(form.targetDate).success) {
    return 'targetDate';
  }
  if (form.source === 'wallets' && form.walletIds.length === 0) return 'wallets';
  return null;
}

/** One wallet a goal may link (D3, D4), with the goal already using it, if any. */
export interface GoalWalletChoice {
  wallet: Wallet;
  balanceMinor: number;
  /** Name of another active goal using this wallet; the picker leaves it out and says why. */
  usedBy: string | null;
}

export interface GoalEditor {
  goal: Goal | null;
  /** Currencies of wallets that are not deleted, base currency first. */
  currencies: CurrencyCode[];
  /** Active and archived wallets, not deleted, in every currency; the form keeps its own. */
  wallets: GoalWalletChoice[];
  form: GoalForm;
}

async function allWallets({ session }: Pick<OpenProfile, 'session'>) {
  const [listed, deleted, dayTotals] = await Promise.all([
    session.wallets.list({ includeArchived: true }),
    session.wallets.listDeleted(),
    session.wallets.dayTotals(),
  ]);
  const byId = new Map<Uuid, Wallet>();
  for (const wallet of [...listed, ...deleted]) byId.set(wallet.id, wallet);
  return { byId, dayTotals };
}

export async function openGoalEditor(open: OpenProfile, goalId: Uuid | null): Promise<GoalEditor> {
  const { session, profile } = open;
  const goal = goalId === null ? null : await session.goals.get(goalId);
  if (goalId !== null && !goal) throw new GoalError('notFound', 'no goal');
  const [{ byId, dayTotals }, goals] = await Promise.all([allWallets(open), session.goals.list()]);
  const live = [...byId.values()].filter((w) => w.deletedAt === null);
  const usedBy = new Map<Uuid, string>();
  for (const other of goals) {
    if (other.id === goalId || other.completedAt !== null) continue;
    for (const walletId of other.walletIds) usedBy.set(walletId, other.name);
  }
  return {
    goal,
    currencies: [...new Set([profile.baseCurrency, ...live.map((w) => w.currency)])],
    wallets: live
      .sort((a, b) => a.sortOrder - b.sortOrder || (a.id < b.id ? -1 : 1))
      .map((wallet) => ({
        wallet,
        balanceMinor: balanceFromDayTotals(dayTotals, wallet.id),
        usedBy: usedBy.get(wallet.id) ?? null,
      })),
    form: goal
      ? {
          name: goal.name,
          amount: amountText(goal.targetMinor, goal.currency),
          currency: goal.currency,
          targetDate: goal.targetDate ?? '',
          source: goal.source,
          walletIds: [...goal.walletIds],
        }
      : {
          name: '',
          amount: '',
          currency: profile.baseCurrency,
          targetDate: '',
          source: 'wallets',
          walletIds: [],
        },
  };
}

/** The wallets a goal form can offer for its currency: same currency only (D3). */
export function goalWalletOptions(
  editor: GoalEditor,
  currency: CurrencyCode | '',
): GoalWalletChoice[] {
  return editor.wallets.filter((c) => c.wallet.currency === currency);
}

/** Creates (with the form's id, so a repeated save creates one) or updates a goal. */
export async function saveGoal(
  deps: AppDeps,
  { session }: OpenProfile,
  target: { id: Uuid; version: number | null },
  form: GoalForm,
): Promise<Goal> {
  const problem = goalFormProblem(form);
  if (problem) throw new GoalError(problem, `invalid goal ${problem}`);
  const currency = form.currency as CurrencyCode;
  const input = {
    name: form.name.trim(),
    currency,
    targetMinor: parsePositiveAmount(form.amount, currency) as number,
    targetDate: form.targetDate === '' ? null : form.targetDate,
    source: form.source,
    walletIds: form.source === 'wallets' ? [...new Set(form.walletIds)] : [],
  };
  const goal =
    target.version === null
      ? await session.goals.create(target.id, input)
      : await session.goals.update(target.id, input, target.version);
  deps.events.emit(CHANGED);
  return goal;
}

type GoalRef = Pick<Goal, 'id' | 'version'>;

export async function completeGoal(deps: AppDeps, { session }: OpenProfile, goal: GoalRef) {
  const done = await session.goals.complete(goal.id, goal.version);
  deps.events.emit(CHANGED);
  return done;
}

export async function reopenGoal(deps: AppDeps, { session }: OpenProfile, goal: GoalRef) {
  const reopened = await session.goals.reopen(goal.id, goal.version);
  deps.events.emit(CHANGED);
  return reopened;
}

/** Deletes a goal and its entries; no balance changes (ADR-041). */
export async function deleteGoal(deps: AppDeps, { session }: OpenProfile, goal: GoalRef) {
  await session.goals.delete(goal.id, goal.version);
  deps.events.emit(CHANGED);
}

export interface GoalEntryForm {
  direction: 'add' | 'takeBack';
  amount: string;
  date: string;
  note: string;
}

export function goalEntryProblem(
  form: GoalEntryForm,
  currency: CurrencyCode,
): GoalEntryField | null {
  if (parsePositiveAmount(form.amount, currency) === null) return 'amount';
  if (!LocalDateSchema.safeParse(form.date).success) return 'date';
  if (form.note.trim().length > 200) return 'note';
  return null;
}

/** Records an amount set aside or taken back (D5). It moves no money. */
export async function addGoalEntry(
  deps: AppDeps,
  { session }: OpenProfile,
  goal: Pick<Goal, 'id' | 'currency'>,
  entryId: Uuid,
  form: GoalEntryForm,
): Promise<GoalEntry> {
  const problem = goalEntryProblem(form, goal.currency);
  if (problem) throw new GoalError(problem === 'date' ? 'targetDate' : 'amount', problem);
  const amount = parsePositiveAmount(form.amount, goal.currency) as number;
  const note = form.note.trim();
  const entry = await session.goals.addEntry(entryId, goal.id, {
    amountMinor: form.direction === 'add' ? amount : -amount,
    date: form.date,
    note: note === '' ? null : note,
  });
  deps.events.emit(CHANGED);
  return entry;
}

export async function deleteGoalEntry(
  deps: AppDeps,
  { session }: OpenProfile,
  entry: Pick<GoalEntry, 'id' | 'version'>,
) {
  await session.goals.deleteEntry(entry.id, entry.version);
  deps.events.emit(CHANGED);
}

/** A linked wallet as a goal shows it; a deleted one counts as zero (D8). */
export interface GoalWalletLine {
  walletId: Uuid;
  wallet: Wallet | null;
  balanceMinor: number;
  deleted: boolean;
}

export interface GoalSummary {
  goal: Goal;
  progress: GoalProgress;
  /** D6: what is still needed each month, against `today`. */
  need: MonthlyNeed;
  /** For a goal that follows wallets; empty when it is set aside by hand. */
  wallets: GoalWalletLine[];
}

function summaryOf(
  goal: Goal,
  byId: ReadonlyMap<Uuid, Wallet>,
  dayTotals: readonly WalletDayTotal[],
  entries: readonly GoalEntry[],
  today: LocalDate | null,
): GoalSummary {
  const wallets: GoalWalletLine[] =
    goal.source === 'wallets'
      ? goal.walletIds.map((walletId) => {
          const wallet = byId.get(walletId) ?? null;
          const deleted = wallet === null || wallet.deletedAt !== null;
          return {
            walletId,
            wallet,
            balanceMinor: deleted ? 0 : balanceFromDayTotals(dayTotals, walletId),
            deleted,
          };
        })
      : [];
  const saved =
    goal.source === 'wallets'
      ? walletsSaved(wallets.map((w) => w.balanceMinor))
      : setAsideTotal(entries.filter((e) => e.goalId === goal.id));
  const progress = goalProgress(saved, goal.targetMinor);
  const need: MonthlyNeed =
    today === null ? { kind: 'none' } : monthlyNeed(progress, today, goal.targetDate);
  return { goal, progress, need, wallets };
}

export interface GoalsView {
  active: GoalSummary[];
  /** Completed goals, latest completion first. */
  completed: GoalSummary[];
}

/** S28: every goal with its progress; without `today`, no monthly need is worked out. */
export async function goalsView(open: OpenProfile, today: LocalDate | null): Promise<GoalsView> {
  const { session } = open;
  const [goals, entries, { byId, dayTotals }] = await Promise.all([
    session.goals.list(),
    session.goals.listEntries(),
    allWallets(open),
  ]);
  const all = goals.map((g) => summaryOf(g, byId, dayTotals, entries, today));
  return {
    active: all.filter((s) => s.goal.completedAt === null),
    completed: all
      .filter((s) => s.goal.completedAt !== null)
      .sort((a, b) => ((a.goal.completedAt ?? '') < (b.goal.completedAt ?? '') ? 1 : -1)),
  };
}

export interface GoalDetail extends GoalSummary {
  /** Set-aside entries, newest first. */
  entries: GoalEntry[];
}

export async function goalDetail(
  open: OpenProfile,
  goalId: Uuid,
  today: LocalDate,
): Promise<GoalDetail> {
  const { session } = open;
  const goal = await session.goals.get(goalId);
  if (!goal) throw new GoalError('notFound', 'no goal');
  const [entries, { byId, dayTotals }] = await Promise.all([
    session.goals.entriesOf(goalId),
    allWallets(open),
  ]);
  return {
    ...summaryOf(goal, byId, dayTotals, entries, today),
    entries: [...entries].reverse(),
  };
}

/** Active goals with their progress, for the Home Goals card (D9). */
export async function activeGoalSummaries(
  open: Pick<OpenProfile, 'session'>,
): Promise<GoalSummary[]> {
  return (await goalsView(open as OpenProfile, null)).active;
}
