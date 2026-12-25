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

const UI_FILE = 'packages/ui/src/amount.ts';

describe('EP-004 ui boundary rule', () => {
  it('allows contracts, including values', async () => {
    expect(
      await ruleIds("import { currencyInfo } from '@expense-planner/contracts';", UI_FILE),
    ).toEqual([]);
  });

  it('rejects other workspace packages', async () => {
    for (const pkg of ['domain', 'data-access', 'sync']) {
      expect(await ruleIds(`import { x } from '@expense-planner/${pkg}';`, UI_FILE)).toEqual([
        RULE,
      ]);
    }
  });

  it('rejects React, React Native, Next.js, Expo, storage and cloud SDKs', async () => {
    for (const mod of [
      'react',
      'react-native',
      'next/link',
      'expo-router',
      'dexie',
      '@supabase/supabase-js',
    ]) {
      expect(await ruleIds(`import x from '${mod}';`, UI_FILE), mod).toEqual([RULE]);
    }
  });

  it('rejects Intl.PluralRules and Intl.DisplayNames (missing on Hermes)', async () => {
    expect(await ruleIds("export const p = new Intl.PluralRules('ar');", UI_FILE)).toEqual([
      'no-restricted-properties',
    ]);
    expect(
      await ruleIds(
        "export const n = new Intl.DisplayNames(['ar'], { type: 'currency' });",
        UI_FILE,
      ),
    ).toEqual(['no-restricted-properties']);
  });

  it('does not restrict ui tests or the apps', async () => {
    expect(await ruleIds("import x from 'react';", 'packages/ui/test/a.test.ts')).toEqual([]);
    expect(await ruleIds("import x from 'react-native';", 'apps/mobile/src/a.ts')).toEqual([]);
  });
});

const APP_FILE = 'packages/application/src/onboarding.ts';

describe('ADR-014 application boundary rule', () => {
  it('allows domain and contracts, including values', async () => {
    expect(
      await ruleIds(
        "import { parseAmount } from '@expense-planner/domain';\nimport { currencyInfo } from '@expense-planner/contracts';",
        APP_FILE,
      ),
    ).toEqual([]);
  });

  it('rejects storage, sync and UI packages, even as types', async () => {
    for (const pkg of ['data-access', 'sync', 'ui', 'test-fixtures']) {
      expect(await ruleIds(`import type { X } from '@expense-planner/${pkg}';`, APP_FILE)).toEqual([
        RULE,
      ]);
    }
  });

  it('rejects platform SDKs', async () => {
    for (const mod of [
      'react',
      'expo-sqlite',
      'dexie',
      'next/navigation',
      '@supabase/supabase-js',
    ]) {
      expect(await ruleIds(`import x from '${mod}';`, APP_FILE), mod).toEqual([RULE]);
    }
  });

  it('rejects the clock and randomness', async () => {
    expect(await ruleIds('export const n = Date.now();', APP_FILE)).toEqual([
      'no-restricted-properties',
    ]);
    expect(await ruleIds('export const id = crypto.randomUUID();', APP_FILE)).toEqual([
      'no-restricted-globals',
    ]);
  });

  it('does not restrict application tests', async () => {
    expect(
      await ruleIds(
        "import x from '@expense-planner/data-access';",
        'packages/application/test/a.ts',
      ),
    ).toEqual([]);
  });
});

describe('EP-023 (D10) admin boundary rule', () => {
  const ADMIN_FILE = 'apps/admin/src/api.ts';

  it("allows contracts, ui and the admin app's own libraries", async () => {
    for (const code of [
      "import { AdminLookupSchema } from '@expense-planner/contracts';",
      "import { translate } from '@expense-planner/ui';",
      "import { createClient } from '@supabase/supabase-js';",
      "import { supabase } from './client.ts';",
    ]) {
      expect(await ruleIds(code, ADMIN_FILE)).toEqual([]);
    }
  });

  it('rejects domain, application, data-access and sync, even as types', async () => {
    for (const pkg of ['domain', 'application', 'data-access', 'sync', 'test-fixtures']) {
      expect(await ruleIds(`import { x } from '@expense-planner/${pkg}';`, ADMIN_FILE)).toEqual([
        RULE,
      ]);
      expect(
        await ruleIds(`import type { X } from '@expense-planner/${pkg}';`, ADMIN_FILE),
      ).toEqual([RULE]);
    }
  });

  it("rejects reaching into another app or a package's source by path", async () => {
    for (const path of [
      '../../web/src/sync/CloudScreen.tsx',
      '../../../packages/domain/src/ledger.ts',
    ]) {
      expect(await ruleIds(`import { x } from '${path}';`, ADMIN_FILE)).toEqual([RULE]);
    }
  });
});
