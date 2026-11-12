// The cloud account adapter (EP-020) over Supabase Auth and the EP-019 schema. The only
// non-app module that imports `@supabase/supabase-js`, kept on its own entry point so the apps
// load it only when the user starts signing in (E6): without an account, no request is made.
import { createClient } from '@supabase/supabase-js';
import { CloudFailure, type Profile, type Uuid } from '@expense-planner/contracts';

/** Async key-value storage for the auth session, kept in the profile's database (E5). */
export interface CloudSessionStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  removeItem(key: string): Promise<void>;
}

export interface SupabaseCloudConfig {
  url: string;
  anonKey: string;
  storage: CloudSessionStore;
  /** Replaces the global fetch (tests). */
  fetch?: typeof fetch;
}

export interface CloudUser {
  id: Uuid;
  email: string;
}

export interface CloudProfileRow {
  id: Uuid;
  data: Record<string, unknown>;
}

/** Fixed, so the stored session does not depend on the project URL. */
export const SESSION_STORAGE_KEY = 'ep-auth';

interface ErrorLike {
  status?: number;
  code?: string;
  name?: string;
  message?: string;
}

function failure(error: unknown): CloudFailure {
  const e = (typeof error === 'object' && error !== null ? error : {}) as ErrorLike;
  const message = e.message ?? String(error);
  if (e.name === 'AuthRetryableFetchError' || e.status === 0 || /fetch|network/i.test(message)) {
    return new CloudFailure('network', message);
  }
  if (
    e.status === 429 ||
    e.code === 'over_email_send_rate_limit' ||
    e.code === 'over_request_rate_limit'
  ) {
    return new CloudFailure('rateLimited', message);
  }
  if (e.code === 'otp_expired' || e.code === 'invalid_credentials' || e.status === 403) {
    return new CloudFailure('invalidCode', message);
  }
  if (e.name === 'AuthSessionMissingError' || e.code === 'PGRST301' || e.status === 401) {
    return new CloudFailure('notSignedIn', message);
  }
  return new CloudFailure('unknown', message);
}

/** Runs a request and turns any thrown error (a dropped connection) into a CloudFailure. */
async function request<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof CloudFailure) throw error;
    throw failure(error);
  }
}

function makeClient(config: SupabaseCloudConfig) {
  return createClient(config.url, config.anonKey, {
    auth: {
      storage: config.storage,
      storageKey: SESSION_STORAGE_KEY,
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: false,
    },
    ...(config.fetch ? { global: { fetch: config.fetch } } : {}),
  });
}

export class SupabaseCloudAccount {
  private readonly client: ReturnType<typeof makeClient>;

  constructor(config: SupabaseCloudConfig) {
    this.client = makeClient(config);
  }

  /** Emails a one-time code; the first code creates the account (E1). */
  requestCode(email: string): Promise<void> {
    return request(async () => {
      const { error } = await this.client.auth.signInWithOtp({
        email,
        options: { shouldCreateUser: true },
      });
      if (error) throw failure(error);
    });
  }

  verifyCode(email: string, code: string): Promise<CloudUser> {
    return request(async () => {
      const { data, error } = await this.client.auth.verifyOtp({
        email,
        token: code,
        type: 'email',
      });
      if (error) throw failure(error);
      const user = data.user;
      if (!user) throw new CloudFailure('invalidCode');
      return { id: user.id, email: user.email ?? email };
    });
  }

  /** The stored session's user, read from storage (a refresh may need the network). */
  currentUser(): Promise<CloudUser | null> {
    return request(async () => {
      const { data, error } = await this.client.auth.getSession();
      if (error) throw failure(error);
      const user = data.session?.user;
      return user ? { id: user.id, email: user.email ?? '' } : null;
    });
  }

  profiles(): Promise<CloudProfileRow[]> {
    return request(async () => {
      const { data, error } = await this.client
        .from('profiles')
        .select('id, data')
        .is('deleted_at', null)
        .order('server_seq');
      if (error) throw failure(error);
      return data ?? [];
    });
  }

  /**
   * Uploads this device's profile row, the only upload in EP-020 (case A). The server keeps
   * one active profile per account (unique index), so of two devices linking at once only the
   * first commit wins; the other gets 'accountHasProfile'. A retry finds its own row and
   * reports it inserted. An id held by another account is invisible (RLS): 'taken'.
   */
  insertProfile(profile: Profile): Promise<'inserted' | 'taken' | 'accountHasProfile'> {
    return request(async () => {
      const { error } = await this.client
        .from('profiles')
        .insert({ id: profile.id, version: profile.version, data: profile });
      if (!error) return 'inserted';
      if (error.code !== '23505') throw failure(error);
      const own = await this.profiles();
      if (own.some((row) => row.id === profile.id)) return 'inserted';
      return own.length > 0 ? 'accountHasProfile' : 'taken';
    });
  }

  /** Ends the session on this device only, with no request (E3). */
  signOut(): Promise<void> {
    return request(async () => {
      const { error } = await this.client.auth.signOut({ scope: 'local' });
      if (error && error.name !== 'AuthSessionMissingError') throw failure(error);
    });
  }

  /** Deletes the caller's cloud rows and account (E4, `delete_my_cloud_data()`). */
  deleteCloudData(): Promise<void> {
    return request(async () => {
      const { error } = await this.client.rpc('delete_my_cloud_data');
      if (error) throw failure(error);
    });
  }
}
