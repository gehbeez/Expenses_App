// S17 opt-in sign-in and local-to-cloud linking (EP-020, ADR-007, ADR-008). Local-only use never
// reaches this module: the cloud client is created only when the user starts signing in (E6).
import {
  CloudEmailSchema,
  CloudFailure,
  KNOWN_SCHEMA_VERSIONS,
  OtpCodeSchema,
  ProfileSchema,
  splitKnownFields,
  type CloudLink,
  type Profile,
  type Uuid,
} from '@expense-planner/contracts';
import { utf8ToBytes } from '@noble/ciphers/utils.js';
import { sha256 } from '@noble/hashes/sha2.js';
import {
  ALL_ENTITIES,
  BackupError,
  openBackup,
  type BackupCipher,
  type BackupSource,
  type Pbkdf2,
} from './backup.ts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type {
  BackupSnapshot,
  CloudAccountPort,
  CloudProfileRow,
  CloudStatePort,
  CloudUser,
  ProfileSession,
} from './ports.ts';

export type AccountProblem =
  | 'email'
  | 'code'
  | 'network'
  | 'rateLimited'
  | 'notSignedIn'
  /** This device's profile belongs to another account (E2). */
  | 'otherAccount'
  /** Replacing this device's data needs a verified backup of it first (case D). */
  | 'needsBackup'
  /** The backup does not hold this device's current data; make a new one. */
  | 'backupMismatch'
  /** The account's profile is from a newer app version (ADR-018). */
  | 'upgradeRequired'
  /** Another device linked first; decide again (case C or D). */
  | 'accountChanged'
  /** The account holds more than one active profile; nothing is chosen automatically. */
  | 'accountConflict'
  /** This build has no cloud configuration. */
  | 'notConfigured'
  /** EP-023 (D6): an admin suspended the account. */
  | 'suspended'
  /** EP-023 (D9): the account is for administration only. */
  | 'adminAccount'
  | 'unknown';

/** A sign-in or linking problem; `problem` tells the screen which message to show. */
export class AccountError extends Error {
  constructor(
    readonly problem: AccountProblem,
    message: string = problem,
  ) {
    super(message);
    this.name = 'AccountError';
  }
}

function accountError(error: unknown): AccountError {
  if (error instanceof AccountError) return error;
  if (error instanceof CloudFailure) {
    switch (error.problem) {
      case 'network':
        return new AccountError('network');
      case 'invalidCode':
        return new AccountError('code');
      case 'rateLimited':
        return new AccountError('rateLimited');
      case 'notSignedIn':
        return new AccountError('notSignedIn');
      case 'suspended':
        return new AccountError('suspended');
      case 'adminAccount':
        return new AccountError('adminAccount');
      default:
        return new AccountError('unknown', error.message);
    }
  }
  return new AccountError('unknown', error instanceof Error ? error.message : String(error));
}

async function cloudCall<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw accountError(error);
  }
}

/**
 * Storage for the auth client's session (E5). Before a profile database exists (sign-in from
 * S01) it is held in memory only; `attach` writes it into a profile's database, which then
 * keeps it. Never in backups or exports (store.ts leaves the "cloud." keys out).
 */
export class CloudSessionStorage {
  private items = new Map<string, string>();
  private target: CloudStatePort | null = null;

  static async load(target: CloudStatePort | null): Promise<CloudSessionStorage> {
    const storage = new CloudSessionStorage();
    if (target) {
      storage.target = target;
      for (const [key, value] of Object.entries(await target.sessionItems())) {
        storage.items.set(key, value);
      }
    }
    return storage;
  }

  /** True when a session is stored, read without any request (S17 status, E6). */
  get hasItems(): boolean {
    return this.items.size > 0;
  }

  getItem(key: string): Promise<string | null> {
    return Promise.resolve(this.items.get(key) ?? null);
  }

  async setItem(key: string, value: string): Promise<void> {
    this.items.set(key, value);
    await this.target?.setSessionItem(key, value);
  }

  async removeItem(key: string): Promise<void> {
    this.items.delete(key);
    await this.target?.setSessionItem(key, null);
  }

