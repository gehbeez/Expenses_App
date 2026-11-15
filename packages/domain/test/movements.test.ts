import { describe, expect, it } from 'vitest';
import type { MovementPurpose } from '@expense-planner/contracts';
import {
  applyLedgerCommand,
  DEFAULT_REPORTING,
  countsInReports,
  emptyLedger,
  movementDelta,
  walletBalance,
  type LedgerState,
} from '../src/index.ts';
import {
  OWNER,
  WHEN,
  command,
  expense,
  opening,
  sequentialIds,
  uuid,
  wallet,
} from './ledgerFixtures.ts';

const MOVEMENT_PURPOSES: readonly MovementPurpose[] = [
  'DEBT_LEND',
  'DEBT_BORROW',
  'DEBT_REPAYMENT_IN',
  'DEBT_REPAYMENT_OUT',
  'ASSET_BUY',
  'ASSET_SELL',
  'HOLDING_BUY',
  'HOLDING_SELL',
];
const CASH = uuid(1);
const payload = (purpose: MovementPurpose, amountMinor = 3000, extra = {}) => ({
  movementId: uuid(0x500),
  walletId: CASH,
  purpose,
  amountMinor,
  subject: null,
  note: null,
  ...WHEN,
  ...extra,
});

function ledger(...currencies: ('SAR' | 'USD' | 'KWD' | 'JPY')[]): LedgerState {
  return emptyLedger(currencies.map((currency, i) => wallet(i + 1, currency)));
}

const ids = sequentialIds();
const start = (): LedgerState => apply(ledger('SAR', 'SAR'), opening(1, 10000)).state;

function apply(state: LedgerState, c: Parameters<typeof applyLedgerCommand>[1]) {
  const result = applyLedgerCommand(state, c, ids);
  if (!result.outcome.ok) throw new Error(result.outcome.message);
  return result;
}

describe('movementDelta (ADR-019)', () => {
  it.each([
    ['DEBT_BORROW', 500],
    ['DEBT_REPAYMENT_IN', 500],
    ['ASSET_SELL', 500],
    ['HOLDING_SELL', 500],
    ['DEBT_LEND', -500],
    ['DEBT_REPAYMENT_OUT', -500],
    ['ASSET_BUY', -500],
    ['HOLDING_BUY', -500],
  ] as const)('%s changes the wallet by %i', (purpose, delta) => {
    expect(movementDelta(purpose, 500)).toBe(delta);
  });
});

describe('movement currency (EP-078)', () => {
  it('a revise cannot move a movement to a wallet in another currency', () => {
    const base = apply(ledger('SAR', 'USD'), opening(1, 10000)).state;
    const recorded = apply(base, command('movement.record', payload('ASSET_BUY')));
    const result = applyLedgerCommand(
      recorded.state,
      command('movement.revise', payload('ASSET_BUY', 3000, { walletId: uuid(2) }), {
        expectedVersion: 0,
      }),
      ids,
    );
    expect(result.outcome).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });
    expect(result.state.entries).toEqual(recorded.state.entries);
  });
});

describe.each(MOVEMENT_PURPOSES)('movement %s', (purpose) => {
  const delta = movementDelta(purpose, 3000);

  it('posts one entry that is never reported', () => {
    const result = apply(start(), command('movement.record', payload(purpose)));
    const { outcome } = result;
    if (!outcome.ok) throw new Error('rejected');
    expect(outcome.entries).toHaveLength(1);
    const entry = outcome.entries[0];
    expect(entry).toMatchObject({
      schemaVersion: 2,
      entryType: purpose,
      sourceType: 'movement',
      sourceId: uuid(0x500),
      deltaMinor: delta,
      currency: 'SAR',
      affectsBalance: true,
      inReports: false,
      reversesEntryId: null,
    });
    expect(walletBalance(result.state.entries, CASH)).toBe(10000 + delta);
  });

  it('revises by reversal and replacement, and voids back to the opening balance', () => {
    const recorded = apply(start(), command('movement.record', payload(purpose)));
    const revised = apply(
      recorded.state,
      command('movement.revise', payload(purpose, 1000), { expectedVersion: 0 }),
    );
    expect(revised.state.entries.map((e) => e.entryType)).toEqual([
      'OPENING',
      purpose,
      'REVERSAL',
      purpose,
    ]);
    expect(walletBalance(revised.state.entries, CASH)).toBe(10000 + movementDelta(purpose, 1000));

    const voided = apply(
      revised.state,
      command('movement.void', { movementId: uuid(0x500) }, { expectedVersion: 1 }),
    );
    expect(walletBalance(voided.state.entries, CASH)).toBe(10000);
    expect(voided.state.movements.get(uuid(0x500))).toMatchObject({ status: 'void', version: 2 });
    // Earlier entries stay as they were: the log only grows.
    expect(voided.state.entries.slice(0, 4)).toEqual(revised.state.entries);
  });
});

