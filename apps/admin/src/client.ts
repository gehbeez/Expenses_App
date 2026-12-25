// EP-023: the admin app's one Supabase client, with the public anon key only (D10). The session
// is kept in sessionStorage, so it ends with the tab and is never shared with the consumer app.
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Inlined by Next.js at build time; written out in full so the build can find them.
const URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
const ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? '';

export const configured = URL !== '' && ANON_KEY !== '';

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  client ??= createClient(URL, ANON_KEY, {
    auth: {
      storage: window.sessionStorage,
      storageKey: 'ep-admin-auth',
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
  });
  return client;
}
