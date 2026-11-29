import {
  RECURRING_SCHEMA_VERSION,
  type LocalDate,
  type OccurrenceBlock,
  type OccurrenceStatus,
  type RecurringDefaults,
  type RecurringOccurrence,
  type RecurringRule,
  type RecurringRuleVersion,
  type RecurringSchedule,
  type TransactionInput,
  type TransferInput,
  type Uuid,
} from '@expense-planner/contracts';
import { entryIdsOf, postingIdsOf } from '@expense-planner/domain';
import { commitOnce, type LedgerStore } from '../ledgerStore.ts';
import { StoreError, readAll, type LocalStore, type StoreTx } from '../store.ts';
import type { RepositoryContext } from './context.ts';

/** Rule fields the user sets (S20); the rest is kept by the repository. */
export type RecurringRuleInput = Pick<
  RecurringRule,
  'title' | 'postingMode' | 'timeZone' | 'sourceTemplateId'
> &
  Partial<Pick<RecurringRule, 'reminderDaysBefore'>>;

export interface RecurringVersionInput {
  effectiveFrom: LocalDate;
  defaults: RecurringDefaults;
  schedule: RecurringSchedule;
}

export interface NewOccurrence {
  id: Uuid;
  ruleId: Uuid;
  scheduledDate: LocalDate;
  status: Exclude<OccurrenceStatus, 'posted' | 'cancelled'>;
  versionId: Uuid | null;
  blockedReason: OccurrenceBlock | null;
}

export type OccurrencePosting =
  | { type: 'transaction.record'; payload: TransactionInput }
  | { type: 'transfer.record'; payload: TransferInput };

type RuleChange = Partial<
  Pick<
    RecurringRule,
    | 'title'
    | 'postingMode'
    | 'status'
    | 'pausedAt'
    | 'resumedAt'
    | 'autoSwitchedAt'
    | 'deletedAt'
    | 'pausedUntil'
    | 'reminderDaysBefore'
  >
>;

/**
 * Recurring rules, their versions and their occurrences (S20, ADR-016). Nothing here posts by
 * itself: `post` records an occurrence's transaction or transfer through the ledger, with the ids
 * derived from the occurrence (ADR-027), and marks the occurrence posted in the same transaction.
 */
export class RecurringRepository {
  constructor(
    private readonly store: LocalStore,
    private readonly ledger: LedgerStore,
    private readonly ctx: RepositoryContext,
  ) {}

  /** Live rules, in creation order. */
  listRules(): Promise<RecurringRule[]> {
    return this.store.transaction(async (tx) =>
      (await readAll(tx, 'recurring_rules', this.ctx.ownerId)).filter((r) => r.deletedAt === null),
    );
  }

  async getRule(id: Uuid): Promise<RecurringRule | null> {
    const found = await this.store.transaction((tx) => tx.get('recurring_rules', id));
    return found && found.deletedAt === null ? found : null;
  }

  /** A rule's versions, oldest effective date first. */
  listVersions(ruleId: Uuid): Promise<RecurringRuleVersion[]> {
    return this.store.transaction(async (tx) => this.versionsIn(tx, ruleId));
  }

  /** Versions of every live rule, by rule id, for one consistent read. */
  allVersions(): Promise<Map<Uuid, RecurringRuleVersion[]>> {
    return this.store.transaction(async (tx) => {
      const byRule = new Map<Uuid, RecurringRuleVersion[]>();
      for (const v of await readAll(tx, 'recurring_rule_versions', this.ctx.ownerId)) {
        if (v.deletedAt !== null) continue;
        byRule.set(v.ruleId, [...(byRule.get(v.ruleId) ?? []), v]);
      }
      for (const list of byRule.values()) list.sort(byEffectiveDate);
      return byRule;
    });
  }

  /** Creates a rule with its first version, in one transaction. */
  createRule(
    input: RecurringRuleInput,
    first: RecurringVersionInput,
  ): Promise<{ rule: RecurringRule; version: RecurringRuleVersion }> {
    return this.store.transaction(async (tx) => {
      const rule: RecurringRule = {
        ...this.fresh(),
        ...input,
        title: input.title.trim(),
        status: 'active',
        pausedAt: null,
        resumedAt: null,
        autoSwitchedAt: null,
      };
      await tx.put('recurring_rules', rule, null);
      const version = await this.writeVersion(tx, rule.id, first);
      return { rule, version };
    });
  }

