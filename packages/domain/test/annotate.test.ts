import { describe, expect, it } from 'vitest';
import type { LedgerCommand } from '@expense-planner/contracts';
import {
  TRANSACTION_FIELD_CLASSES,
  TRANSFER_FIELD_CLASSES,
  applyLedgerCommand,
  changeClass,
  emptyLedger,
  transferChangeClass,
  walletBalance,
  type LedgerState,
  type LedgerSuccess,
} from '../src/index.ts';
import {
  DEVICE,
  OWNER,
  WHEN,
  command,
  opening,
  sequentialIds,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

const ID = uuid(0x500);
const TRANSFER = uuid(0x501);
const GROCERIES = uuid(0x600);
const HOUSEHOLD = uuid(0x601);
const ids = sequentialIds();

function apply(state: LedgerState, c: LedgerCommand) {
  return applyLedgerCommand(state, c, ids);
}
function ok(state: LedgerState, c: LedgerCommand): { state: LedgerState; outcome: LedgerSuccess } {
  const result = apply(state, c);
  if (!result.outcome.ok) throw new Error(result.outcome.message);
  return { state: result.state, outcome: result.outcome };
}

const input = {
  transactionId: ID,
  kind: 'expense' as const,
  walletId: uuid(1),
  categoryId: GROCERIES,
  amountMinor: 1000,
  note: 'first',
  priority: 'normal' as const,
  affectsBalance: true,
  inReports: true,
  ...WHEN,
};
const annotation = {
  transactionId: ID,
  categoryId: GROCERIES,
  note: 'first',
  priority: 'normal' as const,
};
const transferInput = {
  transferId: TRANSFER,
  sourceWalletId: uuid(1),
  destinationWalletId: uuid(2),
  sourceAmountMinor: 500,
  destinationAmountMinor: 500,
  rate: null,
  note: 'first',
  fee: null,
  ...WHEN,
};

function started(): LedgerState {
  let state = emptyLedger([wallet(1, 'SAR'), wallet(2, 'SAR')]);
  state = ok(state, opening(1, 10000)).state;
  state = ok(state, opening(2, 0)).state;
  state = ok(state, command('transaction.record', input)).state;
  return ok(state, command('transfer.record', transferInput)).state;
}
const annotate = (changes: object, version = 0, key?: string) =>
  command(
    'transaction.annotate',
    { ...annotation, ...changes },
    { expectedVersion: version, ...(key ? { key } : {}) },
  );

describe('field classes (ADR-020)', () => {
  it('classes the ledger fields as ADR-020 lists them', () => {
    const fields = (classes: Record<string, string>, wanted: string) =>
      Object.keys(classes)
        .filter((f) => classes[f] === wanted)
        .sort();
    expect(fields(TRANSACTION_FIELD_CLASSES, 'category')).toEqual(['allocations', 'categoryId']);
    expect(fields(TRANSACTION_FIELD_CLASSES, 'metadata')).toEqual(['note', 'priority']);
    expect(fields(TRANSFER_FIELD_CLASSES, 'metadata')).toEqual(['note']);
    expect(fields(TRANSFER_FIELD_CLASSES, 'category')).toEqual([]);
  });

  const stored = () => started().transactions.get(ID)!;

  it.each([
    [{ kind: 'income' }, 'ledger'],
    [{ walletId: uuid(2) }, 'ledger'],
    [{ amountMinor: 1001 }, 'ledger'],
    [{ occurredAt: '2026-11-01T09:00:01.000Z' }, 'ledger'],
    [{ occurredTz: 'UTC' }, 'ledger'],
    [{ occurredLocalDate: '2026-11-02' }, 'ledger'],
    [{ affectsBalance: false }, 'ledger'],
    [{ inReports: false }, 'ledger'],
    [{ categoryId: HOUSEHOLD }, 'metadata'],
    [{ note: 'second' }, 'metadata'],
    [{ note: null }, 'metadata'],
    [{ priority: null }, 'metadata'],
    [{}, 'none'],
    [{ note: 'second', amountMinor: 1001 }, 'ledger'],
  ])('transaction %j is %s', (changes, expected) => {
    expect(changeClass(stored(), { ...input, ...changes } as typeof input)).toBe(expected);
  });

  const storedTransfer = () => started().transfers.get(TRANSFER)!;
  const fee = { transactionId: uuid(0x502), amountMinor: 10, categoryId: uuid(0x603) };

  it.each([
    [{ sourceWalletId: uuid(3) }, null, 'ledger'],
    [{ destinationWalletId: uuid(3) }, null, 'ledger'],
    [{ sourceAmountMinor: 501 }, null, 'ledger'],
    [{ destinationAmountMinor: 501 }, null, 'ledger'],
    [{ occurredAt: '2026-11-01T09:00:01.000Z' }, null, 'ledger'],
    [{ occurredTz: 'UTC' }, null, 'ledger'],
    [{ rate: '3.75' }, null, 'ledger'],
    [{ fee }, null, 'ledger'],
    [{ note: 'second' }, null, 'metadata'],
    [{}, null, 'none'],
    [{}, fee, 'ledger'],
    [{ fee }, fee, 'none'],
    [{ fee: { ...fee, amountMinor: 11 } }, fee, 'ledger'],
    [{ fee: { ...fee, categoryId: uuid(0x604) } }, fee, 'ledger'],
  ])('transfer %j with stored fee %j is %s', (changes, storedFee, expected) => {
    expect(
      transferChangeClass(storedTransfer(), storedFee, {
        ...transferInput,
        ...changes,
      }),
    ).toBe(expected);
  });
});

describe('transaction.annotate (ADR-020)', () => {
  it('updates the record and its version, and posts nothing', () => {
    const state = started();
    const { state: next, outcome } = ok(state, annotate({ note: 'second', categoryId: HOUSEHOLD }));
    expect(outcome.entries).toEqual([]);
    expect(next.entries).toEqual(state.entries);
    expect(next.transactions.get(ID)).toMatchObject({
      note: 'second',
      categoryId: HOUSEHOLD,
      version: 1,
      status: 'posted',
    });
    expect(walletBalance(next.entries, uuid(1))).toBe(walletBalance(state.entries, uuid(1)));
  });

  it('records the earlier values of only the changed fields', () => {
    const { outcome } = ok(started(), annotate({ note: 'second' }));
    expect(outcome.revisions).toEqual([
      expect.objectContaining({
        ownerId: OWNER,
        deviceId: DEVICE,
        recordType: 'transaction',
        recordId: ID,
        version: 1,
        earlier: { note: 'first' },
      }),
    ]);
  });

  it('with no change, keeps version and timestamp and records nothing', () => {
    const state = started();
    const { state: next, outcome } = ok(state, annotate({}, 0, uuid(0x700)));
    expect(outcome.transactions).toEqual([]);
    expect(outcome.revisions).toEqual([]);
    expect(next.transactions.get(ID)).toEqual(state.transactions.get(ID));
  });

  it('replays the same key once and rejects it with different content', () => {
    const key = uuid(0x701);
    const first = ok(started(), annotate({ note: 'second' }, 0, key));
    const replay = apply(first.state, annotate({ note: 'second' }, 0, key));
    expect(replay.replayed).toBe(true);
    expect(replay.state).toBe(first.state);
    const reused = apply(first.state, annotate({ note: 'third' }, 0, key));
    expect(reused.outcome).toMatchObject({ ok: false, code: 'IDEMPOTENCY_REPLAY' });
  });

  it('rejects a stale version, a voided record, a fee and a priority on income', () => {
    const state = started();
    const first = ok(state, annotate({ note: 'second' })).state;
    expect(apply(first, annotate({ note: 'third' }, 0)).outcome).toMatchObject({
      ok: false,
      code: 'VERSION_CONFLICT',
    });

    const voided = ok(
      state,
      command('transaction.void', { transactionId: ID }, { expectedVersion: 0 }),
    ).state;
    expect(apply(voided, annotate({ note: 'x' }, 1)).outcome).toMatchObject({
      ok: false,
      code: 'VALIDATION_ERROR',
    });

    const feeId = uuid(0x503);
    const withFee = ok(
      state,
      command('transfer.record', {
        ...transferInput,
        transferId: uuid(0x504),
        fee: { transactionId: feeId, amountMinor: 10, categoryId: uuid(0x603) },
      }),
    ).state;
    expect(
      apply(
        withFee,
        command(
          'transaction.annotate',
          { transactionId: feeId, categoryId: null, note: 'x', priority: null },
          { expectedVersion: 0 },
        ),
      ).outcome,
    ).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });

    const incomeId = uuid(0x505);
    const withIncome = ok(
      state,
      command('transaction.record', {
        ...input,
        transactionId: incomeId,
        kind: 'income',
        priority: null,
      }),
    ).state;
    expect(
      apply(
        withIncome,
        command(
          'transaction.annotate',
          { ...annotation, transactionId: incomeId, priority: 'essential' },
          { expectedVersion: 0 },
        ),
      ).outcome,
    ).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });
    expect(apply(state, command('transaction.annotate', annotation)).outcome).toMatchObject({
      ok: false,
      code: 'VALIDATION_ERROR',
    });
    expect(
      apply(
        state,
        command(
          'transaction.annotate',
          { ...annotation, transactionId: uuid(0x999) },
          {
            expectedVersion: 0,
          },
        ),
      ).outcome,
    ).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('keeps origin through annotate and revise, and leaves a missing origin missing', () => {
    let state = ok(
      started(),
      command('transaction.record', { ...input, transactionId: uuid(0x510), origin: 'template' }),
    ).state;
    state = ok(
      state,
      command(
        'transaction.annotate',
        { ...annotation, transactionId: uuid(0x510), note: 'x' },
        { expectedVersion: 0 },
      ),
    ).state;
    const withOrigin = { ...input, transactionId: uuid(0x510), amountMinor: 5, origin: 'chat' };
    state = ok(state, command('transaction.revise', withOrigin, { expectedVersion: 1 })).state;
    expect(state.transactions.get(uuid(0x510))?.origin).toBe('template');
    expect('origin' in (state.transactions.get(ID) as object)).toBe(false);
  });
});

