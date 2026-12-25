import tseslint from 'typescript-eslint';

const SCOPE = '@expense-planner';

/**
 * ADR-009 dependency boundary: domain may import only types from contracts,
 * and nothing from other workspace packages, UI, storage or cloud SDKs (AGENTS.md).
 * It also bans clock, randomness and APIs Hermes lacks (EP-003a report).
 */
const PLATFORM_SDKS = [
  '@supabase/*',
  'expo',
  'expo-*',
  '@expo/*',
  'react',
  'react-*',
  'react/*',
  'next',
  'next/*',
  'dexie',
  'dexie-*',
];

export default tseslint.config(
  {
    files: ['packages/domain/**/*.{ts,tsx,js}', '**/packages/domain/**/*.{ts,tsx,js}'],
    plugins: { '@typescript-eslint': tseslint.plugin },
    languageOptions: { parser: tseslint.parser },
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: `${SCOPE}/contracts`,
              allowTypeImports: true,
              message: 'ADR-009: domain may import only types from contracts (use `import type`).',
            },
          ],
          patterns: [
            {
              group: [`${SCOPE}/contracts/*`],
              allowTypeImports: true,
              message: 'ADR-009: domain may import only types from contracts (use `import type`).',
            },
            {
              group: [`${SCOPE}/*`, `!${SCOPE}/contracts`, `!${SCOPE}/contracts/*`],
              message: 'ADR-009: domain must not depend on other workspace packages.',
            },
            {
              group: PLATFORM_SDKS,
              message: 'AGENTS.md: domain must not import UI, storage or cloud SDKs.',
            },
          ],
        },
      ],
      // EP-003a: domain stays deterministic and Hermes-safe. Inject Clock and IdGenerator.
      'no-restricted-globals': [
        'error',
        { name: 'crypto', message: 'EP-003a: Hermes has no crypto; inject an IdGenerator.' },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'globalThis', property: 'crypto', message: 'EP-003a: inject an IdGenerator.' },
        { object: 'Date', property: 'now', message: 'Domain is deterministic; inject a Clock.' },
        { object: 'Math', property: 'random', message: 'Domain is deterministic.' },
        {
          object: 'Intl',
          property: 'PluralRules',
          message: 'EP-003a: Hermes lacks Intl.PluralRules; plurals belong in the UI layer.',
        },
      ],
    },
  },
  /**
   * EP-004: ui holds platform-free foundations shared by web and mobile. It may use contracts,
   * but no other workspace package and no React, React Native, Next.js, Expo, storage or
   * cloud SDK; components live in the apps.
   */
  {
    files: ['packages/ui/src/**/*.{ts,tsx,js}', '**/packages/ui/src/**/*.{ts,tsx,js}'],
    plugins: { '@typescript-eslint': tseslint.plugin },
    languageOptions: { parser: tseslint.parser },
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [`${SCOPE}/*`, `!${SCOPE}/contracts`, `!${SCOPE}/contracts/*`],
              message: 'EP-004: ui may depend only on contracts.',
            },
            {
              group: PLATFORM_SDKS,
              message: 'EP-004: ui is platform-free; put components in apps/web or apps/mobile.',
            },
          ],
        },
      ],
      'no-restricted-properties': [
        'error',
        {
          object: 'Intl',
          property: 'PluralRules',
          message: 'EP-003a: Hermes lacks Intl.PluralRules; plurals wait for a polyfill decision.',
        },
        {
          object: 'Intl',
          property: 'DisplayNames',
          message: 'EP-008: Hermes lacks Intl.DisplayNames; ship names as data (currencyNames.ts).',
        },
      ],
    },
  },
  /**
   * ADR-014: application holds use cases behind ports. It may use domain and contracts only,
   * no storage, sync, UI or platform SDK; clock, IDs and randomness come through ports.
   */
  {
    files: [
      'packages/application/src/**/*.{ts,tsx,js}',
      '**/packages/application/src/**/*.{ts,tsx,js}',
    ],
    plugins: { '@typescript-eslint': tseslint.plugin },
    languageOptions: { parser: tseslint.parser },
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                `${SCOPE}/*`,
                `!${SCOPE}/contracts`,
                `!${SCOPE}/contracts/*`,
                `!${SCOPE}/domain`,
                `!${SCOPE}/domain/*`,
              ],
              message: 'ADR-014: application may depend only on domain and contracts; use ports.',
            },
            {
              group: PLATFORM_SDKS,
              message:
                'ADR-014: application is platform-free; adapters live in data-access or the apps.',
            },
          ],
        },
      ],
      'no-restricted-globals': [
        'error',
        { name: 'crypto', message: 'ADR-014: inject an IdGenerator.' },
      ],
      'no-restricted-properties': [
        'error',
        { object: 'Date', property: 'now', message: 'ADR-014: inject a Clock.' },
        { object: 'Math', property: 'random', message: 'ADR-014: inject an IdGenerator.' },
        {
          object: 'Intl',
          property: 'PluralRules',
          message: 'EP-003a: Hermes lacks Intl.PluralRules.',
        },
      ],
    },
  },
  /**
   * EP-023 (D10): the admin portal may use contracts and ui only. It must not import domain,
   * application, data-access or sync, even as types, so no financial calculation or access to a
   * user's records can reach it; the admin functions on the server are its only data source.
   */
  {
    files: ['apps/admin/**/*.{ts,tsx,js,mjs}', '**/apps/admin/**/*.{ts,tsx,js,mjs}'],
    plugins: { '@typescript-eslint': tseslint.plugin },
    languageOptions: { parser: tseslint.parser },
    rules: {
      '@typescript-eslint/no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                `${SCOPE}/*`,
                `!${SCOPE}/contracts`,
                `!${SCOPE}/contracts/*`,
                `!${SCOPE}/ui`,
                `!${SCOPE}/ui/*`,
              ],
              message: 'EP-023 (D10): apps/admin may depend only on contracts and ui.',
            },
            {
              group: ['**/web/**', '**/mobile/**', '**/packages/*/src/**'],
              message: 'EP-023 (D10): apps/admin must not reach into other apps or packages.',
            },
          ],
        },
      ],
    },
  },
);
