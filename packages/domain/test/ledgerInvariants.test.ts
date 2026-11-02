import { describe, expect, it } from 'vitest';
import type { LedgerCommand } from '@expense-planner/contracts';
import { applyLedgerCommand, emptyLedger, walletBalance, type LedgerState } from '../src/index.ts';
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

/** Small seeded PRNG so every run is reproducible (Math.random is banned in domain). */
function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WALLETS = [1, 2, 3]; // SAR, SAR, USD
const OPENINGS = new Map([
  [uuid(1), 50000],
  [uuid(2), 0],
  [uuid(3), 20000],
]);

/** Balance from the current records alone, independent of how reversals were posted. */
function modelBalance(state: LedgerState, walletId: string): number {
  let total = OPENINGS.get(walletId) ?? 0;
  for (const e of state.entries) {
    if (e.walletId === walletId && e.entryType === 'ADJUSTMENT') total += e.deltaMinor;
  }
  for (const t of state.transactions.values()) {
    if (t.status === 'posted' && t.walletId === walletId && t.affectsBalance) {
      total += t.kind === 'income' ? t.amountMinor : -t.amountMinor;
    }
  }
  for (const t of state.transfers.values()) {
    if (t.status !== 'posted') continue;
    if (t.sourceWalletId === walletId) total -= t.sourceAmountMinor;
    if (t.destinationWalletId === walletId) total += t.destinationAmountMinor;
  }
  return total;
}

function fail(message: string): never {
  throw new Error(`invariant broken: ${message}`);
}

function checkInvariants(before: LedgerState, after: LedgerState): void {
  // Append-only: earlier entries are the same objects, unchanged.
  for (let i = 0; i < before.entries.length; i++) {
    if (after.entries[i] !== before.entries[i]) fail(`entry ${i} was replaced`);
  }
  // Balances match the model built from current records.
  for (const w of WALLETS) {
    const actual = walletBalance(after.entries, uuid(w));
    const expected = modelBalance(after, uuid(w));
    if (actual !== expected) fail(`wallet ${w} balance ${actual}, model ${expected}`);
  }
  // Each reversal cancels exactly one earlier entry, exactly once.
  const byId = new Map(after.entries.map((e) => [e.id, e]));
  const reversed = new Set<string>();
  for (const e of after.entries) {
    if (e.entryType !== 'REVERSAL' || e.reversesEntryId === null) continue;
    const original = byId.get(e.reversesEntryId);
    if (!original) fail(`reversal ${e.id} points nowhere`);
    if (e.deltaMinor + original.deltaMinor !== 0) fail(`reversal ${e.id} is not an exact negation`);
    if (reversed.has(original.id)) fail(`entry ${original.id} reversed twice`);
    reversed.add(original.id);
  }
  // Posted records have their postings; void records have none.
  const active = new Map<string, number[]>();
  for (const e of after.entries) {
    if (e.entryType === 'REVERSAL' || reversed.has(e.id)) continue;
    active.set(e.sourceId, [...(active.get(e.sourceId) ?? []), e.deltaMinor]);
  }
  for (const t of after.transactions.values()) {
    const n = active.get(t.id)?.length ?? 0;
    if (n !== (t.status === 'posted' ? 1 : 0)) fail(`transaction ${t.id} has ${n} active entries`);
  }
  for (const t of after.transfers.values()) {
    const legs = active.get(t.id) ?? [];
    if (legs.length !== (t.status === 'posted' ? 2 : 0))
      fail(`transfer ${t.id} has ${legs.length} legs`);
    const sameCurrency = t.sourceCurrency === t.destinationCurrency;
    if (t.status === 'posted' && sameCurrency && legs.reduce((a, b) => a + b, 0) !== 0) {
      fail(`same-currency transfer ${t.id} does not sum to zero`);
    }
  }
}

