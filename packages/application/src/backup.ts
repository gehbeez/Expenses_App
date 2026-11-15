// Encrypted local backup and restore (EP-028, ADR-008, ADR-018; Batch 5 plan D5, D6).
import { gcm } from '@noble/ciphers/aes.js';
import { bytesToUtf8, utf8ToBytes } from '@noble/ciphers/utils.js';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import {
  DATA_FORMAT,
  KNOWN_SCHEMA_VERSIONS,
  type Locale,
  type Profile,
  type Uuid,
} from '@expense-planner/contracts';
import type { AppDeps, OpenProfile } from './onboarding.ts';
import type { BackupSnapshot } from './ports.ts';

/** Version of the backup file itself; an app refuses a file with a higher one (ADR-018). */
export const BACKUP_FORMAT = 2;

/** Format 2 (EP-016) adds these tables; a format 1 backup has none and restores them empty. */
const TABLES_ADDED_IN_FORMAT_2: ReadonlySet<string> = new Set([
  'people',
  'debts',
  'debt_settlements',
]);
export const BACKUP_FILE_MARKER = 'expense-planner-backup';
/**
 * PBKDF2-SHA256 iterations for new files (OWASP guidance). Pure JS took 38 s for 200,000 on
 * Hermes (docs/ep-028/verification.md), so the apps pass a native `pbkdf2`. Stored in each file.
 */
export const BACKUP_ITERATIONS = 600_000;
/** Bounds on a file's iteration count, so a crafted file cannot hang the app. */
const MIN_ITERATIONS = 10_000;
const MAX_ITERATIONS = 5_000_000;
/** ADR-008: at least 10 characters, entered twice. */
export const MIN_PASSPHRASE_LENGTH = 10;

export type BackupProblem =
  /** Not a backup file, or not one this app can read the header of. */
  | 'notABackup'
  /** Made by a newer app: nothing is restored (ADR-018). */
  | 'newerVersion'
  /** AES-GCM cannot tell a wrong passphrase from a changed file. */
  | 'wrongPassphraseOrDamaged'
  /** Decrypted, but its contents are not a valid backup. */
  | 'damaged'
  | 'passphraseTooShort'
  | 'passphrasesDiffer'
  | 'notAcknowledged';

export class BackupError extends Error {
  constructor(readonly problem: BackupProblem) {
    super(`backup: ${problem}`);
    this.name = 'BackupError';
  }
}

interface BackupHeader {
  app: typeof BACKUP_FILE_MARKER;
  format: number;
  dataFormat: number;
  tableVersions: Record<string, number>;
  createdAt: string;
  kdf: { name: 'PBKDF2-SHA256'; iterations: number; salt: string };
  cipher: { name: 'AES-256-GCM'; iv: string };
}

/** What a backup holds once decrypted. Attachments are reserved for a later format (D5). */
export interface BackupPayload {
  profileId: Uuid;
  snapshot: BackupSnapshot;
  attachments: [];
}

/** A decrypted, checked backup, ready to restore. */
export interface OpenedBackup {
  createdAt: string;
  profileId: Uuid;
  profileName: string | null;
  locale: Locale;
  wallets: number;
  ledgerEntries: number;
  snapshot: BackupSnapshot;
}

/**
 * PBKDF2-HMAC-SHA256 from a platform library (WebCrypto, native crypto on Android). Any correct
 * implementation gives the same key, so a file opens on every platform.
 */
export type Pbkdf2 = (
  password: Uint8Array,
  salt: Uint8Array,
  iterations: number,
  length: number,
) => Promise<Uint8Array>;

/** The pure JS fallback (@noble/hashes), used when no platform function is given. */
export const pbkdf2Js: Pbkdf2 = (password, salt, iterations, length) =>
  pbkdf2Async(sha256, password, salt, { c: iterations, dkLen: length });

