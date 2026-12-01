// EP-021: baseline check of history uploaded at linking (D2) and the settings field merge (D5).
import { describe, expect, it } from 'vitest';
import type { LedgerEntry, Transaction, Transfer } from '@expense-planner/contracts';
import {
  checkBaselineRecord,
  checkBaselineWalletEntries,
  emptyLedger,
  mergeFields,
  type LedgerState,
} from '../src/index.ts';
import {
  WHEN,
  command,
  expense,
  ok,
  opening,
  sequentialIds,
  transferPayload,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

function ledger(): { state: LedgerState; ids: ReturnType<typeof sequentialIds> } {
  const ids = sequentialIds();
  let state = emptyLedger([wallet(1, 'SAR'), wallet(2, 'SAR')]);
  state = ok(state, opening(1, 10_000), ids).state;
  return { state, ids };
}

const entriesOf = (state: LedgerState, id: string) =>
  state.entries.filter((e) => e.sourceId === id);

describe('checkBaselineRecord (D2)', () => {
  it('accepts a posted expense, a revised one and a voided one', () => {
    const { state: start, ids } = ledger();
    let state = ok(start, expense(10, 1, 500), ids).state;
    const first = state.transactions.get(uuid(10))!;
    state = ok(
      state,
      command(
        'transaction.revise',
        { ...expense(10, 1, 800).payload, walletId: uuid(2) },
        { expectedVersion: first.version },
      ),
      ids,
    ).state;
    state = ok(state, expense(11, 1, 300), ids).state;
    const eleven = state.transactions.get(uuid(11))!;
    state = ok(
      state,
      command('transaction.void', { transactionId: uuid(11) }, { expectedVersion: eleven.version }),
      ids,
    ).state;
    for (const id of [uuid(10), uuid(11)]) {
      const record = state.transactions.get(id)!;
      expect(
        checkBaselineRecord({ table: 'transactions', record }, entriesOf(state, id), {
          wallets: state.wallets,
          transactions: new Map(),
        }),
      ).toBeNull();
    }
  });

  it('refuses an entry amount that does not match the record', () => {
    const { state: start, ids } = ledger();
    const state = ok(start, expense(10, 1, 500), ids).state;
    const record = state.transactions.get(uuid(10))!;
    const tampered = entriesOf(state, uuid(10)).map((e) => ({ ...e, deltaMinor: -5 }));
    expect(
      checkBaselineRecord({ table: 'transactions', record }, tampered, {
        wallets: state.wallets,
        transactions: new Map(),
      }),
    ).toMatch(/do not match/);
    const changed: Transaction = { ...record, amountMinor: 501 };
    expect(
      checkBaselineRecord({ table: 'transactions', record: changed }, entriesOf(state, uuid(10)), {
        wallets: state.wallets,
        transactions: new Map(),
      }),
    ).toMatch(/do not match/);
  });

  it('refuses a voided record with an active entry, and a broken reversal chain', () => {
    const { state: start, ids } = ledger();
    const state = ok(start, expense(10, 1, 500), ids).state;
    const record = state.transactions.get(uuid(10))!;
    const entries = entriesOf(state, uuid(10));
    const context = { wallets: state.wallets, transactions: new Map() };
    expect(
      checkBaselineRecord(
        { table: 'transactions', record: { ...record, status: 'void' } },
        entries,
        context,
      ),
    ).toMatch(/active entries/);
    const [posting] = entries as [LedgerEntry];
    const reversal: LedgerEntry = {
      ...posting,
      id: uuid(0xeee),
      entryType: 'REVERSAL',
      reversesEntryId: posting.id,
      deltaMinor: -posting.deltaMinor,
    };
    expect(
      checkBaselineRecord(
        { table: 'transactions', record: { ...record, status: 'void' } },
        [posting, reversal, { ...reversal, id: uuid(0xeef) }],
        context,
      ),
    ).toMatch(/reversed twice/);
    expect(
      checkBaselineRecord(
        { table: 'transactions', record },
        [{ ...posting, sourceId: uuid(99) }],
        context,
      ),
    ).toMatch(/is not/);
  });

  it('EP-100: accepts a debt payment made before linking, and checks its debt', () => {
    const { state: start, ids } = ledger();
    const debtId = uuid(0x700);
    let state = ok(
      start,
      command('debt.open', {
        debtId,
        direction: 'receivable',
        personId: null,
        counterpartyName: 'Khalid',
        principalMinor: 50_000,
        currency: 'SAR',
        cash: { walletId: uuid(1), movementId: uuid(0x701) },
        dueDate: null,
        note: null,
        ...WHEN,
      } as never),
      ids,
    ).state;
    state = ok(
      state,
      command('debt.settle', {
        settlementId: uuid(0x702),
        debtId,
        walletId: uuid(1),
        movementId: uuid(0x703),
        principalMinor: 20_000,
        interest: null,
        excess: null,
        note: null,
        ...WHEN,
      }),
      ids,
    ).state;
    const debts = new Map([[debtId, state.debts.get(debtId)!]]);
    const check = (
      id: string,
      context: Parameters<typeof checkBaselineRecord>[2],
      entries = entriesOf(state, id),
    ) =>
      checkBaselineRecord(
        { table: 'movements', record: state.movements.get(id)! },
        entries,
        context,
      );
    const base = { wallets: state.wallets, transactions: new Map(), debts };
    // The opening cash and the payment: both movements name the debt.
    for (const id of [uuid(0x701), uuid(0x703)]) {
      expect(state.movements.get(id)!.subject).toEqual({ type: 'debt', id: debtId });
      expect(check(id, base)).toBeNull();
    }
    // Its debt must be in the upload or the account, in the same currency.
    expect(check(uuid(0x703), { ...base, debts: new Map() })).toMatch(/debt is missing/);
    expect(check(uuid(0x703), { wallets: state.wallets, transactions: new Map() })).toMatch(
      /debt is missing/,
    );
    expect(
      check(uuid(0x703), { ...base, debts: new Map([[debtId, { id: debtId, currency: 'USD' }]]) }),
    ).toMatch(/currency/);
    // The entry is still compared with the record.
    const tampered = entriesOf(state, uuid(0x703)).map((e) => ({ ...e, deltaMinor: 1 }));
    expect(check(uuid(0x703), base, tampered)).toMatch(/do not match/);
  });

  it('accepts a record whose wallet was archived after it was posted', () => {
    const { state: start, ids } = ledger();
    const state = ok(start, expense(10, 1, 500), ids).state;
    const archived = new Map(
      [...state.wallets].map(([id, w]) => [id, { ...w, archivedAt: '2026-11-05T00:00:00.000Z' }]),
    );
    expect(
      checkBaselineRecord(
        { table: 'transactions', record: state.transactions.get(uuid(10))! },
        entriesOf(state, uuid(10)),
        {
          wallets: archived,
          transactions: new Map(),
        },
      ),
    ).toBeNull();
  });

  it('checks a transfer apart from its fee, which is its own expense', () => {
    const { state: start, ids } = ledger();
    const payload = transferPayload(20, 1, 2, 2_000, 2_000, {
      fee: { transactionId: uuid(21), amountMinor: 10, categoryId: uuid(0xc1) },
    });
    const state = ok(start, command('transfer.record', payload), ids).state;
    const transfer: Transfer = state.transfers.get(uuid(20))!;
    const fee = state.transactions.get(uuid(21))!;
    const context = { wallets: state.wallets, transactions: new Map() };
    expect(
      checkBaselineRecord(
        { table: 'transfers', record: transfer },
        entriesOf(state, uuid(20)),
        context,
      ),
    ).toBeNull();
    expect(
      checkBaselineRecord(
        { table: 'transactions', record: fee },
        entriesOf(state, uuid(21)),
        context,
      ),
    ).toBeNull();
  });

  it("checks a wallet's own entries belong to it", () => {
    const { state } = ledger();
    const w = state.wallets.get(uuid(1))!;
    const own = entriesOf(state, uuid(1));
    expect(checkBaselineWalletEntries(w, own)).toBeNull();
    expect(
      checkBaselineWalletEntries(
        w,
        own.map((e) => ({ ...e, walletId: uuid(2) })),
      ),
    ).toMatch(/is not/);
  });
});

describe('mergeFields (D5, ADR-007)', () => {
  const base = { id: 'w', name: 'Cash', icon: null, version: 1, updatedAt: 'a', deviceId: 'd1' };

  it('takes each side’s change when they changed different fields', () => {
    const local = { ...base, name: 'Pocket', version: 2, updatedAt: 'b' };
    const server = { ...base, icon: 'cash', version: 2, updatedAt: 'c', deviceId: 'd2' };
    expect(mergeFields(base, local, server)).toEqual({
      ok: true,
      merged: { ...server, name: 'Pocket' },
    });
  });

  it('reports a clash when both changed the same field to different values', () => {
    const result = mergeFields(base, { ...base, name: 'One' }, { ...base, name: 'Two' });
    expect(result).toEqual({ ok: false, fields: ['name'] });
  });

  it('merges a template archived on one device and starred on another (EP-065)', () => {
    const t = { id: 't', title: 'Rent', version: 3, updatedAt: 'a', deviceId: 'd1' };
    const archived = { ...t, archivedAt: '2026-12-01T09:00:00.000Z', version: 4, updatedAt: 'b' };
    const starred = { ...t, favourite: true, version: 4, updatedAt: 'c', deviceId: 'd2' };
    expect(mergeFields(t, archived, starred)).toEqual({
      ok: true,
      merged: { ...starred, archivedAt: '2026-12-01T09:00:00.000Z' },
    });
  });

  it('accepts the same change on both sides, and an optional field one side removed', () => {
    const withFlag = { ...base, isRestricted: true };
    expect(mergeFields(withFlag, { ...base, name: 'X' }, { ...withFlag, name: 'X' })).toEqual({
      ok: true,
      merged: { ...base, name: 'X' },
    });
  });
});
