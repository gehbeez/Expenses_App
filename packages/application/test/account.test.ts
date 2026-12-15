// EP-020: opt-in sign-in and linking (E1 to E5), against real SQLite repositories and a fake
// cloud that behaves like the EP-019 schema: one profile row per id, visible to its owner only.
import { describe, expect, it } from 'vitest';
import {
  CloudFailure,
  type Profile,
  type PullPage,
  type PushResponse,
} from '@expense-planner/contracts';
import {
  AccountError,
  bytesSource,
  awaitingCloudData,
  cloudConfigured,
  createCategory,
  exportCsv,
  openCloudAccount,
  verifyBackupForReplace,
  CloudSessionStorage,
  adoptAccountProfile,
  cloudStatus,
  createBackup,
  createWallet,
  decideLink,
  deleteCloudData,
  hasLocalRecords,
  linkThisDevice,
  openBackup,
  requestSignInCode,
  restoreBackup,
  signOutOfCloud,
  verifySignInCode,
  walletOverview,
  type CloudAccountPort,
  type CloudProfileRow,
  type CloudUser,
  type OpenProfile,
} from '../src/index.ts';
import { onboardedProfile, uuid } from './sqliteDeps.ts';

const ALICE: CloudUser = { id: uuid(0xa11ce), email: 'alice@example.com' };
const BOB: CloudUser = { id: uuid(0xb0b), email: 'bob@example.com' };
const SESSION_KEY = 'sb-auth-token';
const PASS = 'correct horse 10';
const CRYPTO = { randomBytes: (k: number) => new Uint8Array(k).fill(5), iterations: 10_000 };

/** The cloud side: profile rows keyed by id, each with its owner (EP-019 `profiles`). */
class FakeServer {
  rows = new Map<string, { owner: string; data: Record<string, unknown> }>();
  inserts = 0;
  deleted: string[] = [];
}

class FakeCloud implements CloudAccountPort {
  calls: string[] = [];
  constructor(
    private readonly server: FakeServer,
    private readonly storage: CloudSessionStorage,
    private user: CloudUser,
  ) {}

  requestCode(email: string) {
    this.calls.push(`requestCode ${email}`);
    return Promise.resolve();
  }
  async verifyCode(email: string, code: string) {
    this.calls.push('verifyCode');
    if (code !== '123456') throw new CloudFailure('invalidCode');
    this.user = { ...this.user, email };
    await this.storage.setItem(SESSION_KEY, JSON.stringify({ user: this.user }));
    return this.user;
  }
  async currentUser() {
    return (await this.storage.getItem(SESSION_KEY)) === null ? null : this.user;
  }
  profiles(): Promise<CloudProfileRow[]> {
    this.calls.push('profiles');
    return Promise.resolve(
      [...this.server.rows]
        .filter(([, row]) => row.owner === this.user.id)
        .map(([id, row]) => ({ id, data: row.data })),
    );
  }
  insertProfile(profile: Profile): Promise<'inserted' | 'taken' | 'accountHasProfile'> {
    this.calls.push('insertProfile');
    const existing = this.server.rows.get(profile.id);
    if (existing) return Promise.resolve(existing.owner === this.user.id ? 'inserted' : 'taken');
    // One active profile per account (unique index, 2026-11-12).
    if ([...this.server.rows.values()].some((row) => row.owner === this.user.id)) {
      return Promise.resolve('accountHasProfile');
    }
    this.server.inserts += 1;
    this.server.rows.set(profile.id, { owner: this.user.id, data: { ...profile } });
    return Promise.resolve('inserted');
  }
  async signOut() {
    this.calls.push('signOut');
    await this.storage.removeItem(SESSION_KEY);
  }
  push(): Promise<PushResponse> {
    return Promise.reject(new CloudFailure('network'));
  }
  pull(): Promise<PullPage> {
    return Promise.reject(new CloudFailure('network'));
  }
  deleteCloudData() {
    this.calls.push('deleteCloudData');
    for (const [id, row] of this.server.rows) {
      if (row.owner === this.user.id) this.server.rows.delete(id);
    }
    this.server.deleted.push(this.user.id);
    return Promise.resolve();
  }
}