  /** Moves the session into a profile's database (after adopting the account's profile). */
  async attach(target: CloudStatePort): Promise<void> {
    this.target = target;
    for (const [key, value] of this.items) await target.setSessionItem(key, value);
  }
}

/** S17 state read locally, with no request (E6): the link and whether a session is stored. */
export interface CloudStatus {
  link: CloudLink | null;
  signedIn: boolean;
}

export async function cloudStatus(active: OpenProfile): Promise<CloudStatus> {
  const [link, items] = await Promise.all([
    active.session.cloud.link(),
    active.session.cloud.sessionItems(),
  ]);
  return { link, signedIn: Object.keys(items).length > 0 };
}

/** Emails a one-time code (E1). Returns the normalized address the code was sent to. */
export async function requestSignInCode(account: CloudAccountPort, email: string): Promise<string> {
  const parsed = CloudEmailSchema.safeParse(email);
  if (!parsed.success) throw new AccountError('email');
  await cloudCall(() => account.requestCode(parsed.data));
  return parsed.data;
}

export async function verifySignInCode(
  account: CloudAccountPort,
  email: string,
  code: string,
): Promise<CloudUser> {
  const address = CloudEmailSchema.safeParse(email);
  if (!address.success) throw new AccountError('email');
  const otp = OtpCodeSchema.safeParse(code);
  if (!otp.success) throw new AccountError('code');
  return cloudCall(() => account.verifyCode(address.data, otp.data));
}

/**
 * What signing in means for this device (E2). Read-only: nothing is uploaded or changed.
 * - `linked`: already linked to this account; nothing to do.
 * - `otherAccount`: this device is linked to a different account; it stays local.
 * - `newCloud` (A): the account has no profile; "Link this device" uploads this profile row.
 * - `sameProfile` (B): the account holds this device's profile (e.g. a restored backup).
 * - `adopt` (C): the account has another profile and this device has no records.
 * - `conflict` (D): the account has another profile and this device has records.
 * - `noLocalProfile`: signed in from S01 and the account has no profile yet.
 */
export type LinkDecision =
  | { kind: 'linked'; link: CloudLink }
  | { kind: 'otherAccount' }
  | { kind: 'newCloud' }
  | { kind: 'sameProfile' }
  | { kind: 'adopt'; profile: Profile }
  | { kind: 'conflict'; profile: Profile }
  | { kind: 'noLocalProfile' };

/**
 * True when the profile database holds anything the user made: any ledger entry, any record
 * other than the profile, or a category that is not an untouched built-in one.
 */
export async function hasLocalRecords(session: ProfileSession): Promise<boolean> {
  const snapshot = await session.snapshot();
  if (snapshot.entries.length > 0) return true;
  for (const [table, rows] of Object.entries(snapshot.records)) {
    if (table === 'profile') continue;
    if (table === 'categories') {
      const touched = rows.some((row) => {
        const c = row as { seedKey?: unknown; version?: unknown };
        return c.seedKey === null || c.seedKey === undefined || c.version !== 0;
      });
      if (touched) return true;
      continue;
    }
    if (rows.length > 0) return true;
  }
  return false;
}

/**
 * The account's one active profile. The server accepts only the first one committed per
 * account, so more than one is never chosen between: it is reported for the user to resolve.
 */
function accountProfile(rows: CloudProfileRow[]): Profile {
  if (rows.length !== 1) throw new AccountError('accountConflict');
  const row = rows[0] as CloudProfileRow;
  // ADR-051: a profile from a newer app keeps the fields this one does not know.
  const version = (row.data as { schemaVersion?: unknown }).schemaVersion;
  const parts = splitKnownFields('profile', row.data);
  const parsed = ProfileSchema.safeParse(parts.known);
  if (parsed.success && !(typeof version === 'number' && version > KNOWN_SCHEMA_VERSIONS.profile)) {
    return { ...parsed.data, ...parts.unknown };
  }
  throw new AccountError(
    typeof version === 'number' && version > KNOWN_SCHEMA_VERSIONS.profile
      ? 'upgradeRequired'
      : 'unknown',
    `cloud profile ${row.id} is not readable`,
  );
}

