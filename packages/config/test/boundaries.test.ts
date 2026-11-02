import { ESLint, type Linter } from 'eslint';
import tseslint from 'typescript-eslint';
import { describe, expect, it } from 'vitest';
import boundaries from '../eslint/boundaries.js';

// Parse every .ts file so files outside domain are linted (not reported as ignored).
const eslint = new ESLint({
  overrideConfigFile: true,
  overrideConfig: [
    { files: ['**/*.ts'], languageOptions: { parser: tseslint.parser } },
    ...boundaries,
  ] as Linter.Config[],
});

async function ruleIds(code: string, filePath: string): Promise<string[]> {
  const [result] = await eslint.lintText(code, { filePath });
  return (result?.messages ?? []).map((m) => m.ruleId ?? m.message);
}

const DOMAIN_FILE = 'packages/domain/src/ledger.ts';
const RULE = '@typescript-eslint/no-restricted-imports';

describe('ADR-009 domain boundary rule', () => {
  it('allows type-only imports from contracts', async () => {
    expect(
      await ruleIds("import type { Wallet } from '@expense-planner/contracts';", DOMAIN_FILE),
    ).toEqual([]);
    expect(
      await ruleIds(
        "import type { Wallet } from '@expense-planner/contracts/wallet';",
        DOMAIN_FILE,
      ),
    ).toEqual([]);
  });

  it('rejects value imports from contracts', async () => {
    expect(
      await ruleIds("import { WalletSchema } from '@expense-planner/contracts';", DOMAIN_FILE),
    ).toEqual([RULE]);
    expect(
      await ruleIds(
        "import { WalletSchema } from '@expense-planner/contracts/wallet';",
        DOMAIN_FILE,
      ),
    ).toEqual([RULE]);
  });

  it('rejects other workspace packages, even as types', async () => {
    for (const pkg of ['data-access', 'sync', 'ui', 'test-fixtures', 'config']) {
      expect(
        await ruleIds(`import type { X } from '@expense-planner/${pkg}';`, DOMAIN_FILE),
      ).toEqual([RULE]);
    }
  });

  it('rejects UI, storage and cloud SDKs', async () => {
    for (const mod of [
      '@supabase/supabase-js',
      'expo-sqlite',
      'react',
      'react-native',
      'next/router',
      'dexie',
    ]) {
      expect(await ruleIds(`import x from '${mod}';`, DOMAIN_FILE)).toEqual([RULE]);
    }
  });

  it('rejects clock, randomness and APIs Hermes lacks (EP-003a)', async () => {
    expect(await ruleIds('export const id = crypto.randomUUID();', DOMAIN_FILE)).toEqual([
      'no-restricted-globals',
    ]);
    for (const code of [
      'export const id = globalThis.crypto.randomUUID();',
      'export const now = Date.now();',
      'export const r = Math.random();',
      "export const p = new Intl.PluralRules('ar');",
    ]) {
      expect(await ruleIds(code, DOMAIN_FILE), code).toEqual(['no-restricted-properties']);
    }
    expect(await ruleIds("export const f = new Intl.NumberFormat('en');", DOMAIN_FILE)).toEqual([]);
    expect(
      await ruleIds('export const now = Date.now();', 'packages/data-access/src/clock.ts'),
    ).toEqual([]);
  });

  it('does not restrict packages outside domain', async () => {
    expect(
      await ruleIds(
        "import { WalletSchema } from '@expense-planner/contracts';",
        'packages/data-access/src/wallets.ts',
      ),
    ).toEqual([]);
  });
});