async function device(firstId = 1, server = new FakeServer(), user = ALICE) {
  const ctx = await onboardedProfile('SAR', 'Asia/Riyadh', firstId);
  const storage = await CloudSessionStorage.load(ctx.active.session.cloud);
  const cloud = new FakeCloud(server, storage, user);
  return { ...ctx, server, storage, cloud };
}

async function signedIn(d: Awaited<ReturnType<typeof device>>) {
  await requestSignInCode(d.cloud, 'Alice@Example.com ');
  return verifySignInCode(d.cloud, 'alice@example.com', '123456');
}

let walletN = 0xcafe00;
async function addWallet(d: { deps: Parameters<typeof createWallet>[0]; active: OpenProfile }) {
  return createWallet(
    d.deps,
    d.active,
    { name: 'Cash', type: 'cash', currency: 'SAR', openingBalance: '100' },
    uuid(walletN++),
  );
}

describe('sign-in (E1)', () => {
  it('normalizes the email and rejects bad input before any request', async () => {
    const d = await device();
    expect(await requestSignInCode(d.cloud, '  Alice@Example.COM ')).toBe('alice@example.com');
    await expect(requestSignInCode(d.cloud, 'not an email')).rejects.toMatchObject({
      problem: 'email',
    });
    await expect(verifySignInCode(d.cloud, 'alice@example.com', '12345')).rejects.toMatchObject({
      problem: 'code',
    });
    expect(d.cloud.calls).toEqual(['requestCode alice@example.com']);
  });

  it('maps a wrong code to the code problem, and stores the session in the profile', async () => {
    const d = await device();
    await expect(verifySignInCode(d.cloud, 'alice@example.com', '000000')).rejects.toMatchObject({
      problem: 'code',
    });
    expect((await cloudStatus(d.active)).signedIn).toBe(false);
    await signedIn(d);
    expect(await cloudStatus(d.active)).toEqual({ link: null, signedIn: true });
  });
});