  /**
   * Changes a rule. With `version`, also adds or replaces that version (an edit from a date). With
   * `cancelPending`, its pending occurrences are cancelled (stop and delete, DECISIONS.md EP-018
   * D4); posted ones are never touched. All in one transaction.
   */
  updateRule(
    id: Uuid,
    expectedVersion: number,
    change: RuleChange,
    {
      cancelPending = false,
      version,
    }: { cancelPending?: boolean; version?: RecurringVersionInput } = {},
  ): Promise<RecurringRule> {
    return this.store.transaction(async (tx) => {
      const rule = await this.existingRule(tx, id);
      const next: RecurringRule = {
        ...this.touched(rule),
        ...change,
        ...(change.title === undefined ? {} : { title: change.title.trim() }),
      };
      await tx.put('recurring_rules', next, expectedVersion);
      if (version) await this.writeVersion(tx, id, version);
      if (cancelPending) {
        const pending = (
          await tx.listOccurrences({ ownerId: this.ctx.ownerId, ruleId: id })
        ).filter((o) => o.status === 'pending');
        for (const o of pending) {
          await tx.put(
            'recurring_occurrences',
            { ...this.touched(o), status: 'cancelled', blockedReason: null },
            o.version,
          );
        }
      }
      return next;
    });
  }

  /**
   * Adds the version that applies from `effectiveFrom`, or replaces the one already starting that
   * day. Earlier versions, and everything already posted, stay as they are (ADR-016).
   */
  putVersion(ruleId: Uuid, input: RecurringVersionInput): Promise<RecurringRuleVersion> {
    return this.store.transaction(async (tx) => {
      await this.existingRule(tx, ruleId);
      return this.writeVersion(tx, ruleId, input);
    });
  }

  getOccurrence(id: Uuid): Promise<RecurringOccurrence | null> {
    return this.store.transaction((tx) => tx.get('recurring_occurrences', id));
  }

  /** A rule's occurrences in scheduled date order. */
  occurrencesOf(ruleId: Uuid): Promise<RecurringOccurrence[]> {
    return this.store.transaction((tx) =>
      tx.listOccurrences({ ownerId: this.ctx.ownerId, ruleId }),
    );
  }

  /** The owner's occurrences in one status, in scheduled date order. */
  occurrencesIn(status: OccurrenceStatus): Promise<RecurringOccurrence[]> {
    return this.store.transaction((tx) =>
      tx.listOccurrences({ ownerId: this.ctx.ownerId, status }),
    );
  }

  /** The rule's occurrence with the latest scheduled date, and how many it has. */
  latestOf(ruleId: Uuid, { withCount }: { withCount: boolean }) {
    return this.store.transaction(async (tx) => {
      const last = await tx.lastOccurrence({ ownerId: this.ctx.ownerId, ruleId });
      const count = withCount
        ? (await tx.listOccurrences({ ownerId: this.ctx.ownerId, ruleId })).length
        : 0;
      return { last, count };
    });
  }

  /**
   * Creates an occurrence unless one with its id already exists, which is returned instead: two
   * tabs or devices generating the same date produce one record (ADR-016).
   */
  addOccurrence(
    input: NewOccurrence,
  ): Promise<{ occurrence: RecurringOccurrence; created: boolean }> {
    return this.store.transaction(async (tx) => {
      const existing = await tx.get('recurring_occurrences', input.id);
      if (existing) return { occurrence: existing, created: false };
      const occurrence: RecurringOccurrence = {
        ...this.fresh(),
        ...input,
        transactionId: null,
        transferId: null,
      };
      await tx.put('recurring_occurrences', occurrence, null);
      return { occurrence, created: true };
    });
  }

  /** Marks a pending occurrence skipped. */
  skip(id: Uuid, expectedVersion: number): Promise<RecurringOccurrence> {
    return this.store.transaction(async (tx) => {
      const o = await tx.get('recurring_occurrences', id);
      if (!o) throw new StoreError('NOT_FOUND', `occurrence ${id} not found`);
      if (o.status !== 'pending') {
        throw new StoreError('VALIDATION_ERROR', `occurrence ${id} is ${o.status}`);
      }
      const next: RecurringOccurrence = {
        ...this.touched(o),
        status: 'skipped',
        blockedReason: null,
      };
      await tx.put('recurring_occurrences', next, expectedVersion);
      return next;
    });
  }