export async function decideLink(
  account: CloudAccountPort,
  active: OpenProfile | null,
  user: CloudUser,
): Promise<LinkDecision> {
  if (active) {
    const link = await active.session.cloud.link();
    if (link !== null) {
      return link.userId === user.id ? { kind: 'linked', link } : { kind: 'otherAccount' };
    }
  }
  const rows = await cloudCall(() => account.profiles());
  if (!active) {
    return rows.length === 0
      ? { kind: 'noLocalProfile' }
      : { kind: 'adopt', profile: accountProfile(rows) };
  }
  if (rows.length === 0) return { kind: 'newCloud' };
  if (rows.length === 1 && rows[0]?.id === active.profile.id) return { kind: 'sameProfile' };
  const profile = accountProfile(rows);
  return (await hasLocalRecords(active.session))
    ? { kind: 'conflict', profile }
    : { kind: 'adopt', profile };
}

/**
 * Links this device's profile to the account (cases A and B). In case A this uploads the
 * profile row, the only upload in EP-020. Safe to retry: a profile row this account already
 * holds is case B. A row held by another account fails with `otherAccount`, and the device
 * stays local.
 */
export async function linkThisDevice(
  deps: AppDeps,
  account: CloudAccountPort,
  active: OpenProfile,
  user: CloudUser,
): Promise<CloudLink> {
  const decision = await decideLink(account, active, user);
  switch (decision.kind) {
    case 'linked':
      return decision.link;
    case 'newCloud': {
      const profile = (await active.session.profiles.get()) ?? active.profile;
      const result = await cloudCall(() => account.insertProfile(profile));
      if (result === 'taken') throw new AccountError('otherAccount');
      if (result === 'accountHasProfile') throw new AccountError('accountChanged');
      break;
    }
    case 'sameProfile':
      break;
    case 'otherAccount':
      throw new AccountError('otherAccount');
    default:
      throw new AccountError('unknown', `cannot link in case ${decision.kind}`);
  }
  const link: CloudLink = {
    userId: user.id,
    email: user.email,
    profileId: active.profile.id,
    linkedAt: deps.clock.now(),
    awaitingData: false,
  };
  await active.session.cloud.setLink(link);
  deps.events.emit(['settings']);
  return link;
}