describe('transfer.annotate (ADR-020)', () => {
  const annotateTransfer = (note: string | null, version = 0) =>
    command('transfer.annotate', { transferId: TRANSFER, note }, { expectedVersion: version });

  it('changes the note and posts nothing', () => {
    const state = started();
    const { state: next, outcome } = ok(state, annotateTransfer('second'));
    expect(outcome.entries).toEqual([]);
    expect(next.entries).toEqual(state.entries);
    expect(next.transfers.get(TRANSFER)).toMatchObject({ note: 'second', version: 1 });
    expect(outcome.revisions[0]).toMatchObject({
      recordType: 'transfer',
      version: 1,
      earlier: { note: 'first' },
    });
  });

  it('with no change, does nothing; a stale version and a voided transfer are rejected', () => {
    const state = started();
    const same = ok(state, annotateTransfer('first'));
    expect(same.outcome.transfers).toEqual([]);
    expect(same.outcome.revisions).toEqual([]);
    expect(same.state.transfers.get(TRANSFER)).toEqual(state.transfers.get(TRANSFER));
    const once = ok(state, annotateTransfer('second')).state;
    expect(apply(once, annotateTransfer('third', 0)).outcome).toMatchObject({
      ok: false,
      code: 'VERSION_CONFLICT',
    });
    const voided = ok(
      state,
      command('transfer.void', { transferId: TRANSFER }, { expectedVersion: 0 }),
    ).state;
    expect(apply(voided, annotateTransfer('x', 1)).outcome).toMatchObject({
      ok: false,
      code: 'VALIDATION_ERROR',
    });
  });
});