export interface BackupCrypto {
  randomBytes: (length: number) => Uint8Array;
  /** Tests use fewer iterations; files always record their own count. */
  iterations?: number;
  pbkdf2?: Pbkdf2;
}

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** Plain base64, the same on Hermes, browsers and Node. */
export function toBase64(bytes: Uint8Array): string {
  const out: string[] = [];
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]!;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    out.push(
      ALPHABET[a >> 2]!,
      ALPHABET[((a & 3) << 4) | ((b ?? 0) >> 4)]!,
      b === undefined ? '=' : ALPHABET[((b & 15) << 2) | ((c ?? 0) >> 6)]!,
      c === undefined ? '=' : ALPHABET[c & 63]!,
    );
  }
  return out.join('');
}

export function fromBase64(text: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(text) || text.length % 4 !== 0) {
    throw new BackupError('notABackup');
  }
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array((text.length / 4) * 3 - padding);
  let n = 0;
  for (let i = 0; i < text.length; i += 4) {
    const v = [0, 1, 2, 3].map((k) => Math.max(0, ALPHABET.indexOf(text[i + k]!)));
    const triple = (v[0]! << 18) | (v[1]! << 12) | (v[2]! << 6) | v[3]!;
    for (const shift of [16, 8, 0]) if (n < bytes.length) bytes[n++] = (triple >> shift) & 255;
  }
  return bytes;
}

/** Header fields in a fixed order: authenticated with the data, so no field can be changed. */
function headerBytes(h: BackupHeader): Uint8Array {
  const ordered = {
    app: h.app,
    format: h.format,
    dataFormat: h.dataFormat,
    tableVersions: Object.fromEntries(
      Object.keys(h.tableVersions)
        .sort()
        .map((k) => [k, h.tableVersions[k]]),
    ),
    createdAt: h.createdAt,
    kdf: { name: h.kdf.name, iterations: h.kdf.iterations, salt: h.kdf.salt },
    cipher: { name: h.cipher.name, iv: h.cipher.iv },
  };
  return utf8ToBytes(JSON.stringify(ordered));
}

function deriveKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
  pbkdf2: Pbkdf2 = pbkdf2Js,
): Promise<Uint8Array> {
  return pbkdf2(utf8ToBytes(passphrase.normalize('NFC')), salt, iterations, 32);
}

/** S16 create form rules (ADR-008). */
export function checkNewPassphrase(
  passphrase: string,
  repeated: string,
  acknowledged: boolean,
): BackupProblem | null {
  if ([...passphrase].length < MIN_PASSPHRASE_LENGTH) return 'passphraseTooShort';
  if (passphrase !== repeated) return 'passphrasesDiffer';
  if (!acknowledged) return 'notAcknowledged';
  return null;
}

export function backupFileName(createdAt: string): string {
  return `expense-planner-backup-${createdAt.slice(0, 10)}.epbackup`;
}

/** Encrypts every stored row of the open profile into one backup file's text. */
export async function createBackup(
  deps: AppDeps,
  open: OpenProfile,
  passphrase: string,
  crypto: BackupCrypto,
): Promise<{ text: string; fileName: string }> {
  if ([...passphrase].length < MIN_PASSPHRASE_LENGTH) throw new BackupError('passphraseTooShort');
  const snapshot = await open.session.snapshot();
  const payload: BackupPayload = { profileId: open.session.profileId, snapshot, attachments: [] };
  const createdAt = deps.clock.now();
  return {
    text: await sealBackup(payload, passphrase, crypto, {
      format: BACKUP_FORMAT,
      tableVersions: { ...KNOWN_SCHEMA_VERSIONS },
      createdAt,
    }),
    fileName: backupFileName(createdAt),
  };
}

/**
 * Encrypts a payload into a backup file's text, under a header with this format and these table
 * versions. `createBackup` uses the current ones; tests use it to make files of earlier formats.
 */
