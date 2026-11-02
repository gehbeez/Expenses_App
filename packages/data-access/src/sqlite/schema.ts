import type { SqlMigration } from './driver.ts';

const recordTable = (name: string, extra = '') => `
CREATE TABLE ${name} (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  ${extra}
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX ${name}_owner ON ${name} (owner_id, id);`;

/**
 * Local SQLite schema. Records are stored as validated JSON documents with the columns
 * needed for lookups and blueprint §32 indexes. Ledger entries are append-only, enforced
 * by triggers as well as by the store API.
 */
export const SQLITE_MIGRATIONS: readonly SqlMigration[] = [
  {
    version: 1,
    sql: `
${recordTable('profile')}
${recordTable('wallets')}
${recordTable('categories')}
${recordTable('transactions', 'wallet_id TEXT NOT NULL, occurred_at TEXT NOT NULL, occurred_local_date TEXT NOT NULL,')}
CREATE INDEX transactions_occurred ON transactions (owner_id, occurred_at);
${recordTable('transfers', 'occurred_at TEXT NOT NULL,')}
CREATE INDEX transfers_occurred ON transfers (owner_id, occurred_at);

CREATE TABLE ledger_entries (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  wallet_id TEXT NOT NULL,
  source_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX ledger_entries_owner ON ledger_entries (owner_id, seq);
CREATE INDEX ledger_entries_wallet ON ledger_entries (wallet_id, occurred_at);
CREATE INDEX ledger_entries_source ON ledger_entries (source_id);
CREATE TRIGGER ledger_entries_no_update BEFORE UPDATE ON ledger_entries
BEGIN SELECT RAISE(ABORT, 'ledger entries are immutable'); END;
CREATE TRIGGER ledger_entries_no_delete BEFORE DELETE ON ledger_entries
BEGIN SELECT RAISE(ABORT, 'ledger entries are immutable'); END;

CREATE TABLE processed_commands (
  key TEXT PRIMARY KEY NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE TABLE meta (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL);
`,
  },
];