  /**
   * Posts an occurrence's transaction or transfer and marks the occurrence posted, in one
   * transaction. The idempotency key and ledger entry ids are derived from the occurrence
   * (ADR-027), so a retry, another tab or a crash before the end never posts twice. An occurrence
   * that was skipped or cancelled is not posted.
   */
  async post(
    occurrence: Omit<NewOccurrence, 'status' | 'blockedReason'>,
    posting: OccurrencePosting,
  ): Promise<RecurringOccurrence> {
    const ids = postingIdsOf(occurrence.id);
    const posted = {
      transactionId: posting.type === 'transaction.record' ? posting.payload.transactionId : null,
      transferId: posting.type === 'transfer.record' ? posting.payload.transferId : null,
    };
    let result: RecurringOccurrence | null = null;
    await commitOnce(
      this.ledger,
      {
        ...posting,
        idempotencyKey: ids.idempotencyKey,
        actorId: this.ctx.ownerId,
        deviceId: this.ctx.deviceId,
        issuedAt: this.ctx.now(),
      },
      {
        ids: entryIdsOf(occurrence.id),
        alongside: async (tx) => {
          const existing = await tx.get('recurring_occurrences', occurrence.id);
          if (existing?.status === 'posted') {
            result = existing;
            return;
          }
          if (existing && existing.status !== 'pending') {
            throw new StoreError(
              'VALIDATION_ERROR',
              `occurrence ${occurrence.id} is ${existing.status}`,
            );
          }
          const next: RecurringOccurrence = existing
            ? {
                ...this.touched(existing),
                ...posted,
                status: 'posted',
                versionId: occurrence.versionId,
                blockedReason: null,
              }
            : {
                ...this.fresh(),
                ...occurrence,
                ...posted,
                status: 'posted',
                blockedReason: null,
              };
          await tx.put('recurring_occurrences', next, existing ? existing.version : null);
          result = next;
        },
      },
    );
    if (!result) throw new Error('occurrence was not saved with its posting');
    return result;
  }

  private async writeVersion(
    tx: StoreTx,
    ruleId: Uuid,
    input: RecurringVersionInput,
  ): Promise<RecurringRuleVersion> {
    const same = (await this.versionsIn(tx, ruleId)).find(
      (v) => v.effectiveFrom === input.effectiveFrom,
    );
    const version: RecurringRuleVersion = same
      ? { ...this.touched(same), ...input }
      : { ...this.fresh(), ruleId, ...input };
    await tx.put('recurring_rule_versions', version, same ? same.version : null);
    return version;
  }

  private async versionsIn(tx: StoreTx, ruleId: Uuid): Promise<RecurringRuleVersion[]> {
    return (await readAll(tx, 'recurring_rule_versions', this.ctx.ownerId))
      .filter((v) => v.ruleId === ruleId && v.deletedAt === null)
      .sort(byEffectiveDate);
  }

  private async existingRule(tx: StoreTx, id: Uuid): Promise<RecurringRule> {
    const found = await tx.get('recurring_rules', id);
    if (!found || found.deletedAt !== null) {
      throw new StoreError('NOT_FOUND', `recurring rule ${id} not found`);
    }
    return found;
  }

  private fresh() {
    const now = this.ctx.now();
    return {
      id: this.ctx.ids.newId(),
      ownerId: this.ctx.ownerId,
      createdAt: now,
      updatedAt: now,
      schemaVersion: RECURRING_SCHEMA_VERSION,
      version: 0,
      deletedAt: null,
      deviceId: this.ctx.deviceId,
    };
  }

  private touched<T extends { version: number }>(record: T): T {
    return {
      ...record,
      version: record.version + 1,
      updatedAt: this.ctx.now(),
      deviceId: this.ctx.deviceId,
      schemaVersion: RECURRING_SCHEMA_VERSION,
    };
  }
}

function byEffectiveDate(a: RecurringRuleVersion, b: RecurringRuleVersion): number {
  return a.effectiveFrom < b.effectiveFrom ? -1 : a.effectiveFrom > b.effectiveFrom ? 1 : 0;
}
