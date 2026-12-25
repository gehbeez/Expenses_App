// EP-021: CloudReader and apply_push over PostgREST with the service role, for the sync-push
// function. Plain fetch, no SDK, so it runs in Deno and Node alike. Every query is limited to
// one account (`owner`), except `owners`, which looks for ids held by any account.
import type {
  AssetOwnership,
  Holding,
  HoldingTrade,
  LedgerEntry,
  Refund,
  DebtSettlement,
  SyncRefusal,
  SyncTable,
  Transaction,
  Uuid,
  Wallet,
} from '@expense-planner/contracts';
import { SyncRefusalSchema, cloudTableOf } from '@expense-planner/contracts';
import type { CloudReader, PushWrites } from './server.ts';

/** EP-023 (D7): what one push came to, counted per hour for sync health. */
export type PushOutcome =
  | 'accepted'
  | 'replay'
  | 'conflict'
  | 'rejected'
  | 'suspended'
  | 'adminAccount'
  | 'formatTooOld'
  | 'retryLater';

export interface ServiceConfig {
  url: string;
  serviceKey: string;
  fetch?: typeof fetch;
}

type Row = Record<string, unknown> & { id: Uuid; version: number };

export class PostgrestService {
  private readonly fetchFn: typeof fetch;

  constructor(private readonly config: ServiceConfig) {
    this.fetchFn = config.fetch ?? fetch;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      apikey: this.config.serviceKey,
      Authorization: `Bearer ${this.config.serviceKey}`,
      'Content-Type': 'application/json',
      ...extra,
    };
  }

  async select<T>(table: string, query: string): Promise<T[]> {
    const rows: T[] = [];
    const size = 1000;
    for (let offset = 0; ; offset += size) {
      const response = await this.fetchFn(`${this.config.url}/rest/v1/${table}?${query}`, {
        headers: this.headers({ Range: `${offset}-${offset + size - 1}`, 'Range-Unit': 'items' }),
      });
      if (!response.ok)
        throw new Error(`select ${table}: ${response.status} ${await response.text()}`);
      const page = (await response.json()) as T[];
      rows.push(...page);
      if (page.length < size) return rows;
    }
  }

  async rpc<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const response = await this.fetchFn(`${this.config.url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(args),
    });
    const text = await response.text();
    if (!response.ok) throw new RpcError(name, response.status, text);
    return (text === '' ? null : JSON.parse(text)) as T;
  }

  reader(owner: Uuid): CloudReader {
    const own = `owner_id=eq.${owner}`;
    const data = async <T>(table: string, filter: string): Promise<T[]> =>
      (await this.select<{ data: T }>(table, `select=data&${own}&${filter}&order=server_seq`)).map(
        (r) => r.data,
      );
    return {
      get: async (table: SyncTable, id: Uuid) =>
        (await data<Row>(cloudTableOf(table), `id=eq.${id}`))[0] ?? null,
      wallets: () => data<Wallet>('wallets', 'id=not.is.null'),
      entriesOf: (sourceId) => data<LedgerEntry>('ledger_entries', `source_id=eq.${sourceId}`),
      refundsOf: (id) => data<Refund>('refunds', `original_transaction_id=eq.${id}`),
      refundsAgainstDebt: (id) => data<Refund>('refunds', `data->>againstDebtId=eq.${id}`),
      settlementsOf: (id) => data<DebtSettlement>('debt_settlements', `debt_id=eq.${id}`),
      groupPayments: (id) => data<Transaction>('transactions', `group_id=eq.${id}`),
      assetOwnership: (id) => data<AssetOwnership>('asset_ownership', `data->>assetId=eq.${id}`),
      holdings: () => data<Holding>('holdings', 'id=not.is.null'),
      holdingTrades: () => data<HoldingTrade>('holding_trades', 'id=not.is.null'),
      transactionsAt: (at) =>
        data<Transaction>('transactions', `occurred_at=eq.${encodeURIComponent(at)}`),
      balances: async () => {
        const rows = await this.rpc<{ wallet_id: Uuid; balance: number }[]>(
          'sync_wallet_balances',
          {
            owner,
          },
        );
        return new Map(rows.map((r) => [r.wallet_id, Number(r.balance)]));
      },
      processed: async (key) => {
        const rows = await this.select<{ data: { fingerprint?: string } }>(
          'processed_commands',
          `select=data&${own}&key=eq.${encodeURIComponent(key)}`,
        );
        return rows[0]?.data.fingerprint ?? null;
      },
      owners: async (cloudTable, ids) => {
        const found = new Map<Uuid, 'own' | 'other'>();
        for (let i = 0; i < ids.length; i += 100) {
          const chunk = ids.slice(i, i + 100);
          const rows = await this.select<{ id: Uuid; owner_id: Uuid }>(
            cloudTable,
            `select=id,owner_id&id=in.(${chunk.join(',')})`,
          );
          for (const r of rows) found.set(r.id, r.owner_id === owner ? 'own' : 'other');
        }
        return found;
      },
    };
  }

  watermark(owner: Uuid): Promise<number> {
    return this.rpc<number>('sync_watermark', { owner }).then(Number);
  }

  /** -1: the account's data moved since `expected` (D4). */
  applyPush(owner: Uuid, expected: number, writes: PushWrites): Promise<number> {
    return this.rpc<number>('apply_push', { owner, expected_seq: expected, writes }).then(Number);
  }

  /** EP-023 (D6, D9): why the account may not sync, or null. */
  async pushGate(owner: Uuid): Promise<SyncRefusal | null> {
    const refusal = await this.rpc<string | null>('ep_push_gate', { owner });
    const parsed = SyncRefusalSchema.safeParse(refusal);
    return parsed.success ? parsed.data : null;
  }

  /** EP-023 (D7): one push's outcome for sync health. Holds no record data. */
  recordPush(owner: Uuid, outcome: PushOutcome, code: string | null): Promise<void> {
    return this.rpc<null>('ep_record_push', {
      p_owner: owner,
      p_outcome: outcome,
      p_code: code,
    }).then(() => undefined);
  }

  async minDataFormat(): Promise<number> {
    const [row] = await this.select<{ min_data_format: number }>(
      'sync_config',
      'select=min_data_format',
    );
    return row?.min_data_format ?? 1;
  }
}

export class RpcError extends Error {
  constructor(
    readonly fn: string,
    readonly status: number,
    readonly body: string,
  ) {
    super(`${fn}: ${status} ${body}`);
  }
}