function randomRun(seed: number): { steps: number; replays: number; rejected: number } {
  const rnd = mulberry32(seed);
  const int = (max: number) => Math.floor(rnd() * max);
  const pick = <T>(items: readonly T[]): T | undefined => items[int(items.length)];
  const ids = sequentialIds();
  let nextRecord = 0x1000;

  let state = emptyLedger([wallet(1, 'SAR'), wallet(2, 'SAR'), wallet(3, 'USD')]);
  for (const [walletId, amount] of OPENINGS) {
    state = ok(state, opening(Number.parseInt(walletId.slice(-12), 16), amount), ids).state;
  }

  const history: LedgerCommand[] = [];
  let replays = 0;
  let rejected = 0;

  const transferInput = (id: number, version?: number) => {
    const [from, to] = [pick(WALLETS) ?? 1, pick(WALLETS) ?? 2];
    const amount = 1 + int(20000);
    const crossCurrency = (from === 3) !== (to === 3);
    const fee =
      rnd() < 0.3
        ? { transactionId: uuid(nextRecord++), amountMinor: 1 + int(500), categoryId: uuid(0xfee) }
        : null;
    const payload = transferPayload(id, from, to, amount, crossCurrency ? 1 + int(80000) : amount, {
      fee,
      rate: crossCurrency ? '3.75' : null,
    });
    return version === undefined
      ? command('transfer.record', payload)
      : command('transfer.revise', payload, { expectedVersion: version });
  };

  for (let step = 0; step < 40; step++) {
    const posted = [...state.transactions.values()].filter(
      (t) => t.status === 'posted' && t.transferId === null,
    );
    const transfers = [...state.transfers.values()].filter((t) => t.status === 'posted');
    const roll = int(9);
    let cmd: LedgerCommand | undefined;

    if (roll === 0 && history.length > 0) {
      const again = pick(history);
      if (again) {
        const result = applyLedgerCommand(state, again, ids);
        expect(result.replayed).toBe(true);
        expect(result.state).toBe(state);
        replays++;
        continue;
      }
    } else if (roll <= 2) {
      cmd = expense(nextRecord++, pick(WALLETS) ?? 1, 1 + int(30000), {
        kind: rnd() < 0.4 ? 'income' : 'expense',
        affectsBalance: rnd() < 0.8,
      });
    } else if (roll === 3 && posted.length > 0) {
      const t = pick(posted);
      if (t) {
        const stale = rnd() < 0.15;
        cmd = command(
          'transaction.revise',
          {
            ...expense(Number.parseInt(t.id.slice(-12), 16), pick(WALLETS) ?? 1, 1 + int(30000))
              .payload,
          },
          { expectedVersion: stale ? t.version + 1 : t.version },
        );
      }
    } else if (roll === 4 && posted.length > 0) {
      const t = pick(posted);
      if (t)
        cmd = command('transaction.void', { transactionId: t.id }, { expectedVersion: t.version });
    } else if (roll === 5) {
      cmd = transferInput(nextRecord++);
    } else if (roll === 6 && transfers.length > 0) {
      const t = pick(transfers);
      if (t) {
        const revise = transferInput(Number.parseInt(t.id.slice(-12), 16), t.version);
        cmd = revise;
      }
    } else if (roll === 7 && transfers.length > 0) {
      const t = pick(transfers);
      if (t) cmd = command('transfer.void', { transferId: t.id }, { expectedVersion: t.version });
    } else {
      const w = pick(WALLETS) ?? 1;
      cmd = command('wallet.adjustBalance', {
        walletId: uuid(w),
        targetBalanceMinor: int(100000) - 30000,
        ...WHEN,
      });
    }
    if (!cmd) continue;

    const before = state;
    const result = applyLedgerCommand(state, cmd, ids);
    if (result.outcome.ok) {
      history.push(cmd);
      state = result.state;
      checkInvariants(before, state);
    } else {
      // Rejections (stale versions, unequal same-currency legs, ...) change nothing.
      expect(result.state).toBe(before);
      rejected++;
    }
  }
  return { steps: 40, replays, rejected };
}

describe('ledger invariants over seeded random command sequences', () => {
  it('hold after every step in 500 runs', { timeout: 60_000 }, () => {
    let replays = 0;
    let rejected = 0;
    for (let seed = 1; seed <= 500; seed++) {
      const run = randomRun(seed);
      replays += run.replays;
      rejected += run.rejected;
    }
    // Make sure the generator really exercised replays and rejections.
    expect(replays).toBeGreaterThan(500);
    expect(rejected).toBeGreaterThan(100);
  });
});
