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
import { checkPhotoFiles } from './photos.ts';
import type { BackupSnapshot } from './ports.ts';

/** Version of the backup file itself; an app refuses a file with a higher one (ADR-018). */
export const BACKUP_FORMAT = 3;

/**
 * Tables added after format 1: people and debts (format 2, EP-016) and photos (format 3, EP-094).
 * An earlier backup has none of them, and restores them empty.
 */
const TABLES_ADDED_LATER: ReadonlySet<string> = new Set([
  'people',
  'debts',
  'debt_settlements',
  'attachments',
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

/** One photo's bytes in a backup (format 3, EP-094): the JPEG and its thumbnail, base64. */
export interface BackupPhoto {
  id: Uuid;
  full: string;
  thumb: string;
}

/** What a backup holds once decrypted. Photos come with format 3 (EP-094, R7). */
export interface BackupPayload {
  profileId: Uuid;
  snapshot: BackupSnapshot;
  attachments: BackupPhoto[];
}

/** A decrypted, checked backup, ready to restore. */
export interface OpenedBackup {
  createdAt: string;
  profileId: Uuid;
  profileName: string | null;
  locale: Locale;
  wallets: number;
  ledgerEntries: number;
  /** Photos with their bytes in the file (EP-094). */
  photos: number;
  snapshot: BackupSnapshot;
  attachments: BackupPhoto[];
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
const CODES = Array.from(ALPHABET, (ch) => ch.charCodeAt(0));
const PAD = '='.charCodeAt(0);
/** Character code to its 6-bit value; padding and anything else read as 0 (checked above). */
const VALUES = new Uint8Array(128);
for (let i = 0; i < ALPHABET.length; i += 1) VALUES[ALPHABET.charCodeAt(i)] = i;

/** Plain base64, the same on Hermes, browsers and Node. */
export function toBase64(bytes: Uint8Array): string {
  // Built in chunks: one array slot per character overflows at a few tens of MB (EP-094 photos).
  const chunks: string[] = [];
  const CHUNK = 3 * 8192;
  for (let start = 0; start < bytes.length; start += CHUNK) {
    const end = Math.min(start + CHUNK, bytes.length);
    const codes = new Array<number>(Math.ceil((end - start) / 3) * 4);
    let n = 0;
    for (let i = start; i < end; i += 3) {
      const a = bytes[i]!;
      const b = i + 1 < end ? bytes[i + 1]! : undefined;
      const c = i + 2 < end ? bytes[i + 2]! : undefined;
      codes[n++] = CODES[a >> 2]!;
      codes[n++] = CODES[((a & 3) << 4) | ((b ?? 0) >> 4)]!;
      codes[n++] = b === undefined ? PAD : CODES[((b & 15) << 2) | ((c ?? 0) >> 6)]!;
      codes[n++] = c === undefined ? PAD : CODES[c & 63]!;
    }
    chunks.push(String.fromCharCode(...codes));
  }
  return chunks.join('');
}

export function fromBase64(text: string): Uint8Array {
  if (text.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(text)) {
    throw new BackupError('notABackup');
  }
  const padding = text.endsWith('==') ? 2 : text.endsWith('=') ? 1 : 0;
  const bytes = new Uint8Array((text.length / 4) * 3 - padding);
  let n = 0;
  for (let i = 0; i < text.length; i += 4) {
    const triple =
      (VALUES[text.charCodeAt(i)]! << 18) |
      (VALUES[text.charCodeAt(i + 1)]! << 12) |
      (VALUES[text.charCodeAt(i + 2)]! << 6) |
      VALUES[text.charCodeAt(i + 3)]!;
    if (n < bytes.length) bytes[n++] = (triple >> 16) & 255;
    if (n < bytes.length) bytes[n++] = (triple >> 8) & 255;
    if (n < bytes.length) bytes[n++] = triple & 255;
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

export interface BackupOptions {
  /** "Include photos" on S16 (D7), on by default. Off, the file holds no photo rows or bytes. */
  includePhotos?: boolean;
}

/** Photo rows a backup carries: live ones, as removed photos have no bytes to restore. */
function livePhotoRows(snapshot: BackupSnapshot): { id: Uuid }[] {
  return ((snapshot.records['attachments'] ?? []) as { id: Uuid; deletedAt: unknown }[]).filter(
    (a) => a.deletedAt === null,
  );
}

/**
 * Encrypts every stored row of the open profile into one backup file's text, with its photos
 * unless they are left out (D7). A photo whose file is missing on this device keeps its row, and
 * shows as not available after a restore, as it does here.
 */
export async function createBackup(
  deps: AppDeps,
  open: OpenProfile,
  passphrase: string,
  crypto: BackupCrypto,
  options: BackupOptions = {},
): Promise<{ text: string; fileName: string }> {
  if ([...passphrase].length < MIN_PASSPHRASE_LENGTH) throw new BackupError('passphraseTooShort');
  const snapshot = await open.session.snapshot();
  const attachments: BackupPhoto[] = [];
  if (options.includePhotos === false) {
    snapshot.records['attachments'] = [];
  } else {
    const rows = livePhotoRows(snapshot);
    snapshot.records['attachments'] = rows;
    for (const row of rows) {
      const full = await open.session.photoFiles.get(row.id, 'full');
      const thumb = await open.session.photoFiles.get(row.id, 'thumb');
      if (full === null || thumb === null) continue;
      attachments.push({ id: row.id, full: toBase64(full), thumb: toBase64(thumb) });
    }
  }
  const payload: BackupPayload = { profileId: open.session.profileId, snapshot, attachments };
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
    // A table added after the backup was made restores empty.
    if (records[table] === undefined && TABLES_ADDED_LATER.has(table)) records[table] = [];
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
    attachments: checkedPhotos(value['attachments'], records['attachments'] as unknown[]),
    profile,
  };
}

/** A file's photo bytes: each one names a photo row of the same file (EP-094). */
function checkedPhotos(value: unknown, rows: unknown[]): BackupPhoto[] {
  if (value === undefined) return [];
  if (!Array.isArray(value)) throw new BackupError('damaged');
  const rowIds = new Set(rows.map((r) => (isObject(r) ? r['id'] : undefined)));
  const seen = new Set<string>();
  for (const photo of value) {
    if (
      !isObject(photo) ||
      typeof photo['id'] !== 'string' ||
      typeof photo['full'] !== 'string' ||
      typeof photo['thumb'] !== 'string' ||
      !rowIds.has(photo['id']) ||
      seen.has(photo['id'])
    ) {
      throw new BackupError('damaged');
    }
    seen.add(photo['id']);
  }
  return value as BackupPhoto[];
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
    photos: payload.attachments.length,
    snapshot: payload.snapshot,
    attachments: payload.attachments,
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
  'photos',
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
  // EP-094: the photo files go in first; files the device did not have before are removed again
  // if anything fails, so a failed restore leaves the current photos as they were.
  const before = new Set(await session.photoFiles.ids());
  const written: Uuid[] = [];
  try {
    for (const photo of backup.attachments) {
      await session.photoFiles.put(photo.id, fromBase64(photo.full), fromBase64(photo.thumb));
      if (!before.has(photo.id)) written.push(photo.id);
    }
    await session.replaceAll(backup.snapshot);
  } catch (error) {
    for (const id of written) await session.photoFiles.remove(id).catch(() => undefined);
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
  // Files of photos the restore replaced have no row any more.
  await checkPhotoFiles({ session: reopened, profile }).catch(() => undefined);
  deps.events.emit(ALL_ENTITIES);
  return { session: reopened, profile };
}