describe('linking (E2)', () => {
  it('A: an empty account gets exactly one profile row, and a retry uploads nothing more', async () => {
    const d = await device();
    const user = await signedIn(d);
    expect(await decideLink(d.cloud, d.active, user)).toEqual({ kind: 'newCloud' });
    const link = await linkThisDevice(d.deps, d.cloud, d.active, user);
    expect(link).toMatchObject({ userId: ALICE.id, profileId: d.active.profile.id });
    expect(d.server.inserts).toBe(1);
    expect(d.server.rows.get(d.active.profile.id)?.data).toMatchObject({
      id: d.active.profile.id,
      baseCurrency: 'SAR',
    });
    expect(await linkThisDevice(d.deps, d.cloud, d.active, user)).toEqual(link);
    expect(d.server.inserts).toBe(1);
    expect((await cloudStatus(d.active)).link).toEqual(link);
  });

  it('A: a retry after the upload but before the link was saved is case B, with no new row', async () => {
    const d = await device();
    const user = await signedIn(d);
    await d.cloud.insertProfile(d.active.profile);
    expect(await decideLink(d.cloud, d.active, user)).toEqual({ kind: 'sameProfile' });
    await linkThisDevice(d.deps, d.cloud, d.active, user);
    expect(d.server.inserts).toBe(1);
  });

  it('A: a profile id held by another account is refused, and the device stays local', async () => {
    const server = new FakeServer();
    const d = await device(1, server);
    server.rows.set(d.active.profile.id, { owner: BOB.id, data: { ...d.active.profile } });
    const user = await signedIn(d);
    await expect(linkThisDevice(d.deps, d.cloud, d.active, user)).rejects.toMatchObject({
      problem: 'otherAccount',
    });
    expect(await d.active.session.cloud.link()).toBeNull();
  });

  it('a device linked to one account is not linked to another', async () => {
    const server = new FakeServer();
    const d = await device(1, server);
    await linkThisDevice(d.deps, d.cloud, d.active, await signedIn(d));
    const asBob = new FakeCloud(server, d.storage, BOB);
    expect(await decideLink(asBob, d.active, BOB)).toEqual({ kind: 'otherAccount' });
    await expect(linkThisDevice(d.deps, asBob, d.active, BOB)).rejects.toBeInstanceOf(AccountError);
  });

  it('B: a restored backup of the linked profile links again without uploading', async () => {
    const server = new FakeServer();
    const first = await device(1, server);
    await linkThisDevice(first.deps, first.cloud, first.active, await signedIn(first));
    const text = bytesSource(
      (
        await createBackup(first.deps, first.active, 'correct horse 10', {
          randomBytes: (k) => new Uint8Array(k).fill(7),
          iterations: 10_000,
        })
      ).parts,
    );
    const second = await device(0x700000, server);
    const restored = await restoreBackup(
      second.deps,
      second.active,
      await openBackup(text, 'correct horse 10'),
    );
    // The backup held no link and no session (E5).
    expect(await restored.session.cloud.link()).toBeNull();
    expect(await restored.session.cloud.sessionItems()).toEqual({});
    const storage = await CloudSessionStorage.load(restored.session.cloud);
    const cloud = new FakeCloud(server, storage, ALICE);
    const user = await cloud.verifyCode('alice@example.com', '123456');
    expect(await decideLink(cloud, restored, user)).toEqual({ kind: 'sameProfile' });
    await linkThisDevice(second.deps, cloud, restored, user);
    expect(server.inserts).toBe(1);
  });

  it('C: an untouched device adopts the account profile; the old database is erased', async () => {
    const server = new FakeServer();
    const other = await device(0x500000, server);
    await linkThisDevice(other.deps, other.cloud, other.active, await signedIn(other));
    const d = await device(1, server);
    expect(await hasLocalRecords(d.active.session)).toBe(false);
    const user = await signedIn(d);
    const decision = await decideLink(d.cloud, d.active, user);
    expect(decision).toMatchObject({ kind: 'adopt', profile: { id: other.active.profile.id } });
    if (decision.kind !== 'adopt') throw new Error('unreachable');
    const oldId = d.active.profile.id;
    const adopted = await adoptAccountProfile(d.deps, d.active, user, decision.profile, d.storage, {
      proof: null,
    });
    expect(adopted.profile.id).toBe(other.active.profile.id);
    expect((await d.deps.registry.load()).activeProfileId).toBe(adopted.profile.id);
    expect(await adopted.session.cloud.link()).toMatchObject({ userId: ALICE.id });
    expect(Object.keys(await adopted.session.cloud.sessionItems())).toEqual([SESSION_KEY]);
    expect(await adopted.session.categories.list()).toEqual([]);
    const old = await d.deps.opener.open(oldId, (await d.deps.registry.load()).deviceId!);
    expect(await old.profiles.get()).toBeNull();
    expect(server.inserts).toBe(1);
  });

  it('D: a device with records is a conflict, and nothing is replaced without consent', async () => {
    const server = new FakeServer();
    const other = await device(0x500000, server);
    await linkThisDevice(other.deps, other.cloud, other.active, await signedIn(other));
    const d = await device(1, server);
    await addWallet(d);
    const user = await signedIn(d);
    const decision = await decideLink(d.cloud, d.active, user);
    expect(decision.kind).toBe('conflict');
    if (decision.kind !== 'conflict') throw new Error('unreachable');
    await expect(
      adoptAccountProfile(d.deps, d.active, user, decision.profile, d.storage, { proof: null }),
    ).rejects.toMatchObject({ problem: 'needsBackup' });
    expect((await d.deps.registry.load()).activeProfileId).toBe(d.active.profile.id);
    expect((await walletOverview(d.active)).active).toHaveLength(1);
    // "Keep this device local" is a sign-out: nothing linked, data unchanged.
    await signOutOfCloud(d.deps, d.cloud);
    expect(await cloudStatus(d.active)).toEqual({ link: null, signedIn: false });
  });

  it('D: "Replace this device\'s data" adopts the account profile', async () => {
    const server = new FakeServer();
    const other = await device(0x500000, server);
    await linkThisDevice(other.deps, other.cloud, other.active, await signedIn(other));
    const d = await device(1, server);
    await addWallet(d);
    const user = await signedIn(d);
    const decision = await decideLink(d.cloud, d.active, user);
    if (decision.kind !== 'conflict') throw new Error('expected a conflict');
    // Only a verified backup of the current data unlocks the replacement.
    const text = bytesSource((await createBackup(d.deps, d.active, PASS, CRYPTO)).parts);
    const proof = await verifyBackupForReplace(d.active, text, PASS);
    await expect(verifyBackupForReplace(d.active, text, 'wrong passphrase')).rejects.toMatchObject({
      problem: 'backupMismatch',
    });
    const adopted = await adoptAccountProfile(d.deps, d.active, user, decision.profile, d.storage, {
      proof,
    });
    expect(adopted.profile.id).toBe(other.active.profile.id);
    expect((await walletOverview(adopted)).active).toHaveLength(0);
    expect(await adopted.session.cloud.link()).toMatchObject({ awaitingData: true });
  });

  it('D: a backup made before a later change does not unlock the replacement', async () => {
    const server = new FakeServer();
    const other = await device(0x500000, server);
    await linkThisDevice(other.deps, other.cloud, other.active, await signedIn(other));
    const d = await device(1, server);
    await addWallet(d);
    const user = await signedIn(d);
    const decision = await decideLink(d.cloud, d.active, user);
    if (decision.kind !== 'conflict') throw new Error('expected a conflict');
    const text = bytesSource((await createBackup(d.deps, d.active, PASS, CRYPTO)).parts);
    const proof = await verifyBackupForReplace(d.active, text, PASS);
    await addWallet(d);
    await expect(
      adoptAccountProfile(d.deps, d.active, user, decision.profile, d.storage, { proof }),
    ).rejects.toMatchObject({ problem: 'backupMismatch' });
    await expect(verifyBackupForReplace(d.active, text, PASS)).rejects.toMatchObject({
      problem: 'backupMismatch',
    });
    // Another profile's backup is not this device's either.
    const other2 = await createBackup(other.deps, other.active, PASS, CRYPTO);
    await expect(
      verifyBackupForReplace(d.active, bytesSource(other2.parts), PASS),
    ).rejects.toMatchObject({
      problem: 'backupMismatch',
    });
    expect((await d.deps.registry.load()).activeProfileId).toBe(d.active.profile.id);
    expect((await walletOverview(d.active)).active).toHaveLength(2);
  });

  it('two devices linking at once: the second is told to decide again, never overwritten', async () => {
    const server = new FakeServer();
    const first = await device(0x500000, server);
    const second = await device(1, server);
    const [u1, u2] = [await signedIn(first), await signedIn(second)];
    // Both read an empty account, then both try to upload.
    expect(await decideLink(first.cloud, first.active, u1)).toEqual({ kind: 'newCloud' });
    expect(await decideLink(second.cloud, second.active, u2)).toEqual({ kind: 'newCloud' });
    await linkThisDevice(first.deps, first.cloud, first.active, u1);
    second.cloud.profiles = () => Promise.resolve([]);
    await expect(
      linkThisDevice(second.deps, second.cloud, second.active, u2),
    ).rejects.toMatchObject({ problem: 'accountChanged' });
    expect(server.rows.size).toBe(1);
    expect(server.rows.has(first.active.profile.id)).toBe(true);
    expect(await second.active.session.cloud.link()).toBeNull();
  });

  it('an account with two active profiles is reported, never resolved automatically', async () => {
    const server = new FakeServer();
    const d = await device(1, server);
    for (const n of [0x901, 0x902]) {
      server.rows.set(uuid(n), { owner: ALICE.id, data: { ...d.active.profile, id: uuid(n) } });
    }
    const user = await signedIn(d);
    await expect(decideLink(d.cloud, d.active, user)).rejects.toMatchObject({
      problem: 'accountConflict',
    });
  });

  it('while the account data is awaited, category creation waits; other features work', async () => {
    const server = new FakeServer();
    const other = await device(0x500000, server);
    await linkThisDevice(other.deps, other.cloud, other.active, await signedIn(other));
    const d = await device(1, server);
    const user = await signedIn(d);
    const decision = await decideLink(d.cloud, d.active, user);
    if (decision.kind !== 'adopt') throw new Error('expected adopt');
    const adopted = await adoptAccountProfile(d.deps, d.active, user, decision.profile, d.storage, {
      proof: null,
    });
    expect(await awaitingCloudData(adopted.session)).toBe(true);
    await expect(
      createCategory(d.deps, adopted, {
        kind: 'expense',
        name: 'Food',
        parentId: null,
        icon: null,
        color: null,
      }),
    ).rejects.toMatchObject({ problem: 'syncPending' });
    expect(await adopted.session.categories.list()).toEqual([]);
    // A wallet needs no category and still works offline.
    await addWallet({ deps: d.deps, active: adopted });
    expect((await walletOverview(adopted)).active).toHaveLength(1);
  });

  it('from S01: an empty account says so; an account with a profile is adopted', async () => {
    const server = new FakeServer();
    const d = await device(1, server);
    const storage = await CloudSessionStorage.load(null);
    const cloud = new FakeCloud(server, storage, ALICE);
    const user = await cloud.verifyCode('alice@example.com', '123456');
    expect(await decideLink(cloud, null, user)).toEqual({ kind: 'noLocalProfile' });
    await linkThisDevice(d.deps, d.cloud, d.active, await signedIn(d));
    const decision = await decideLink(cloud, null, user);
    if (decision.kind !== 'adopt') throw new Error('expected adopt');
    expect(storage.hasItems).toBe(true);
    const fresh = await onboardedProfile('SAR', 'Asia/Riyadh', 0x300000);
    const adopted = await adoptAccountProfile(fresh.deps, null, user, decision.profile, storage, {
      proof: null,
    });
    expect(adopted.profile.id).toBe(d.active.profile.id);
    expect(Object.keys(await adopted.session.cloud.sessionItems())).toEqual([SESSION_KEY]);
  });

  it('EP-114 (G4): an account profile with a field from a newer app is adopted and keeps it', async () => {
    const server = new FakeServer();
    const other = await device(0x510000, server);
    await linkThisDevice(other.deps, other.cloud, other.active, await signedIn(other));
    const [row] = [...server.rows.values()];
    row!.data = { ...row!.data, addedByNewerApp: { kept: true } };
    const d = await device(1, server);
    const user = await signedIn(d);
    const decision = await decideLink(d.cloud, d.active, user);
    if (decision.kind !== 'adopt') throw new Error(`expected adopt, got ${decision.kind}`);
    const adopted = await adoptAccountProfile(d.deps, d.active, user, decision.profile, d.storage, {
      proof: null,
    });
    expect(adopted.profile.id).toBe(other.active.profile.id);
    expect(await adopted.session.profiles.get()).toMatchObject({
      addedByNewerApp: { kept: true },
    });
  });

  it('an account profile from a newer app asks for an update (ADR-018)', async () => {
    const server = new FakeServer();
    const d = await device(1, server);
    server.rows.set(uuid(0x999), {
      owner: ALICE.id,
      data: { ...d.active.profile, id: uuid(0x999), schemaVersion: 99, newField: true },
    });
    await addWallet(d);
    const user = await signedIn(d);
    await expect(decideLink(d.cloud, d.active, user)).rejects.toMatchObject({
      problem: 'upgradeRequired',
    });
  });
});

