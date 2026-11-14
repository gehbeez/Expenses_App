import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The *.supabase.test.ts files need the local stack: `pnpm test:supabase`.
    include: ['test/**/*.test.ts'],
    exclude: ['test/**/*.supabase.test.ts'],
  },
});