export async function sealBackup(
  payload: BackupPayload,
  passphrase: string,
  crypto: BackupCrypto,
  version: { format: number; tableVersions: Record<string, number>; createdAt: string },
): Promise<string> {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const iterations = crypto.iterations ?? BACKUP_ITERATIONS;
  const header: BackupHeader = {
    app: BACKUP_FILE_MARKER,
    format: version.format,
    dataFormat: DATA_FORMAT,
    tableVersions: version.tableVersions,
    createdAt: version.createdAt,
    kdf: { name: 'PBKDF2-SHA256', iterations, salt: toBase64(salt) },
    cipher: { name: 'AES-256-GCM', iv: toBase64(iv) },
  };
  const key = await deriveKey(passphrase, salt, iterations, crypto.pbkdf2);
  const plain = utf8ToBytes(JSON.stringify(payload));
  const sealed = gcm(key, iv, headerBytes(header)).encrypt(plain);
  return JSON.stringify({ ...header, ciphertext: toBase64(sealed) });
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

/** Reads the header, refusing a newer or foreign file before any key is derived. */
function parseHeader(text: string): { header: BackupHeader; ciphertext: string } {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new BackupError('notABackup');
  }
  if (!isObject(file) || file['app'] !== BACKUP_FILE_MARKER) throw new BackupError('notABackup');
  const { format, dataFormat, tableVersions, createdAt, kdf, cipher, ciphertext } = file;
  if (typeof format !== 'number' || typeof dataFormat !== 'number') {
    throw new BackupError('notABackup');
  }
  if (format > BACKUP_FORMAT || dataFormat > DATA_FORMAT) throw new BackupError('newerVersion');
  if (!isObject(tableVersions)) throw new BackupError('notABackup');
  const known: Record<string, number> = KNOWN_SCHEMA_VERSIONS;
  for (const [table, version] of Object.entries(tableVersions)) {
    if (typeof version !== 'number') throw new BackupError('notABackup');
    if (!(table in known) || version > known[table]!) throw new BackupError('newerVersion');
  }
  if (
    typeof createdAt !== 'string' ||
    !isObject(kdf) ||
    kdf['name'] !== 'PBKDF2-SHA256' ||
    typeof kdf['salt'] !== 'string' ||
    typeof kdf['iterations'] !== 'number' ||
    !Number.isInteger(kdf['iterations']) ||
    kdf['iterations'] < MIN_ITERATIONS ||
    kdf['iterations'] > MAX_ITERATIONS ||
    !isObject(cipher) ||
    cipher['name'] !== 'AES-256-GCM' ||
    typeof cipher['iv'] !== 'string' ||
    typeof ciphertext !== 'string'
  ) {
    throw new BackupError('notABackup');
  }
  return {
    header: {
      app: BACKUP_FILE_MARKER,
      format,
      dataFormat,
      tableVersions: tableVersions as Record<string, number>,
      createdAt,
      kdf: { name: 'PBKDF2-SHA256', iterations: kdf['iterations'], salt: kdf['salt'] },
      cipher: { name: 'AES-256-GCM', iv: cipher['iv'] },
    },
    ciphertext,
  };
}

/** Checks the decrypted contents: one profile, every row owned by it. */
function checkedPayload(value: unknown): BackupPayload & { profile: Profile } {
  if (!isObject(value) || typeof value['profileId'] !== 'string') throw new BackupError('damaged');
  const snapshot = value['snapshot'];
  if (
    !isObject(snapshot) ||
    !isObject(snapshot['records']) ||
    !Array.isArray(snapshot['entries']) ||
    !Array.isArray(snapshot['revisions']) ||
    !Array.isArray(snapshot['commands']) ||
    !isObject(snapshot['meta'])
  ) {
    throw new BackupError('damaged');
  }
  const profileId = value['profileId'];
  const records = snapshot['records'];
  for (const table of Object.keys(KNOWN_SCHEMA_VERSIONS)) {
    // A table added after the backup was made (people and debts, format 2) restores empty.
    if (records[table] === undefined && TABLES_ADDED_IN_FORMAT_2.has(table)) records[table] = [];
    const rows = records[table];
    if (!Array.isArray(rows)) throw new BackupError('damaged');
    for (const row of rows) {
      if (!isObject(row) || row['ownerId'] !== profileId) throw new BackupError('damaged');
    }
  }
  const ledgerRows: unknown[] = [
    ...(snapshot['entries'] as unknown[]),
    ...(snapshot['revisions'] as unknown[]),
  ];
  for (const row of ledgerRows) {
    if (!isObject(row) || row['ownerId'] !== profileId) throw new BackupError('damaged');
  }
  const profiles = records['profile'] as Profile[];
  const profile = profiles[0];
  if (profiles.length !== 1 || profile?.id !== profileId) throw new BackupError('damaged');
  return {
    profileId,
    snapshot: snapshot as unknown as BackupSnapshot,
    attachments: [],
    profile,
  };
}

