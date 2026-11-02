import tseslint from 'typescript-eslint';

const SCOPE = '@expense-planner';

/**
 * ADR-009 dependency boundary: domain may import only types from contracts,
 * and nothing from other workspace packages, UI, storage or cloud SDKs (AGENTS.md).
 * It also bans clock, randomness and APIs Hermes lacks (EP-003a report).
 */
export default tseslint.config({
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
            group: [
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
            ],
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
});
