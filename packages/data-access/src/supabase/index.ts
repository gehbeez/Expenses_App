// The cloud account adapter (EP-020) over Supabase Auth and the EP-019 schema. The only
// non-app module that imports `@supabase/supabase-js`, kept on its own entry point so the apps
// load it only when the user starts signing in (E6): without an account, no request is made.
import { createClient } from '@supabase/supabase-js';
import {
  CloudFailure,
  PullPageSchema,
  PushResponseSchema,
  type ChangeSet,
  type Profile,
  type PullPage,
  type PushRequest,
  type PushResponse,
  type Uuid,
} from '@expense-planner/contracts';
import { DATA_FORMAT } from '@expense-planner/contracts';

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
  if (
    e.name === 'AuthRetryableFetchError' ||
    e.name === 'FunctionsFetchError' ||
    e.name === 'FunctionsRelayError' ||
    e.status === 0 ||
    /fetch|network/i.test(message)
  ) {
    return new CloudFailure('network', message);
  }
  if (
    e.status === 429 ||
    e.code === 'over_email_send_rate_limit' ||
    e.code === 'over_request_rate_limit'
  ) {
    return new CloudFailure('rateLimited', message);
  }
  // EP-023 (D6): an admin suspended the account. Checked before the 403 below, which the auth
  // server also answers to a banned sign-in.
  if (e.code === 'user_banned') {
    return new CloudFailure('suspended', message);
  }
  if (e.code === 'otp_expired' || e.code === 'invalid_credentials' || e.status === 403) {
    return new CloudFailure('invalidCode', message);
  }
  if (e.name === 'AuthSessionMissingError' || e.code === 'PGRST301' || e.status === 401) {
    return new CloudFailure('notSignedIn', message);
  }
  return new CloudFailure('unknown', message);
}

/** A function error with the HTTP status of its response, when there is one. */
async function functionError(error: unknown): Promise<unknown> {
  const e = error as {
    name?: string;
    message?: string;
    context?: { status?: number; text?: () => Promise<string> };
  };
  const status = e.context?.status;
  if (status === undefined) return error;
  const body = (await e.context?.text?.().catch(() => '')) ?? '';
  return { name: e.name, status, message: `${e.message ?? 'function error'} ${body}`.trim() };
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
   * Uploads this device's profile row through the sync-push function (EP-021, D3), as the first
   * change of a new cloud profile (case A). The server keeps one active profile per account, so of
   * two devices linking at once only the first commit wins; the other gets 'accountHasProfile'. A
   * retry is a replay of the same change and reports it inserted. An id held by another account
   * is 'taken'.
   */
  async insertProfile(profile: Profile): Promise<'inserted' | 'taken' | 'accountHasProfile'> {
    const change: ChangeSet = {
      key: `link:${profile.id}`,
      kind: 'change',
      command: null,
      ids: [],
      records: [{ table: 'profile', baseVersion: null, record: profile }],
      entries: [],
      revisions: [],
      processed: [],
    };
    const response = await this.push({
      dataFormat: DATA_FORMAT,
      profileId: profile.id,
      changes: [change],
    });
    // EP-023 (D6, D9): a suspended or admin account links nothing.
    if (response.status === 'refused') {
      throw new CloudFailure(
        response.reason === 'accountSuspended' ? 'suspended' : 'adminAccount',
        `profile upload: ${response.reason}`,
      );
    }
    if (response.status !== 'ok')
      throw new CloudFailure('unknown', `profile upload: ${response.status}`);
    const result = response.results.find((r) => r.key === change.key);
    if (result?.status === 'applied' || result?.status === 'replayed') return 'inserted';
    if (result?.code === 'ID_TAKEN') return 'taken';
    if (result?.code === 'ACCOUNT_HAS_PROFILE') return 'accountHasProfile';
    throw new CloudFailure('unknown', `profile upload: ${result?.message ?? 'no result'}`);
  }

  /** Sends outbox changes to the sync-push function (EP-021). */
  push(body: PushRequest): Promise<PushResponse> {
    return request(async () => {
      const { data, error } = (await this.client.functions.invoke('sync-push', { body })) as {
        data: unknown;
        error: unknown;
      };
      if (error) throw failure(await functionError(error));
      const parsed = PushResponseSchema.safeParse(data);
      if (!parsed.success) throw new CloudFailure('unknown', 'sync-push: unexpected response');
      return parsed.data;
    });
  }

  /** The account's rows after a cursor, in server order (EP-021, ADR-007). */
  pull(after: number, limit: number): Promise<PullPage> {
    return request(async () => {
      const { data, error } = (await this.client.rpc('pull_changes', {
        after,
        max_rows: limit,
      })) as {
        data: unknown;
        error: { message: string } | null;
      };
      if (error) throw failure(error);
      const parsed = PullPageSchema.safeParse(data);
      if (!parsed.success) throw new CloudFailure('unknown', 'pull_changes: unexpected response');
      return parsed.data;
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
