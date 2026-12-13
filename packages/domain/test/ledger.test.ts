import { describe, expect, it } from 'vitest';
import {
  activeEntries,
  adjustmentKindOf,
  applyLedgerCommand,
  emptyLedger,
  isRetryOf,
  openingBalance,
  walletBalance,
  walletTotals,
} from '../src/index.ts';
import {
  WHEN,
  command,
  expense,
  failureCode,
  ok,
  opening,
  sequentialIds,
  transferPayload,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

const A = 1;
const B = 2;
const USD = 3;
const ARCHIVED = 4;

function start() {
  const ids = sequentialIds();
  const base = emptyLedger([
    wallet(A, 'SAR'),
    wallet(B, 'SAR'),
    wallet(USD, 'USD'),
    wallet(ARCHIVED, 'SAR', true),
  ]);
  let state = ok(base, opening(A, 20000), ids).state;
  state = ok(state, opening(B, 0), ids).state;
  state = ok(state, opening(USD, 50000), ids).state;
  return { ids, state };
}

const balance = (state: { entries: Parameters<typeof walletBalance>[0] }, n: number) =>
  walletBalance(state.entries, uuid(n));

describe('opening and adjustments (ADR-002)', () => {
  it('posts exactly one OPENING entry per wallet, even for zero, outside reports', () => {
    const { state, ids } = start();
    const openings = state.entries.filter((e) => e.entryType === 'OPENING');
    expect(openings).toHaveLength(3);
    expect(openings.find((e) => e.walletId === uuid(B))?.deltaMinor).toBe(0);
    expect(openings.every((e) => e.affectsBalance && !e.inReports)).toBe(true);
    expect(failureCode(state, opening(A, 100), ids)).toBe('VALIDATION_ERROR');
  });

  it('posts the difference to the entered balance as an ADJUSTMENT', () => {
    const { state, ids } = start();
    const adjust = (target: number) =>
      command('wallet.adjustBalance', { walletId: uuid(A), targetBalanceMinor: target, ...WHEN });
    const down = ok(state, adjust(17550), ids);
    expect(down.outcome.entries).toMatchObject([
      {
        entryType: 'ADJUSTMENT',
        deltaMinor: -2450,
        inReports: false,
        affectsBalance: true,
        adjustmentKind: 'reconcile',
      },
    ]);
    expect(balance(down.state, A)).toBe(17550);
    expect(ok(down.state, adjust(17550), ids).outcome.entries).toEqual([]);
  });
});

describe('priority (FR-003, EP-010)', () => {
  it('keeps the priority on expenses and rejects it on income', () => {
    const { state, ids } = start();
    const posted = ok(state, expense(0x700, A, 500, { priority: 'discretionary' }), ids);
    expect(posted.outcome.transactions[0]).toMatchObject({
      priority: 'discretionary',
      schemaVersion: 2,
    });
    expect(
      failureCode(state, expense(0x701, A, 500, { kind: 'income', priority: 'normal' }), ids),
    ).toBe('VALIDATION_ERROR');
    expect(ok(state, expense(0x702, A, 500, { kind: 'income' }), ids).outcome.ok).toBe(true);
  });
});

describe('opening-balance corrections (ADR-002, EP-009)', () => {
  const correct = (openingMinor: number) =>
    command('wallet.correctOpening', { walletId: uuid(A), openingMinor });

  it('posts the difference as an openingCorrection dated like the OPENING entry', () => {
    const { state, ids } = start();
    const openingEntry = state.entries.find(
      (e) => e.walletId === uuid(A) && e.entryType === 'OPENING',
    );
    const before = balance(state, A);
    expect(openingBalance(state.entries, uuid(A))).toBe(openingEntry?.deltaMinor);

    const up = ok(state, correct((openingEntry?.deltaMinor ?? 0) + 5000), ids);
    expect(up.outcome.entries).toMatchObject([
      {
        entryType: 'ADJUSTMENT',
        adjustmentKind: 'openingCorrection',
        deltaMinor: 5000,
        inReports: false,
        affectsBalance: true,
        occurredAt: openingEntry?.occurredAt,
        occurredLocalDate: openingEntry?.occurredLocalDate,
      },
    ]);
    expect(balance(up.state, A)).toBe(before + 5000);
    expect(openingBalance(up.state.entries, uuid(A))).toBe((openingEntry?.deltaMinor ?? 0) + 5000);
    // The OPENING entry itself never changes.
    expect(up.state.entries.find((e) => e.id === openingEntry?.id)).toEqual(openingEntry);
  });

  it('measures from the corrected opening, ignores reconcile adjustments, and can go negative', () => {
    const { state, ids } = start();
    const reconciled = ok(
      state,
      command('wallet.adjustBalance', { walletId: uuid(A), targetBalanceMinor: 1, ...WHEN }),
      ids,
    ).state;
    const first = ok(reconciled, correct(-30000), ids);
    const second = ok(first.state, correct(-20000), ids);
    expect(second.outcome.entries[0]?.deltaMinor).toBe(10000);
    expect(openingBalance(second.state.entries, uuid(A))).toBe(-20000);
    expect(ok(second.state, correct(-20000), ids).outcome.entries).toEqual([]);
  });

  it('is idempotent and rejects unknown or deleted wallets', () => {
    const { state, ids } = start();
    const once = correct(123);
    const first = ok(state, once, ids);
    const again = applyLedgerCommand(first.state, once, ids);
    expect(again.replayed).toBe(true);
    expect(again.state).toBe(first.state);
    expect(
      failureCode(
        state,
        command('wallet.correctOpening', { walletId: uuid(0xfff), openingMinor: 1 }),
        ids,
      ),
    ).toBe('NOT_FOUND');
  });

  it('reads entries from before EP-009 (no kind) as reconcile', () => {
    const { state, ids } = start();
    const [entry] = ok(
      state,
      command('wallet.adjustBalance', { walletId: uuid(A), targetBalanceMinor: 1, ...WHEN }),
      ids,
    ).outcome.entries;
    const legacy = { ...entry! };
    delete legacy.adjustmentKind;
    expect(adjustmentKindOf(legacy)).toBe('reconcile');
    expect(adjustmentKindOf(state.entries[0]!)).toBeNull();
  });
});

describe('wallet totals (DECISIONS.md, EP-007)', () => {
  it('sum per currency, count archived wallets and leave out deleted ones', () => {
    const { state } = start();
    const wallets = [...state.wallets.values()];
    expect(Object.fromEntries(walletTotals(wallets, state.entries))).toEqual({
      SAR: 20000,
      USD: 50000,
    });
    const deletedA = wallets.map((w) =>
      w.id === uuid(A) ? { ...w, deletedAt: '2026-11-03T09:00:00.000Z' } : w,
    );
    expect(Object.fromEntries(walletTotals(deletedA, state.entries))).toEqual({
      SAR: 0,
      USD: 50000,
    });
  });
});

describe('income and expense', () => {
  it('AT-01: 200 SAR wallet, 50 SAR expense, balance 150; a retry posts nothing new', () => {
    const { state, ids } = start();
    const cmd = expense(10, A, 5000);
    const first = ok(state, cmd, ids);
    expect(first.outcome.entries).toMatchObject([
      { entryType: 'POSTING', deltaMinor: -5000, currency: 'SAR', inReports: true },
    ]);
    expect(balance(first.state, A)).toBe(15000);

    const retry = applyLedgerCommand(first.state, cmd, ids);
    expect(retry.replayed).toBe(true);
    expect(retry.state).toBe(first.state);
    expect(retry.outcome).toBe(first.outcome);
    expect(retry.state.transactions.size).toBe(1);
    expect(balance(retry.state, A)).toBe(15000);
  });

  it('posts income as a credit in the wallet currency', () => {
    const { state, ids } = start();
    const income = ok(state, expense(11, USD, 1234, { kind: 'income' }), ids);
    expect(income.outcome.entries[0]).toMatchObject({ deltaMinor: 1234, currency: 'USD' });
    expect(income.outcome.transactions[0]).toMatchObject({ currency: 'USD', version: 0 });
    expect(balance(income.state, USD)).toBe(51234);
  });

  it('AT-06: an excluded expense leaves the balance unchanged but stays reportable', () => {
    const { state, ids } = start();
    const excluded = ok(state, expense(12, A, 10000, { affectsBalance: false }), ids);
    expect(excluded.outcome.entries[0]).toMatchObject({
      deltaMinor: -10000,
      affectsBalance: false,
      inReports: true,
    });
    expect(balance(excluded.state, A)).toBe(20000);
  });

  it('allows a negative balance with a warning', () => {
    const { state, ids } = start();
    const over = ok(state, expense(13, B, 700), ids);
    expect(balance(over.state, B)).toBe(-700);
    expect(over.outcome.warnings).toEqual([
      { code: 'NEGATIVE_BALANCE', walletId: uuid(B), balanceMinor: -700 },
    ]);
  });

  it('rejects unknown and archived wallets, duplicates and overflow', () => {
    const { state, ids } = start();
    expect(failureCode(state, expense(14, 99, 100), ids)).toBe('NOT_FOUND');
    expect(failureCode(state, expense(14, ARCHIVED, 100), ids)).toBe('VALIDATION_ERROR');
    const once = ok(state, expense(14, A, 100), ids).state;
    expect(failureCode(once, expense(14, A, 100), ids)).toBe('VALIDATION_ERROR');
    // B starts at 0: income up to the safe-integer limit is fine, one more minor unit is not.
    const full = ok(state, expense(15, B, Number.MAX_SAFE_INTEGER, { kind: 'income' }), ids);
    expect(balance(full.state, B)).toBe(Number.MAX_SAFE_INTEGER);
    expect(failureCode(full.state, expense(16, B, 1, { kind: 'income' }), ids)).toBe(
      'AMOUNT_OVERFLOW',
    );
    expect(
      failureCode(state, expense(17, A, Number.MAX_SAFE_INTEGER, { kind: 'income' }), ids),
    ).toBe('AMOUNT_OVERFLOW');
  });
});

describe('transfers (ADR-001, ADR-003)', () => {
  it('AT-02: 40 SAR from A to B moves the money and is not income or expense', () => {
    const { state, ids } = start();
    const moved = ok(state, command('transfer.record', transferPayload(20, A, B, 4000)), ids);
    expect(balance(moved.state, A)).toBe(16000);
    expect(balance(moved.state, B)).toBe(4000);
    const legs = moved.outcome.entries;
    expect(legs.map((e) => e.deltaMinor)).toEqual([-4000, 4000]);
    expect(legs.reduce((s, e) => s + e.deltaMinor, 0)).toBe(0);
    expect(legs.every((e) => !e.inReports && e.sourceType === 'transfer')).toBe(true);
    expect(moved.outcome.transactions).toEqual([]);
  });

  it('AT-07: 100 USD into a SAR wallet at 3.75 keeps both amounts and the rate', () => {
    const { state, ids } = start();
    const fx = ok(
      state,
      command('transfer.record', transferPayload(21, USD, A, 10000, 37500, { rate: '3.75' })),
      ids,
    );
    expect(fx.outcome.entries).toMatchObject([
      { walletId: uuid(USD), deltaMinor: -10000, currency: 'USD' },
      { walletId: uuid(A), deltaMinor: 37500, currency: 'SAR' },
    ]);
    expect(fx.outcome.transfers[0]).toMatchObject({
      rate: '3.75',
      sourceCurrency: 'USD',
      destinationCurrency: 'SAR',
    });
  });

  it('rejects unequal same-currency legs, one-wallet transfers and archived wallets', () => {
    const { state, ids } = start();
    const t = (p: ReturnType<typeof transferPayload>) => command('transfer.record', p);
    expect(failureCode(state, t(transferPayload(22, A, B, 4000, 3999)), ids)).toBe(
      'VALIDATION_ERROR',
    );
    expect(failureCode(state, t(transferPayload(22, A, A, 4000)), ids)).toBe('VALIDATION_ERROR');
    expect(failureCode(state, t(transferPayload(22, A, ARCHIVED, 4000)), ids)).toBe(
      'VALIDATION_ERROR',
    );
  });

  it('posts a fee as a separate expense from the source wallet', () => {
    const { state, ids } = start();
    const fee = { transactionId: uuid(31), amountMinor: 250, categoryId: uuid(0xfee) };
    const withFee = ok(
      state,
      command('transfer.record', transferPayload(30, A, B, 4000, 4000, { fee })),
      ids,
    );
    expect(withFee.outcome.transactions).toMatchObject([
      { id: uuid(31), kind: 'expense', walletId: uuid(A), amountMinor: 250, transferId: uuid(30) },
    ]);
    expect(balance(withFee.state, A)).toBe(20000 - 4000 - 250);
    expect(balance(withFee.state, B)).toBe(4000);
    // The fee changes only through its transfer.
    const feeVoid = command(
      'transaction.void',
      { transactionId: uuid(31) },
      { expectedVersion: 0 },
    );
    expect(failureCode(withFee.state, feeVoid, ids)).toBe('VALIDATION_ERROR');
  });
});

describe('reversals (ADR-002)', () => {
  it('an edit reverses the old posting and posts the new one; nothing is changed in place', () => {
    const { state, ids } = start();
    const recorded = ok(state, expense(40, A, 5000), ids);
    const before = recorded.state.entries;
    const revise = command(
      'transaction.revise',
      { ...expense(40, A, 7500).payload },
      { expectedVersion: 0 },
    );
    const edited = ok(recorded.state, revise, ids);
    expect(edited.outcome.entries).toMatchObject([
      { entryType: 'REVERSAL', deltaMinor: 5000, reversesEntryId: before.at(-1)?.id },
      { entryType: 'POSTING', deltaMinor: -7500 },
    ]);
    expect(edited.state.entries.slice(0, before.length)).toEqual(before);
    expect(edited.outcome.transactions[0]).toMatchObject({ version: 1, amountMinor: 7500 });
    expect(balance(edited.state, A)).toBe(12500);
    expect(activeEntries(edited.state.entries, uuid(40))).toHaveLength(1);
  });

  it('an edit cannot move a record to a wallet in another currency (EP-078)', () => {
    const { state, ids } = start();
    const recorded = ok(state, expense(42, A, 5000), ids);
    const sent = ok(
      recorded.state,
      command('transfer.record', transferPayload(61, A, B, 100, 100)),
      ids,
    );
    const refused = [
      command('transaction.revise', { ...expense(42, USD, 5000).payload }, { expectedVersion: 0 }),
      command('transfer.revise', transferPayload(61, USD, B, 100, 100), { expectedVersion: 0 }),
      command('transfer.revise', transferPayload(61, A, USD, 100, 100), { expectedVersion: 0 }),
    ];
    for (const revise of refused) {
      const result = applyLedgerCommand(sent.state, revise, ids);
      expect(result.outcome).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });
      expect(result.state.entries).toEqual(sent.state.entries);
    }
  });

  it('an edit can move a transaction to another wallet', () => {
    const { state, ids } = start();
    const recorded = ok(state, expense(41, A, 5000), ids);
    const moved = ok(
      recorded.state,
      command('transaction.revise', { ...expense(41, B, 5000).payload }, { expectedVersion: 0 }),
      ids,
    );
    expect(balance(moved.state, A)).toBe(20000);
    expect(balance(moved.state, B)).toBe(-5000);
  });

  it('a void reverses the posting once and keeps the record', () => {
    const { state, ids } = start();
    const recorded = ok(state, expense(42, A, 5000), ids);
    const voidCmd = (v: number) =>
      command('transaction.void', { transactionId: uuid(42) }, { expectedVersion: v });
    const voided = ok(recorded.state, voidCmd(0), ids);
    expect(balance(voided.state, A)).toBe(20000);
    expect(voided.state.transactions.get(uuid(42))).toMatchObject({
      status: 'void',
      version: 1,
      deletedAt: null,
    });
    expect(failureCode(voided.state, voidCmd(1), ids)).toBe('VALIDATION_ERROR');
  });

  it('voiding a transfer reverses both legs and its fee', () => {
    const { state, ids } = start();
    const fee = { transactionId: uuid(51), amountMinor: 250, categoryId: uuid(0xfee) };
    const sent = ok(
      state,
      command('transfer.record', transferPayload(50, A, B, 4000, 4000, { fee })),
      ids,
    );
    const voided = ok(
      sent.state,
      command('transfer.void', { transferId: uuid(50) }, { expectedVersion: 0 }),
      ids,
    );
    expect(voided.outcome.entries.every((e) => e.entryType === 'REVERSAL')).toBe(true);
    expect(voided.outcome.entries).toHaveLength(3);
    expect(balance(voided.state, A)).toBe(20000);
    expect(balance(voided.state, B)).toBe(0);
    expect(voided.state.transactions.get(uuid(51))?.status).toBe('void');
  });

  it('revising a transfer can change, keep or drop its fee', () => {
    const { state, ids } = start();
    const fee = (amountMinor: number, id = 61) => ({
      transactionId: uuid(id),
      amountMinor,
      categoryId: uuid(0xfee),
    });
    const revise = (v: number, extra: Parameters<typeof transferPayload>[5]) =>
      command('transfer.revise', transferPayload(60, A, B, 3000, 3000, extra), {
        expectedVersion: v,
      });
    let s = ok(
      state,
      command('transfer.record', transferPayload(60, A, B, 4000, 4000, { fee: fee(250) })),
      ids,
    ).state;
    s = ok(s, revise(0, { fee: fee(300) }), ids).state;
    expect(s.transactions.get(uuid(61))).toMatchObject({ amountMinor: 300, version: 1 });
    expect(balance(s, A)).toBe(20000 - 3000 - 300);
    s = ok(s, revise(1, { fee: null }), ids).state;
    expect(s.transactions.get(uuid(61))?.status).toBe('void');
    expect(balance(s, A)).toBe(17000);
    expect(balance(s, B)).toBe(3000);
  });
});

