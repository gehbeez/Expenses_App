import tseslint from 'typescript-eslint';

const SCOPE = '@expense-planner';

/**
 * ADR-009 dependency boundary: domain may import only types from contracts,
 * and nothing from other workspace packages, UI, storage or cloud SDKs (AGENTS.md).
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
  },
});