describe('sign out and delete (E3, E4)', () => {
  it('sign-out keeps local data and the link; signing in again is already linked', async () => {
    const d = await device();
    await addWallet(d);
    const user = await signedIn(d);
    const link = await linkThisDevice(d.deps, d.cloud, d.active, user);
    await signOutOfCloud(d.deps, d.cloud);
    expect(await cloudStatus(d.active)).toEqual({ link, signedIn: false });
    expect((await walletOverview(d.active)).active).toHaveLength(1);
    const again = await signedIn(d);
    expect(await decideLink(d.cloud, d.active, again)).toEqual({ kind: 'linked', link });
  });

  it('deleting cloud data removes only the cloud rows and the link; local data stays', async () => {
    const server = new FakeServer();
    const bob = await device(0x400000, server, BOB);
    bob.cloud = new FakeCloud(server, bob.storage, BOB);
    await bob.cloud.verifyCode('bob@example.com', '123456');
    await linkThisDevice(bob.deps, bob.cloud, bob.active, BOB);
    const d = await device(1, server);
    await addWallet(d);
    await linkThisDevice(d.deps, d.cloud, d.active, await signedIn(d));
    await deleteCloudData(d.deps, d.cloud, d.active);
    expect(server.rows.has(d.active.profile.id)).toBe(false);
    expect(server.rows.has(bob.active.profile.id)).toBe(true);
    expect(await cloudStatus(d.active)).toEqual({ link: null, signedIn: false });
    expect((await walletOverview(d.active)).active).toHaveLength(1);
  });

  it('a network failure is reported, and changes nothing locally', async () => {
    const d = await device();
    const user = await signedIn(d);
    d.cloud.profiles = () => Promise.reject(new CloudFailure('network'));
    await expect(linkThisDevice(d.deps, d.cloud, d.active, user)).rejects.toMatchObject({
      problem: 'network',
    });
    expect(await d.active.session.cloud.link()).toBeNull();
  });
});

