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
  {
    // EP-007: wallets gain type, icon and sortOrder; categories gain color, sortOrder and
    // seedKey. Existing rows keep their data; sortOrder follows creation (id) order.
    version: 2,
    sql: `
UPDATE wallets SET data = json_set(data,
  '$.type', 'other',
  '$.icon', json('null'),
  '$.sortOrder', (SELECT count(*) FROM wallets w2 WHERE w2.owner_id = wallets.owner_id AND w2.id < wallets.id),
  '$.schemaVersion', 2)
WHERE json_extract(data, '$.schemaVersion') = 1;
UPDATE categories SET data = json_set(data,
  '$.color', json('null'),
  '$.seedKey', json('null'),
  '$.sortOrder', (SELECT count(*) FROM categories c2
    WHERE c2.owner_id = categories.owner_id
      AND json_extract(c2.data, '$.kind') = json_extract(categories.data, '$.kind')
      AND c2.id < categories.id),
  '$.schemaVersion', 2)
WHERE json_extract(data, '$.schemaVersion') = 1;
`,
  },
  {
    // EP-008: profiles gain an optional name (S01). Existing profiles get null.
    version: 3,
    sql: `
UPDATE profile SET data = json_set(data, '$.name', json('null'), '$.schemaVersion', 2)
WHERE json_type(data, '$.name') IS NULL;
`,
  },
  {
    // EP-010: transactions gain an optional priority (FR-003). Existing rows get null.
    version: 4,
    sql: `
UPDATE transactions SET data = json_set(data, '$.priority', json('null'), '$.schemaVersion', 2)
WHERE json_type(data, '$.priority') IS NULL;
`,
  },
  {
    // EP-015: transaction templates (S12/S13). A new table; existing data is untouched.
    version: 5,
    sql: `
CREATE TABLE IF NOT EXISTS templates (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS templates_owner ON templates (owner_id, id);
`,
  },
  {
    // EP-013: budgets (S08/S09, ADR-006). A new table; existing data is untouched.
    version: 6,
    sql: `
CREATE TABLE IF NOT EXISTS budgets (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS budgets_owner ON budgets (owner_id, id);
`,
  },
  {
    // EP-035: capital movements (ADR-019). A new table. Ledger entries keep their type in the
    // JSON data column, so the new entry types change no existing row.
    version: 7,
    sql: `
CREATE TABLE IF NOT EXISTS movements (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  wallet_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS movements_owner ON movements (owner_id, id);
CREATE INDEX IF NOT EXISTS movements_wallet ON movements (wallet_id, occurred_at);
`,
  },
  {
    // EP-036: record links (ADR-020) and the append-only modification history (OD-40). Two new
    // tables; existing data is untouched.
    version: 8,
    sql: `
CREATE TABLE IF NOT EXISTS record_links (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  source_id TEXT NOT NULL,
  target_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS record_links_owner ON record_links (owner_id, id);
CREATE INDEX IF NOT EXISTS record_links_source ON record_links (source_id);
CREATE INDEX IF NOT EXISTS record_links_target ON record_links (target_id);

CREATE TABLE IF NOT EXISTS record_revisions (
  seq INTEGER PRIMARY KEY AUTOINCREMENT,
  id TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL,
  record_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS record_revisions_record ON record_revisions (record_id, seq);
CREATE TRIGGER IF NOT EXISTS record_revisions_no_update BEFORE UPDATE ON record_revisions
BEGIN SELECT RAISE(ABORT, 'record revisions are immutable'); END;
CREATE TRIGGER IF NOT EXISTS record_revisions_no_delete BEFORE DELETE ON record_revisions
BEGIN SELECT RAISE(ABORT, 'record revisions are immutable'); END;
`,
  },
  {
    // EP-063: refunds (ADR-025). A new table. Ledger entries keep their type in the JSON data
    // column, so the new entry type changes no existing row.
    version: 9,
    sql: `
CREATE TABLE IF NOT EXISTS refunds (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  wallet_id TEXT NOT NULL,
  occurred_at TEXT NOT NULL,
  original_transaction_id TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS refunds_owner ON refunds (owner_id, id);
CREATE INDEX IF NOT EXISTS refunds_wallet ON refunds (wallet_id, occurred_at);
CREATE INDEX IF NOT EXISTS refunds_original ON refunds (original_transaction_id);
`,
  },
  {
    // EP-037: daily wallet totals (ADR-037), derived from the ledger. Empty here: the first read
    // fills them in one transaction. Existing rows are untouched.
    version: 10,
    sql: `
CREATE TABLE IF NOT EXISTS wallet_day_totals (
  owner_id TEXT NOT NULL,
  wallet_id TEXT NOT NULL,
  local_date TEXT NOT NULL,
  balance_delta_minor INTEGER NOT NULL,
  entry_count INTEGER NOT NULL CHECK (entry_count > 0),
  PRIMARY KEY (owner_id, wallet_id, local_date)
) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS refunds_occurred ON refunds (owner_id, occurred_at);
`,
  },
  {
    // EP-018: recurring rules, their versions and occurrences (ADR-016, ADR-027). New tables;
    // existing data is untouched.
    version: 11,
    sql: `
CREATE TABLE IF NOT EXISTS recurring_rules (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS recurring_rules_owner ON recurring_rules (owner_id, id);

CREATE TABLE IF NOT EXISTS recurring_rule_versions (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  rule_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS recurring_rule_versions_owner ON recurring_rule_versions (owner_id, id);
CREATE INDEX IF NOT EXISTS recurring_rule_versions_rule ON recurring_rule_versions (rule_id);

CREATE TABLE IF NOT EXISTS recurring_occurrences (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  rule_id TEXT NOT NULL,
  scheduled_date TEXT NOT NULL,
  status TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS recurring_occurrences_owner ON recurring_occurrences (owner_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS recurring_occurrences_rule
  ON recurring_occurrences (owner_id, rule_id, scheduled_date);
CREATE INDEX IF NOT EXISTS recurring_occurrences_status
  ON recurring_occurrences (owner_id, status, scheduled_date);
`,
  },
  {
    // EP-030: manual exchange rates (ADR-038). A new table; existing data is untouched.
    version: 12,
    sql: `
CREATE TABLE IF NOT EXISTS exchange_rates (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS exchange_rates_owner ON exchange_rates (owner_id, id);
`,
  },
  {
    // EP-021: device-only sync state (outbox, parked conflicts, held rows). A new table;
    // existing data is untouched.
    version: 13,
    sql: `
CREATE TABLE IF NOT EXISTS sync_items (
  kind TEXT NOT NULL,
  key TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data)),
  PRIMARY KEY (kind, key)
);
`,
  },
  {
    // EP-016: people, debts and debt payments (ADR-004, ADR-028). New tables; existing data is
    // untouched.
    version: 14,
    sql: `
CREATE TABLE IF NOT EXISTS people (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS people_owner ON people (owner_id, id);

CREATE TABLE IF NOT EXISTS debts (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS debts_owner ON debts (owner_id, id);

CREATE TABLE IF NOT EXISTS debt_settlements (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  debt_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS debt_settlements_owner ON debt_settlements (owner_id, id);
CREATE INDEX IF NOT EXISTS debt_settlements_debt ON debt_settlements (debt_id);
`,
  },
  {
    // EP-094: bill photos, device only (ADR-042). The image bytes are files outside the
    // database. A new table; existing data is untouched.
    version: 15,
    sql: `
CREATE TABLE IF NOT EXISTS attachments (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  subject_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS attachments_owner ON attachments (owner_id, id);
CREATE INDEX IF NOT EXISTS attachments_subject ON attachments (subject_id);
`,
  },
  {
    // EP-095: savings goals and amounts set aside for them (ADR-041). New tables; existing
    // data is untouched.
    version: 16,
    sql: `
CREATE TABLE IF NOT EXISTS goals (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS goals_owner ON goals (owner_id, id);

CREATE TABLE IF NOT EXISTS goal_entries (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  goal_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS goal_entries_owner ON goal_entries (owner_id, id);
CREATE INDEX IF NOT EXISTS goal_entries_goal ON goal_entries (goal_id);
`,
  },
  {
    // EP-039: tags and events (ADR-045). New tables; existing data is untouched. Their links
    // are rows of record_links, which already has its indexes (EP-036).
    version: 17,
    sql: `
CREATE TABLE IF NOT EXISTS tags (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS tags_owner ON tags (owner_id, id);

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS events_owner ON events (owner_id, id);
`,
  },
  {
    // EP-053: Home preferences, one record per dashboard and form factor (Batch 8, D4). A new
    // table; existing data is untouched.
    version: 18,
    sql: `
CREATE TABLE IF NOT EXISTS dashboard_preferences (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS dashboard_preferences_owner ON dashboard_preferences (owner_id, id);
`,
  },
  {
    // EP-038 PR B: repayment schedule versions and their items (ADR-021, ADR-030). New tables;
    // existing data is untouched.
    version: 19,
    sql: `
CREATE TABLE IF NOT EXISTS debt_schedule_versions (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  debt_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS debt_schedule_versions_owner ON debt_schedule_versions (owner_id, id);
CREATE INDEX IF NOT EXISTS debt_schedule_versions_debt ON debt_schedule_versions (debt_id);
CREATE TABLE IF NOT EXISTS debt_schedule_items (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  debt_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS debt_schedule_items_owner ON debt_schedule_items (owner_id, id);
CREATE INDEX IF NOT EXISTS debt_schedule_items_debt ON debt_schedule_items (debt_id);
`,
  },
  {
    // EP-040 and EP-041: member budgets, payment cards, wallet details and the household
    // (Batch 11, D6, D12, option A). New tables only; existing data and shapes are untouched.
    // One details record per wallet: its id is derived from the wallet's, and wallet_id is unique.
    version: 20,
    sql: `
CREATE TABLE IF NOT EXISTS member_budgets (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  person_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS member_budgets_owner ON member_budgets (owner_id, id);
CREATE INDEX IF NOT EXISTS member_budgets_person ON member_budgets (person_id);
CREATE TABLE IF NOT EXISTS payment_cards (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  wallet_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS payment_cards_owner ON payment_cards (owner_id, id);
CREATE INDEX IF NOT EXISTS payment_cards_wallet ON payment_cards (wallet_id);
CREATE TABLE IF NOT EXISTS wallet_details (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  wallet_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS wallet_details_owner ON wallet_details (owner_id, id);
CREATE UNIQUE INDEX IF NOT EXISTS wallet_details_wallet ON wallet_details (wallet_id);
CREATE TABLE IF NOT EXISTS household (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE UNIQUE INDEX IF NOT EXISTS household_owner ON household (owner_id);
`,
  },
  {
    // EP-017: purchases paid from several wallets and receipts (ADR-022, ADR-052). New tables and
    // one partial index on the payments' optional `groupId`; no existing row or shape changes.
    version: 21,
    sql: `
CREATE TABLE IF NOT EXISTS transaction_groups (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS transaction_groups_owner ON transaction_groups (owner_id, id);
CREATE TABLE IF NOT EXISTS receipts (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  subject_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS receipts_owner ON receipts (owner_id, id);
CREATE INDEX IF NOT EXISTS receipts_subject ON receipts (subject_id);
CREATE INDEX IF NOT EXISTS transactions_group ON transactions (json_extract(data, '$.groupId'))
  WHERE json_extract(data, '$.groupId') IS NOT NULL;
`,
  },
  {
    // EP-045: merchants and products (ADR-053). New tables only; no existing row or shape changes.
    version: 22,
    sql: `
CREATE TABLE IF NOT EXISTS merchants (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS merchants_owner ON merchants (owner_id, id);
CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS products_owner ON products (owner_id, id);
`,
  },
  {
    // EP-042 part 1: assets, their valuations and ownership changes (ADR-019, ADR-023). New tables
    // only; no existing row or shape changes.
    version: 23,
    sql: `
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS assets_owner ON assets (owner_id, id);
CREATE TABLE IF NOT EXISTS asset_valuations (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  asset_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS asset_valuations_owner ON asset_valuations (owner_id, id);
CREATE INDEX IF NOT EXISTS asset_valuations_asset ON asset_valuations (asset_id);
CREATE TABLE IF NOT EXISTS asset_ownership (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  asset_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS asset_ownership_owner ON asset_ownership (owner_id, id);
CREATE INDEX IF NOT EXISTS asset_ownership_asset ON asset_ownership (asset_id);
`,
  },
  {
    // EP-042 part 2: damage records (ADR-029). A new table only; co-owner shares, part sales and
    // depreciation are optional fields in the existing records' data (ADR-018).
    version: 24,
    sql: `
CREATE TABLE IF NOT EXISTS asset_events (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  asset_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS asset_events_owner ON asset_events (owner_id, id);
CREATE INDEX IF NOT EXISTS asset_events_asset ON asset_events (asset_id);
`,
  },
  {
    // EP-043: gold holdings, their trades and manual prices (ADR-031). New tables only; investment
    // tracking is an optional field in the wallet's data (ADR-018).
    version: 25,
    sql: `
CREATE TABLE IF NOT EXISTS holdings (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS holdings_owner ON holdings (owner_id, id);
CREATE TABLE IF NOT EXISTS holding_trades (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  holding_id TEXT NOT NULL,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS holding_trades_owner ON holding_trades (owner_id, id);
CREATE INDEX IF NOT EXISTS holding_trades_holding ON holding_trades (holding_id);
CREATE TABLE IF NOT EXISTS holding_prices (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS holding_prices_owner ON holding_prices (owner_id, id);
`,
  },
  {
    // EP-103: the profile settings that sync, one record per profile (Release 2 plan, D8). A new
    // empty table; the settings each device already holds stay where they are.
    version: 26,
    sql: `
CREATE TABLE IF NOT EXISTS profile_settings (
  id TEXT PRIMARY KEY NOT NULL,
  owner_id TEXT NOT NULL,
  version INTEGER NOT NULL CHECK (version >= 0),
  deleted_at TEXT,
  data TEXT NOT NULL CHECK (json_valid(data))
);
CREATE INDEX IF NOT EXISTS profile_settings_owner ON profile_settings (owner_id, id);
`,
  },
];
