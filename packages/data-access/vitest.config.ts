import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Needs the local Supabase stack: `pnpm test:supabase` (EP-019).
    exclude: ['test/supabase-rls.test.ts', 'test/supabase-account.test.ts'],
  },
});
