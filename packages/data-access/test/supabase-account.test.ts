/**
 * EP-020: the Supabase cloud account adapter, against the local Supabase stack only
 * (http://127.0.0.1:54321, ADR-008). Codes are read from the stack's mail catcher (Mailpit).
 *
 *   pnpm supabase start && pnpm supabase db reset
 *   pnpm --filter @expense-planner/data-access test:supabase
 */
import { createClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { CloudFailure, type Profile } from '@expense-planner/contracts';
import { SESSION_STORAGE_KEY, SupabaseCloudAccount } from '../src/supabase/index.ts';

const env = process.env as Record<string, string | undefined>;
const url = env['SUPABASE_URL'] ?? '';
const anonKey = env['SUPABASE_ANON_KEY'] ?? '';
const serviceKey = env['SUPABASE_SERVICE_ROLE_KEY'] ?? '';
const mailUrl = env['SUPABASE_MAIL_URL'] ?? 'http://127.0.0.1:54324';
if (!url.startsWith('http://127.0.0.1:') || !anonKey || !serviceKey) {
  throw new Error('Run against the local stack only; see vitest.supabase.config.ts.');
}
const admin = createClient(url, serviceKey, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const run = crypto.randomUUID().slice(0, 8);

class MemoryStore {
  items = new Map<string, string>();
  getItem(key: string) {
    return Promise.resolve(this.items.get(key) ?? null);
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
    return Promise.resolve();
  }
  removeItem(key: string) {
    this.items.delete(key);
    return Promise.resolve();
  }
}

async function codeFor(email: string): Promise<string> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const search = (await (
      await fetch(`${mailUrl}/api/v1/search?query=${encodeURIComponent(`to:${email}`)}`)
    ).json()) as { messages: { ID: string }[] };
    const latest = search.messages[0];
    if (latest) {
      const message = (await (await fetch(`${mailUrl}/api/v1/message/${latest.ID}`)).json()) as {
        Text: string;
      };
      const code = /\b(\d{6})\b/.exec(message.Text)?.[1];
      if (code) return code;
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error(`no code arrived for ${email}`);
}

async function signedIn(name: string) {
  const email = `${name}-${run}@example.test`;
  const store = new MemoryStore();
  const account = new SupabaseCloudAccount({ url, anonKey, storage: store });
  await account.requestCode(email);
  const user = await account.verifyCode(email, await codeFor(email));
  return { email, store, account, user };
}

function profile(id: string): Profile {
  const now = new Date().toISOString();
  return {
    id,
    ownerId: id,
    createdAt: now,
    updatedAt: now,
    schemaVersion: 2,
    version: 0,
    deletedAt: null,
    deviceId: crypto.randomUUID(),
    name: null,
    locale: 'ar',
    baseCurrency: 'SAR',
    timeZone: 'Asia/Riyadh',
  };
}

describe('Supabase cloud account (EP-020)', () => {
  it('signs in with an emailed 6-digit code and keeps the session in the given storage (E1, E5)', async () => {
    const { store, account, user, email } = await signedIn('otp');
    expect(user.email).toBe(email);
    expect([...store.items.keys()]).toEqual([SESSION_STORAGE_KEY]);
    expect(await account.currentUser()).toEqual(user);
  });

  it('a wrong code is invalidCode; nothing is stored', async () => {
    const email = `wrong-${run}@example.test`;
    const store = new MemoryStore();
    const account = new SupabaseCloudAccount({ url, anonKey, storage: store });
    await account.requestCode(email);
    await codeFor(email);
    const error = await account.verifyCode(email, '000000').catch((e: unknown) => e);
    expect(error).toBeInstanceOf(CloudFailure);
    expect((error as CloudFailure).problem).toBe('invalidCode');
    expect(store.items.size).toBe(0);
  });

  it('case A inserts exactly one profile row; a retry inserts nothing more', async () => {
    const { account } = await signedIn('link');
    const p = profile(crypto.randomUUID());
    expect(await account.profiles()).toEqual([]);
    expect(await account.insertProfile(p)).toBe('inserted');
    expect(await account.insertProfile(p)).toBe('inserted');
    const rows = await account.profiles();
    expect(rows.map((r) => r.id)).toEqual([p.id]);
    const { count } = await admin
      .from('profiles')
      .select('id', { count: 'exact', head: true })
      .eq('id', p.id);
    expect(count).toBe(1);
  });

  it("another account's profile id is 'taken' and stays invisible", async () => {
    const first = await signedIn('owner');
    const second = await signedIn('other');
    const p = profile(crypto.randomUUID());
    await first.account.insertProfile(p);
    expect(await second.account.insertProfile(p)).toBe('taken');
    expect(await second.account.profiles()).toEqual([]);
  });

  it('sign-out ends the session locally and keeps nothing in storage (E3)', async () => {
    const { store, account } = await signedIn('signout');
    await account.signOut();
    expect(store.items.size).toBe(0);
    expect(await account.currentUser()).toBeNull();
    await account.signOut();
  });

  it("delete_my_cloud_data removes only the caller's rows and account (E4)", async () => {
    const keep = await signedIn('keep');
    const gone = await signedIn('gone');
    const kept = profile(crypto.randomUUID());
    const removed = profile(crypto.randomUUID());
    await keep.account.insertProfile(kept);
    await gone.account.insertProfile(removed);
    await gone.account.deleteCloudData();
    const ids = (await admin.from('profiles').select('id').in('id', [kept.id, removed.id])).data;
    expect(ids?.map((r: { id: string }) => r.id)).toEqual([kept.id]);
    const users = await admin.auth.admin.getUserById(gone.user.id);
    expect(users.data.user).toBeNull();
    expect((await admin.auth.admin.getUserById(keep.user.id)).data.user?.id).toBe(keep.user.id);
  });

  it('two devices linking one account at once: exactly one profile is kept', async () => {
    const one = await signedIn('race');
    // A second device of the same account: same session, its own adapter.
    const twoStore = new MemoryStore();
    for (const [k, v] of one.store.items) twoStore.items.set(k, v);
    const two = new SupabaseCloudAccount({ url, anonKey, storage: twoStore });
    const [a, b] = [profile(crypto.randomUUID()), profile(crypto.randomUUID())];
    const results = await Promise.all([one.account.insertProfile(a), two.insertProfile(b)]);
    expect([...results].sort()).toEqual(['accountHasProfile', 'inserted']);
    expect((await one.account.profiles()).length).toBe(1);
    // A retry of the loser changes nothing; the winner's row is untouched.
    const loser = results[0] === 'inserted' ? b : a;
    expect(await one.account.insertProfile(loser)).toBe('accountHasProfile');
    expect((await one.account.profiles()).length).toBe(1);
  });

  it("server-side ownership: no update of another account's profile, no purge of another account", async () => {
    const owner = await signedIn('own');
    const intruder = await signedIn('intr');
    const p = profile(crypto.randomUUID());
    await owner.account.insertProfile(p);
    const raw = createClient(url, anonKey, {
      auth: { storage: intruder.store, storageKey: SESSION_STORAGE_KEY, autoRefreshToken: false },
    });
    const update = await raw
      .from('profiles')
      .update({ version: 1, data: { ...p, version: 1, name: 'taken over' } })
      .eq('id', p.id)
      .select();
    expect(update.data ?? []).toEqual([]);
    const spoof = await raw
      .from('profiles')
      .insert({ id: crypto.randomUUID(), owner_id: owner.user.id, version: 0, data: {} });
    expect(spoof.error).not.toBeNull();
    const purge = await raw.rpc('purge_owner', { target: owner.user.id });
    expect(purge.error).not.toBeNull();
    const rows = (await admin.from('profiles').select('data').eq('id', p.id)).data ?? [];
    expect((rows[0] as { data: Profile }).data.name).toBeNull();
    expect((await admin.auth.admin.getUserById(owner.user.id)).data.user?.id).toBe(owner.user.id);
  });

  it('a tombstoned profile frees the account for a new active one', async () => {
    const { account, store } = await signedIn('tomb');
    const old = profile(crypto.randomUUID());
    await account.insertProfile(old);
    const raw = createClient(url, anonKey, {
      auth: { storage: store, storageKey: SESSION_STORAGE_KEY, autoRefreshToken: false },
    });
    const deletedAt = new Date().toISOString();
    const tomb = await raw
      .from('profiles')
      .update({ version: 1, data: { ...old, version: 1, deletedAt } })
      .eq('id', old.id);
    expect(tomb.error).toBeNull();
    expect(await account.insertProfile(profile(crypto.randomUUID()))).toBe('inserted');
  });

  it('without a session, delete_my_cloud_data is refused', async () => {
    const account = new SupabaseCloudAccount({ url, anonKey, storage: new MemoryStore() });
    await expect(account.deleteCloudData()).rejects.toBeInstanceOf(CloudFailure);
  });

  it('a dropped connection is a network failure', async () => {
    const account = new SupabaseCloudAccount({
      url,
      anonKey,
      storage: new MemoryStore(),
      fetch: () => Promise.reject(new TypeError('fetch failed')),
    });
    const error = await account.requestCode(`net-${run}@example.test`).catch((e: unknown) => e);
    expect((error as CloudFailure).problem).toBe('network');
  });
});