/** A digest of the profile's records and ledger; meta (export dates, settings keys) is left out. */
function dataDigest(snapshot: BackupSnapshot): string {
  const bytes = sha256(
    utf8ToBytes(
      JSON.stringify([snapshot.records, snapshot.entries, snapshot.revisions, snapshot.commands]),
    ),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Evidence that a backup holding exactly this device's current data was made and reopened. */
export interface ReplaceProof {
  digest: string;
  backupCreatedAt: string;
}

/**
 * Case D: reopens the backup just made (decrypts it with the passphrase) and checks that it
 * holds exactly this device's current data. Only this proof unlocks the replacement; a
 * checkbox alone does not.
 */
export async function verifyBackupForReplace(
  active: OpenProfile,
  file: BackupSource | string,
  passphrase: string,
  pbkdf2?: Pbkdf2,
  cipher?: BackupCipher,
): Promise<ReplaceProof> {
  let opened;
  try {
    opened = await openBackup(file, passphrase, pbkdf2, cipher);
  } catch (error) {
    if (error instanceof BackupError) throw new AccountError('backupMismatch', error.problem);
    throw error;
  }
  const current = dataDigest(await active.session.snapshot());
  if (opened.profileId !== active.session.profileId || dataDigest(opened.snapshot) !== current) {
    throw new AccountError('backupMismatch');
  }
  return { digest: current, backupCreatedAt: opened.createdAt };
}

function emptySnapshot(profile: Profile): BackupSnapshot {
  const records: Record<string, object[]> = {};
  for (const table of Object.keys(KNOWN_SCHEMA_VERSIONS)) records[table] = [];
  records['profile'] = [profile];
  return { records, entries: [], revisions: [], commands: [], meta: {} };
}

/**
 * Adopts the account's profile on this device (cases C and D): a new local database holding
 * only the profile row, as a restore of another profile does (EP-028). The rest of the data
 * arrives with sync (EP-021). In case D it needs a `ReplaceProof` from
 * `verifyBackupForReplace`, matching the data as it is now. The old database is erased only
 * after the new one is written and linked.
 */
export async function adoptAccountProfile(
  deps: AppDeps,
  active: OpenProfile | null,
  user: CloudUser,
  profile: Profile,
  storage: CloudSessionStorage,
  options: { proof: ReplaceProof | null },
): Promise<OpenProfile> {
  if (active && (await hasLocalRecords(active.session))) {
    // Case D: only a verified backup of the current data allows the replacement. Data that
    // changed after the backup needs a new one.
    if (options.proof === null) throw new AccountError('needsBackup');
    if (dataDigest(await active.session.snapshot()) !== options.proof.digest) {
      throw new AccountError('backupMismatch');
    }
  }
  const registry = await deps.registry.load();
  let deviceId = registry.deviceId;
  if (deviceId === null) {
    deviceId = deps.ids.newId();
    await deps.registry.update({ deviceId });
  }
  const target: Uuid = profile.id;
  if (active?.session.profileId === target) {
    throw new AccountError('unknown', 'the account already holds this profile (case B)');
  }
  const session = await deps.opener.open(target, deviceId);
  try {
    await session.replaceAll(emptySnapshot(profile));
    await session.cloud.setLink({
      userId: user.id,
      email: user.email,
      profileId: target,
      linkedAt: deps.clock.now(),
      awaitingData: true,
    });
    await storage.attach(session.cloud);
  } catch (error) {
    await session.close().catch(() => undefined);
    if (target !== registry.activeProfileId) await deps.opener.erase(target);
    throw accountError(error);
  }
  await session.close();
  await deps.registry.update({
    activeProfileId: target,
    pendingProfileId: null,
    language: profile.locale,
  });
  if (active) await active.session.close();
  const old = new Set(
    [active?.session.profileId, registry.activeProfileId, registry.pendingProfileId].filter(
      (id): id is string => typeof id === 'string' && id !== target,
    ),
  );
  for (const id of old) await deps.opener.erase(id);
  const reopened = await deps.opener.open(target, deviceId);
  const stored = await reopened.profiles.get();
  if (stored === null) throw new AccountError('unknown', 'adopted profile is missing');
  deps.events.emit(ALL_ENTITIES);
  return { session: reopened, profile: stored };
}

/** Ends the session on this device (E3). Local data and the link stay; works offline. */
export async function signOutOfCloud(deps: AppDeps, account: CloudAccountPort): Promise<void> {
  await cloudCall(() => account.signOut());
  deps.events.emit(['settings']);
}

/**
 * Deletes the caller's cloud rows and account (E4). Local data stays; the link is removed and
 * the device becomes local-only.
 */
export async function deleteCloudData(
  deps: AppDeps,
  account: CloudAccountPort,
  active: OpenProfile | null,
): Promise<void> {
  await cloudCall(() => account.deleteCloudData());
  if (active) await active.session.cloud.setLink(null);
  await cloudCall(() => account.signOut());
  deps.events.emit(['settings']);
}

/**
 * True while an adopted profile waits for its data from sync (EP-021). Screens show a notice
 * and category creation waits, so no duplicate of a cloud category is made.
 */
export async function awaitingCloudData(session: ProfileSession): Promise<boolean> {
  return (await session.cloud.link())?.awaitingData === true;
}

/**
 * Creates the cloud adapter with the session kept in this profile's database, or in memory
 * before a profile exists (S01). The first call that may reach the network (E6).
 */
export async function openCloudAccount(
  deps: AppDeps,
  active: OpenProfile | null,
): Promise<{ account: CloudAccountPort; storage: CloudSessionStorage }> {
  const storage = await CloudSessionStorage.load(active?.session.cloud ?? null);
  const account = deps.cloud ? await deps.cloud(storage) : null;
  if (account === null) throw new AccountError('notConfigured');
  return { account, storage };
}

/** True when this build can sign in; reads configuration only, makes no request. */
export function cloudConfigured(deps: AppDeps): boolean {
  return deps.cloud !== undefined;
}