describe('modification history of mixed edits (OD-40)', () => {
  it('a revise that also changes metadata reverses once and keeps the earlier values', () => {
    const { outcome } = ok(
      started(),
      command(
        'transaction.revise',
        { ...input, amountMinor: 1500, note: 'second', categoryId: HOUSEHOLD },
        { expectedVersion: 0 },
      ),
    );
    expect(outcome.entries.map((e) => e.entryType)).toEqual(['REVERSAL', 'POSTING']);
    expect(outcome.revisions).toEqual([
      expect.objectContaining({ version: 1, earlier: { categoryId: GROCERIES, note: 'first' } }),
    ]);
  });

  it('a revise of ledger fields alone adds no revision', () => {
    const { outcome } = ok(
      started(),
      command('transaction.revise', { ...input, amountMinor: 1500 }, { expectedVersion: 0 }),
    );
    expect(outcome.revisions).toEqual([]);
  });
});

describe('generated sequences of annotate and revise', () => {
  /** Small deterministic generator, so a failure reproduces. */
  function generator(seed: number) {
    let x = seed;
    return (limit: number) => {
      x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
      return x % limit;
    };
  }

  it.each([1, 2, 3, 4, 5, 6, 7, 8])(
    'annotate never moves a balance, and it always equals the record model (seed %i)',
    (seed) => {
      const next = generator(seed);
      let state = started();
      let version = 0;
      let amount = input.amountMinor;
      for (let step = 0; step < 40; step++) {
        const current = state.transactions.get(ID)!;
        const before = state.entries.length;
        if (next(3) > 0) {
          const note = `note ${next(4)}`;
          state = ok(state, annotate({ note }, version)).state;
          expect(state.entries.length).toBe(before);
          if (current.note !== note) version += 1;
        } else {
          amount = 1 + next(9000);
          state = ok(
            state,
            command(
              'transaction.revise',
              { ...input, note: current.note, amountMinor: amount },
              { expectedVersion: version },
            ),
          ).state;
          version += 1;
          expect(state.entries.length).toBe(before + 2);
        }
        // Opening, less the transaction and the transfer.
        expect(walletBalance(state.entries, uuid(1))).toBe(
          10000 - amount - transferInput.sourceAmountMinor,
        );
        expect(state.transactions.get(ID)?.version).toBe(version);
      }
    },
  );
});
