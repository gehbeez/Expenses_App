// EP-021: outbox ordering (D5) and back-off (D8), without the network.
import { describe, expect, it } from 'vitest';
import type { OutboxItem, SyncItem } from '@expense-planner/data-access';
import { backoffDelay, sendable } from '../src/index.ts';

function item(key: string, touches: string[], status: OutboxItem['status'] = 'pending'): SyncItem {
  const data: OutboxItem = {
    change: {
      key: `change:${key}`,
      kind: 'change',
      command: null,
      ids: [],
      records: [],
      entries: [],
      revisions: [],
      processed: [],
    },
    status,
    touches,
    bases: {},
  };
  return { kind: 'outbox', key, data };
}

describe('sendable (D5)', () => {
  it('keeps order, and holds back only later changes to a parked record', () => {
    const items = [
      item('1', ['wallets:a']),
      item('2', ['wallets:b'], 'parked'),
      item('3', ['wallets:b', 'transactions:t']),
      item('4', ['transactions:t']),
      item('5', ['wallets:c']),
    ];
    expect(sendable(items, 10).map((i) => i.key)).toEqual(['1', '5']);
  });

  it('stops at the batch size', () => {
    const items = ['1', '2', '3'].map((k) => item(k, [`wallets:${k}`]));
    expect(sendable(items, 2).map((i) => i.key)).toEqual(['1', '2']);
  });
});

describe('backoffDelay (D8)', () => {
  it('waits 5 s, 30 s, 2 min, then 5 min', () => {
    expect([1, 2, 3, 4, 9].map(backoffDelay)).toEqual([5_000, 30_000, 120_000, 300_000, 300_000]);
  });
});