/**
 * Decrypts and checks a backup file. Nothing is written: a wrong passphrase, a damaged file or a
 * newer format fails here with a BackupError.
 */
export async function openBackup(
  text: string,
  passphrase: string,
  pbkdf2?: Pbkdf2,
): Promise<OpenedBackup> {
  const { header, ciphertext } = parseHeader(text);
  const key = await deriveKey(
    passphrase,
    fromBase64(header.kdf.salt),
    header.kdf.iterations,
    pbkdf2,
  );
  let plain: Uint8Array;
  try {
    plain = gcm(key, fromBase64(header.cipher.iv), headerBytes(header)).decrypt(
      fromBase64(ciphertext),
    );
  } catch {
    throw new BackupError('wrongPassphraseOrDamaged');
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytesToUtf8(plain));
  } catch {
    throw new BackupError('damaged');
  }
  const payload = checkedPayload(parsed);
  return {
    createdAt: header.createdAt,
    profileId: payload.profileId,
    profileName: payload.profile.name,
    locale: payload.profile.locale,
    wallets: payload.snapshot.records['wallets']?.length ?? 0,
    ledgerEntries: payload.snapshot.entries.length,
    snapshot: payload.snapshot,
  };
}

export const ALL_ENTITIES = [
  'profile',
  'settings',
  'wallets',
  'categories',
  'transactions',
  'ledger',
  'templates',
  'budgets',
  'recurring',
  'rates',
  'people',
  'debts',
] as const;

/**
 * Restores a backup, replacing everything on this device (D6: never a merge). From S01 there is
 * no active profile; from S16 the screen confirms first. The rows are written in one
 * transaction, so a failure or a crash midway leaves the current data as it was. Only after
 * they are written does the device switch to the restored profile and erase the old one.
 */
export async function restoreBackup(
  deps: AppDeps,
  active: OpenProfile | null,
  backup: OpenedBackup,
): Promise<OpenProfile> {
  const registry = await deps.registry.load();
  let deviceId = registry.deviceId;
  if (deviceId === null) {
    deviceId = deps.ids.newId();
    await deps.registry.update({ deviceId });
  }
  const target = backup.profileId;
  const sameProfile = active?.session.profileId === target;
  const session = sameProfile ? active.session : await deps.opener.open(target, deviceId);
  try {
    await session.replaceAll(backup.snapshot);
  } catch (error) {
    if (!sameProfile) {
      await session.close().catch(() => undefined);
      if (target !== registry.activeProfileId) await deps.opener.erase(target);
    }
    if (error instanceof BackupError) throw error;
    throw new BackupError('damaged');
  }
  await session.close();
  await deps.registry.update({
    activeProfileId: target,
    pendingProfileId: null,
    language: backup.locale,
  });
  if (active && !sameProfile) await active.session.close();
  const old = new Set(
    [active?.session.profileId, registry.activeProfileId, registry.pendingProfileId].filter(
      (id): id is string => typeof id === 'string' && id !== target,
    ),
  );
  for (const id of old) await deps.opener.erase(id);
  // Reopened, so no repository keeps a cache of the replaced rows.
  const reopened = await deps.opener.open(target, deviceId);
  const profile = await reopened.profiles.get();
  if (profile === null) throw new BackupError('damaged');
  deps.events.emit(ALL_ENTITIES);
  return { session: reopened, profile };
}
