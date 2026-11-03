import { parseLanguage, type Language, type LanguagePreferenceStore } from '@expense-planner/ui';
import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';

// Mobile language preference (ADR-013), in a small app-level SQLite database: the language
// is needed at onboarding, before any (encrypted) profile database exists. It holds display
// settings only, never financial data, and moves into SettingsRepository with EP-008/EP-024.
const DATABASE = 'app-settings.db';
const KEY = 'language';

let database: Promise<SQLiteDatabase> | undefined;

function open(): Promise<SQLiteDatabase> {
  database ??= openDatabaseAsync(DATABASE).then(async (db) => {
    await db.execAsync(
      'CREATE TABLE IF NOT EXISTS app_settings (key TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)',
    );
    return db;
  });
  return database;
}

export const nativeLanguageStore: LanguagePreferenceStore = {
  async load() {
    const db = await open();
    const row = await db.getFirstAsync<{ value: string }>(
      'SELECT value FROM app_settings WHERE key = ?',
      KEY,
    );
    return parseLanguage(row?.value);
  },
  async save(language: Language) {
    const db = await open();
    await db.runAsync(
      'INSERT INTO app_settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      KEY,
      language,
    );
  },
};