describe('no cloud before sign-in (E6, AT-10)', () => {
  it('startup, onboarding, backup and CSV export never create the cloud client', async () => {
    let created = 0;
    const d = await device();
    d.deps.cloud = () => {
      created += 1;
      return Promise.resolve(null);
    };
    await addWallet(d);
    await createBackup(d.deps, d.active, PASS, CRYPTO);
    await exportCsv(d.deps, d.active);
    await cloudStatus(d.active);
    expect(cloudConfigured(d.deps)).toBe(true);
    expect(created).toBe(0);
    await expect(openCloudAccount(d.deps, d.active)).rejects.toMatchObject({
      problem: 'notConfigured',
    });
    expect(created).toBe(1);
  });

  it('a CSV export holds neither the session nor the link', async () => {
    const d = await device();
    await addWallet(d);
    await linkThisDevice(d.deps, d.cloud, d.active, await signedIn(d));
    const csv = JSON.stringify(await exportCsv(d.deps, d.active));
    expect(csv).not.toContain(SESSION_KEY);
    expect(csv).not.toContain(ALICE.email);
    expect(csv).not.toContain(ALICE.id);
  });
});

describe('session storage (E5)', () => {
  it('keeps the session in memory until a profile database is attached', async () => {
    const storage = await CloudSessionStorage.load(null);
    await storage.setItem('k', 'v');
    expect(await storage.getItem('k')).toBe('v');
    const d = await device();
    await storage.attach(d.active.session.cloud);
    expect(await d.active.session.cloud.sessionItems()).toEqual({ k: 'v' });
    await storage.removeItem('k');
    expect(await d.active.session.cloud.sessionItems()).toEqual({});
  });

  it('a backup holds neither the session nor the link', async () => {
    const d = await device();
    await linkThisDevice(d.deps, d.cloud, d.active, await signedIn(d));
    const snapshot = await d.active.session.snapshot();
    expect(Object.keys(snapshot.meta).filter((k) => k.startsWith('cloud.'))).toEqual([]);
    const restored = await openBackup(
      bytesSource(
        (
          await createBackup(d.deps, d.active, 'correct horse 10', {
            randomBytes: (k) => new Uint8Array(k).fill(3),
            iterations: 10_000,
          })
        ).parts,
      ),
      'correct horse 10',
    );
    expect(JSON.stringify(restored.snapshot)).not.toContain(SESSION_KEY);
    expect(JSON.stringify(restored.snapshot)).not.toContain(ALICE.email);
  });
});
