import type { CurrencyCode, LedgerCommand, Wallet } from '@expense-planner/contracts';
import type { ApplyResult, IdGenerator, LedgerState, LedgerSuccess } from '../src/index.ts';
import { applyLedgerCommand } from '../src/index.ts';

export const uuid = (n: number): string =>
  `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;

export const OWNER = uuid(0xa0);
export const DEVICE = uuid(0xd0);
export const ISSUED_AT = '2026-11-02T09:00:00.000Z';
export const WHEN = {
  occurredAt: '2026-11-01T09:00:00.000Z',
  occurredTz: 'Asia/Riyadh',
  occurredLocalDate: '2026-11-01',
};

/** Deterministic IDs for entries; record IDs come from the commands. */
export function sequentialIds(start = 0x100000): IdGenerator {
  let next = start;
  return { newId: () => uuid(next++) };
}

export function wallet(n: number, currency: CurrencyCode, archived = false): Wallet {
  return {
    id: uuid(n),
    ownerId: OWNER,
    createdAt: ISSUED_AT,
    updatedAt: ISSUED_AT,
    schemaVersion: 1,
    version: 0,
    deletedAt: null,
    deviceId: DEVICE,
    name: `Wallet ${n}`,
    currency,
    type: 'cash',
    icon: null,
    sortOrder: n,
    archivedAt: archived ? ISSUED_AT : null,
  };
}

let keys = 0x200000;

type Of<T extends LedgerCommand['type']> = Extract<LedgerCommand, { type: T }>;

export function command<T extends LedgerCommand['type']>(
  type: T,
  payload: Of<T>['payload'],
  options: { expectedVersion?: number; key?: string } = {},
): Of<T> {
  const envelope = {
    idempotencyKey: options.key ?? uuid(keys++),
    actorId: OWNER,
    deviceId: DEVICE,
    issuedAt: ISSUED_AT,
    ...(options.expectedVersion === undefined ? {} : { expectedVersion: options.expectedVersion }),
  };
  return { ...envelope, type, payload } as Of<T>;
}

export const expense = (id: number, walletN: number, amountMinor: number, extra = {}) =>
  command('transaction.record', {
    transactionId: uuid(id),
    kind: 'expense',
    walletId: uuid(walletN),
    categoryId: null,
    amountMinor,
    note: null,
    priority: null,
    affectsBalance: true,
    inReports: true,
    ...WHEN,
    ...extra,
  });

export const opening = (walletN: number, amountMinor: number) =>
  command('wallet.postOpening', { walletId: uuid(walletN), amountMinor, ...WHEN });

export function transferPayload(
  id: number,
  from: number,
  to: number,
  sourceAmountMinor: number,
  destinationAmountMinor = sourceAmountMinor,
  extra: Partial<Of<'transfer.record'>['payload']> = {},
): Of<'transfer.record'>['payload'] {
  return {
    transferId: uuid(id),
    sourceWalletId: uuid(from),
    destinationWalletId: uuid(to),
    sourceAmountMinor,
    destinationAmountMinor,
    rate: null,
    note: null,
    fee: null,
    ...WHEN,
    ...extra,
  };
}

/** Applies a command and fails the test if it is rejected. */
export function ok(
  state: LedgerState,
  cmd: LedgerCommand,
  ids: IdGenerator,
): { state: LedgerState; outcome: LedgerSuccess; result: ApplyResult } {
  const result = applyLedgerCommand(state, cmd, ids);
  if (!result.outcome.ok) {
    throw new Error(`${cmd.type} rejected: ${result.outcome.code} ${result.outcome.message}`);
  }
  return { state: result.state, outcome: result.outcome, result };
}

export function failureCode(state: LedgerState, cmd: LedgerCommand, ids: IdGenerator): string {
  const { outcome, state: after } = applyLedgerCommand(state, cmd, ids);
  if (after !== state) throw new Error('a rejected command must not change the state');
  return outcome.ok ? 'accepted' : outcome.code;
}