describe('idempotency and versions (ADR-007)', () => {
  it('rejects a reused key with different content and leaves the state unchanged', () => {
    const { state, ids } = start();
    const first = expense(70, A, 5000);
    const s = ok(state, first, ids).state;
    const reused = { ...expense(71, A, 9999), idempotencyKey: first.idempotencyKey };
    expect(failureCode(s, reused, ids)).toBe('IDEMPOTENCY_REPLAY');
  });

  it('EP-115: a retry issued later replays; a later issue time with other content is refused', () => {
    const { state, ids } = start();
    const first = expense(73, A, 5000);
    const applied = ok(state, first, ids);
    const later = { ...first, issuedAt: '2026-11-02T10:00:00.000Z' };
    const retried = applyLedgerCommand(applied.state, later, ids);
    expect(retried.replayed).toBe(true);
    expect(retried.state).toBe(applied.state);
    const changed = { ...expense(73, A, 4000), idempotencyKey: first.idempotencyKey };
    expect(failureCode(applied.state, { ...changed, issuedAt: later.issuedAt }, ids)).toBe(
      'IDEMPOTENCY_REPLAY',
    );
  });

  it('EP-115: isRetryOf lets only clock times differ', () => {
    const { state, ids } = start();
    const first = expense(74, A, 5000);
    const applied = ok(state, first, ids);
    const stored = applied.state.processed.get(first.idempotencyKey);
    if (!stored) throw new Error('not recorded');
    expect(isRetryOf(first, stored)).toBe(true);
    expect(isRetryOf({ ...first, issuedAt: '2026-12-01T00:00:00.000Z' }, stored)).toBe(true);
    const laterDate = {
      ...first,
      issuedAt: '2026-12-01T00:00:00.000Z',
      payload: { ...first.payload, occurredAt: '2026-11-02T09:00:05.000Z' },
    };
    expect(isRetryOf(laterDate, stored)).toBe(true);
    const otherId = { ...first, payload: { ...first.payload, transactionId: uuid(999) } };
    expect(isRetryOf(otherId, stored)).toBe(false);
    const other = { ...expense(74, A, 5001), idempotencyKey: first.idempotencyKey };
    expect(isRetryOf(other, stored)).toBe(false);
    expect(isRetryOf({ ...other, issuedAt: first.issuedAt }, stored)).toBe(false);
  });

  it('rejects a stale or missing expected version', () => {
    const { state, ids } = start();
    let s = ok(state, expense(72, A, 5000), ids).state;
    s = ok(
      s,
      command('transaction.revise', { ...expense(72, A, 6000).payload }, { expectedVersion: 0 }),
      ids,
    ).state;
    const stale = command(
      'transaction.revise',
      { ...expense(72, A, 7000).payload },
      { expectedVersion: 0 },
    );
    expect(failureCode(s, stale, ids)).toBe('VERSION_CONFLICT');
    const missing = command('transaction.revise', { ...expense(72, A, 7000).payload });
    expect(failureCode(s, missing, ids)).toBe('VALIDATION_ERROR');
  });

  it('does not record failed commands, so a corrected retry can succeed', () => {
    const { state, ids } = start();
    const failed = expense(73, 99, 100);
    expect(failureCode(state, failed, ids)).toBe('NOT_FOUND');
    expect(state.processed.has(failed.idempotencyKey)).toBe(false);
  });
});