describe('movement rules', () => {
  it('moves to another wallet on revise', () => {
    const recorded = apply(start(), command('movement.record', payload('ASSET_BUY')));
    const moved = apply(
      recorded.state,
      command('movement.revise', payload('ASSET_BUY', 3000, { walletId: uuid(2) }), {
        expectedVersion: 0,
      }),
    );
    expect(walletBalance(moved.state.entries, CASH)).toBe(10000);
    expect(walletBalance(moved.state.entries, uuid(2))).toBe(-3000);
  });

  it('replays the same key once and rejects it with different content', () => {
    const c = command('movement.record', payload('ASSET_BUY'));
    const first = apply(start(), c);
    const replay = applyLedgerCommand(first.state, c, ids);
    expect(replay.replayed).toBe(true);
    expect(replay.state).toBe(first.state);
    const reused = applyLedgerCommand(
      first.state,
      { ...c, payload: { ...c.payload, amountMinor: 1 } },
      ids,
    );
    expect(reused.outcome).toMatchObject({ ok: false, code: 'IDEMPOTENCY_REPLAY' });
  });

  it('rejects a stale version and changes nothing', () => {
    const recorded = apply(start(), command('movement.record', payload('ASSET_BUY')));
    for (const c of [
      command('movement.revise', payload('ASSET_BUY', 1), { expectedVersion: 7 }),
      command('movement.void', { movementId: uuid(0x500) }, { expectedVersion: 7 }),
    ]) {
      const result = applyLedgerCommand(recorded.state, c, ids);
      expect(result.outcome).toMatchObject({ ok: false, code: 'VERSION_CONFLICT' });
      expect(result.state).toBe(recorded.state);
    }
  });

  it('rejects a duplicate id, a void of a void, and unknown records', () => {
    const recorded = apply(start(), command('movement.record', payload('ASSET_BUY')));
    expect(
      applyLedgerCommand(recorded.state, command('movement.record', payload('ASSET_BUY')), ids)
        .outcome,
    ).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });
    const voided = apply(
      recorded.state,
      command('movement.void', { movementId: uuid(0x500) }, { expectedVersion: 0 }),
    );
    expect(
      applyLedgerCommand(
        voided.state,
        command('movement.void', { movementId: uuid(0x500) }, { expectedVersion: 1 }),
        ids,
      ).outcome,
    ).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });
    expect(
      applyLedgerCommand(
        voided.state,
        command('movement.void', { movementId: uuid(0x501) }, { expectedVersion: 0 }),
        ids,
      ).outcome,
    ).toMatchObject({ ok: false, code: 'NOT_FOUND' });
  });

  it('protects archived and missing wallets, but a void still reverses on an archived wallet', () => {
    const archived = emptyLedger([wallet(1, 'SAR', true)]);
    expect(
      applyLedgerCommand(archived, command('movement.record', payload('ASSET_BUY')), ids).outcome,
    ).toMatchObject({ ok: false, code: 'VALIDATION_ERROR' });
    expect(
      applyLedgerCommand(
        ledger('SAR'),
        command('movement.record', payload('ASSET_BUY', 1, { walletId: uuid(9) })),
        ids,
      ).outcome,
    ).toMatchObject({ ok: false, code: 'NOT_FOUND' });

    const recorded = apply(start(), command('movement.record', payload('ASSET_BUY')));
    const wallets = new Map(recorded.state.wallets);
    wallets.set(CASH, wallet(1, 'SAR', true));
    const voided = apply(
      { ...recorded.state, wallets },
      command('movement.void', { movementId: uuid(0x500) }, { expectedVersion: 0 }),
    );
    expect(walletBalance(voided.state.entries, CASH)).toBe(10000);
  });

  it('warns on a negative balance without blocking it (ADR-002)', () => {
    const { outcome } = apply(start(), command('movement.record', payload('ASSET_BUY', 20000)));
    expect(outcome).toMatchObject({
      warnings: [{ code: 'NEGATIVE_BALANCE', walletId: CASH, balanceMinor: -10000 }],
    });
  });

  it('rejects an overflow and leaves the state unchanged', () => {
    const recorded = apply(
      start(),
      command('movement.record', payload('DEBT_BORROW', Number.MAX_SAFE_INTEGER - 10000)),
    );
    const result = applyLedgerCommand(
      recorded.state,
      command('movement.record', payload('DEBT_BORROW', 1, { movementId: uuid(0x501) })),
      ids,
    );
    expect(result.outcome.ok).toBe(false);
    expect(result.state).toBe(recorded.state);
  });

  it.each([
    ['JPY', 1500],
    ['KWD', 1234],
    ['SAR', 1999],
  ] as const)('keeps exact minor units in %s', (currency, amount) => {
    const result = apply(
      ledger(currency),
      command('movement.record', payload('HOLDING_SELL', amount)),
    );
    expect(result.state.movements.get(uuid(0x500))).toMatchObject({
      currency,
      amountMinor: amount,
    });
    expect(walletBalance(result.state.entries, CASH)).toBe(amount);
  });

  it('never adds a transaction, whatever the sequence, so reports cannot include it', () => {
    let state = start();
    state = apply(state, expense(0x400, 1, 700)).state;
    const before = [...state.transactions.values()];
    state = apply(state, command('movement.record', payload('ASSET_BUY'))).state;
    state = apply(
      state,
      command('movement.revise', payload('HOLDING_BUY', 900), { expectedVersion: 0 }),
    ).state;
    state = apply(
      state,
      command('movement.void', { movementId: uuid(0x500) }, { expectedVersion: 1 }),
    ).state;
    expect([...state.transactions.values()]).toEqual(before);
    expect(
      [...state.transactions.values()].filter((t) => countsInReports(t, DEFAULT_REPORTING)),
    ).toHaveLength(1);
    expect(state.entries.filter((e) => e.sourceType === 'movement' && e.inReports)).toEqual([]);
    expect(state.movements.get(uuid(0x500))?.ownerId).toBe(OWNER);
  });

  it('AT-08, R1 domain part (ADR-004, ADR-019): a partial repayment moves cash once and is never income or expense', () => {
    // Borrow 500.00, then repay 200.00 of it. Debt screens and the remaining-debt figure are
    // EP-016 (R2, DECISIONS.md 2026-11-15, D2); here only the ledger effect is checked.
    let state = start();
    state = apply(
      state,
      command('movement.record', payload('DEBT_BORROW', 50000, { movementId: uuid(0x601) })),
    ).state;
    state = apply(
      state,
      command(
        'movement.record',
        payload('DEBT_REPAYMENT_OUT', 20000, { movementId: uuid(0x602) }),
        { key: uuid(0x6ff) },
      ),
    ).state;
    expect(walletBalance(state.entries, CASH)).toBe(10000 + 50000 - 20000);
    const movementEntries = state.entries.filter((e) => e.sourceType === 'movement');
    expect(movementEntries.map((e) => [e.entryType, e.deltaMinor, e.inReports])).toEqual([
      ['DEBT_BORROW', 50000, false],
      ['DEBT_REPAYMENT_OUT', -20000, false],
    ]);
    expect(state.transactions.size).toBe(0);
    // A retry of the repayment posts nothing more.
    const retry = applyLedgerCommand(
      state,
      command(
        'movement.record',
        payload('DEBT_REPAYMENT_OUT', 20000, { movementId: uuid(0x602) }),
        { key: uuid(0x6ff) },
      ),
      ids,
    );
    expect(retry.replayed).toBe(true);
    expect(retry.state.entries).toEqual(state.entries);
  });

  it('keeps the balance equal to the record model over generated sequences', () => {
    for (let seed = 1; seed <= 30; seed++) {
      let state = start();
      let x = seed;
      const next = (limit: number) => {
        x = (x * 48271) % 2147483647;
        return x % limit;
      };
      const live = new Map<string, number>();
      let id = 0x1000;
      for (let step = 0; step < 40; step++) {
        const [existing, version] = [...live.entries()][next(Math.max(live.size, 1))] ?? [];
        const choice = next(3);
        const purpose = MOVEMENT_PURPOSES[next(8)] as MovementPurpose;
        const amount = 1 + next(5000);
        if (choice === 0 || existing === undefined || version === undefined) {
          const movementId = uuid(id++);
          state = apply(
            state,
            command('movement.record', payload(purpose, amount, { movementId })),
          ).state;
          live.set(movementId, 0);
        } else if (choice === 1) {
          state = apply(
            state,
            command('movement.revise', payload(purpose, amount, { movementId: existing }), {
              expectedVersion: version,
            }),
          ).state;
          live.set(existing, version + 1);
        } else {
          state = apply(
            state,
            command('movement.void', { movementId: existing }, { expectedVersion: version }),
          ).state;
          live.delete(existing);
        }
        let model = 10000;
        for (const m of state.movements.values()) {
          if (m.status === 'posted') model += movementDelta(m.purpose, m.amountMinor);
        }
        expect(walletBalance(state.entries, CASH)).toBe(model);
      }
    }
  });
});
