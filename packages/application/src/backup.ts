// Encrypted local backup and restore (EP-028, ADR-008, ADR-018; Batch 5 plan D5, D6).
import { gcm } from '@noble/ciphers/aes.js';
import { bytesToUtf8, concatBytes, utf8ToBytes } from '@noble/ciphers/utils.js';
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

/**
 * Version of the backup file itself; an app refuses a file with a higher one (ADR-018). Format 4
 * (EP-095) keeps the format 3 layout and adds the savings goal tables (ADR-041); format 5
 * (EP-039) adds the tag and event tables (ADR-045); format 6 (EP-053, Batch 8 D6) keeps that
 * layout and adds Home preferences.
 * Format 7 (EP-038 PR B) keeps that layout and adds repayment schedules. Format 8 (Batch 11)
 * keeps it and adds member budgets and payment cards. Format 9 (EP-017) keeps it and adds
 * purchases paid from several wallets and receipts. Format 10 (EP-045) keeps it and adds merchants
 * and products. Format 11 (EP-042) keeps it and adds assets, their valuations and ownership
 * changes. Format 12 (EP-042 part 2) adds damage records. Format 13 (EP-043) adds gold holdings,
 * their trades and prices; investment tracking travels in the wallet record. Format 14 (EP-103)
 * adds the profile settings that sync.
 */
export const BACKUP_FORMAT = 14;

/**
 * Tables added after format 1: people and debts (format 2, EP-016), photos (format 3, EP-094),
 * savings goals (format 4, EP-095), tags and events (format 5, EP-039) and Home preferences
 * (format 6, EP-053). An earlier backup has none of them, and restores them empty: Home then shows
 * its defaults.
 */
const TABLES_ADDED_LATER: ReadonlySet<string> = new Set([
  'people',
  'debts',
  'debt_settlements',
  'attachments',
  'goals',
  'goal_entries',
  'tags',
  'events',
  'dashboard_preferences',
  // EP-038 PR B (format 7): repayment schedules; an earlier backup has none.
  'debt_schedule_versions',
  'debt_schedule_items',
  // Batch 11 (format 8): member budgets (EP-040), payment cards, wallet details (EP-041) and the
  // household record (option A); an earlier backup has none.
  'member_budgets',
  'payment_cards',
  'wallet_details',
  'household',
  // EP-017 (format 9): purchase groups and receipts (ADR-022, ADR-052); an earlier backup has none.
  'transaction_groups',
  'receipts',
  // EP-045 (format 10): merchants and products (ADR-053); an earlier backup has none.
  'merchants',
  'products',
  // EP-042 (format 11): assets, valuations and ownership changes; an earlier backup has none.
  'assets',
  'asset_valuations',
  'asset_ownership',
  // EP-042 part 2 (format 12): damage records (ADR-029); an earlier backup has none.
  'asset_events',
  // EP-043 (format 13): gold holdings, trades and prices (ADR-031); an earlier backup has none.
  'holdings',
  'holding_trades',
  'holding_prices',
  // EP-103 (format 14): the profile settings that sync; an earlier backup has none, so each
  // setting keeps this device's own value.
  'profile_settings',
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

/** What a format 1 or 2 backup holds once decrypted; those files have no photo bytes. */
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
  /** Photos whose bytes the file holds (EP-094, format 3). */
  photos: number;
  snapshot: BackupSnapshot;
  /** Reads and decrypts the file's photos one at a time, in order (format 3). */
  readPhotos: () => AsyncGenerator<{ id: Uuid; full: Uint8Array; thumb: Uint8Array }>;
}

/**
 * A backup file read in pieces (EP-094), so a file with many photos is never one string in
 * memory: a picked file on web (`Blob.slice`), a file handle on Android.
 */
export interface BackupSource {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

/** A source over bytes in memory, or a file's text (formats 1 and 2, and tests). */
export function bytesSource(data: Uint8Array | string | readonly Uint8Array[]): BackupSource {
  const bytes =
    typeof data === 'string'
      ? utf8ToBytes(data)
      : data instanceof Uint8Array
        ? data
        : concatBytes(...data);
  return {
    size: bytes.length,
    read: (offset, length) => Promise.resolve(bytes.slice(offset, offset + length)),
  };
}

/**
 * AES-256-GCM from a platform library (WebCrypto, native crypto on Android), as for PBKDF2: the
 * pure JS one took most of a minute for 50 MB of photos. `seal` returns ciphertext then tag;
 * `open` throws when the tag does not match.
 */
export interface BackupCipher {
  seal(key: Uint8Array, nonce: Uint8Array, plain: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
  open(
    key: Uint8Array,
    nonce: Uint8Array,
    sealed: Uint8Array,
    aad: Uint8Array,
  ): Promise<Uint8Array>;
}

/** The pure JS fallback (@noble/ciphers). */
export const nobleCipher: BackupCipher = {
  seal: (key, nonce, plain, aad) => Promise.resolve(gcm(key, nonce, aad).encrypt(plain)),
  open: (key, nonce, sealed, aad) => Promise.resolve(gcm(key, nonce, aad).decrypt(sealed)),
};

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
  cipher?: BackupCipher;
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
  /**
   * Receives the file in pieces, in order, so a large backup is written as it is made. Without
   * it the pieces are returned.
   */
  write?: (part: Uint8Array) => Promise<void>;
}

/** Photo rows a backup carries: live ones, as removed photos have no bytes to restore. */
function livePhotoRows(snapshot: BackupSnapshot): { id: Uuid }[] {
  return ((snapshot.records['attachments'] ?? []) as { id: Uuid; deletedAt: unknown }[]).filter(
    (a) => a.deletedAt === null,
  );
}

/** Format 3 header (EP-094): readable, authenticated with every segment. */
interface SegmentHeader {
  app: typeof BACKUP_FILE_MARKER;
  format: number;
  dataFormat: number;
  tableVersions: Record<string, number>;
  createdAt: string;
  kdf: { name: 'PBKDF2-SHA256'; iterations: number; salt: string };
  cipher: { name: 'AES-256-GCM' };
}

function segmentHeaderBytes(h: SegmentHeader): Uint8Array {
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
    cipher: { name: h.cipher.name },
  };
  return utf8ToBytes(JSON.stringify(ordered));
}

const u32 = (n: number): Uint8Array =>
  new Uint8Array([(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]);
const readU32 = (b: Uint8Array, at = 0): number =>
  ((b[at]! << 24) >>> 0) + (b[at + 1]! << 16) + (b[at + 2]! << 8) + b[at + 3]!;

/** Each segment's associated data: the header, its index and the segment count. */
const segmentAad = (header: Uint8Array, index: number, count: number) =>
  concatBytes(header, u32(index), u32(count));

const NEWLINE = 10;
const NONCE = 12;
/** A segment longer than this is refused when read (a photo is at most a few MB). */
const MAX_SEGMENT = 256 * 1024 * 1024;

/**
 * Encrypts every stored row of the open profile into a backup file, with its photos unless they
 * are left out (D7). Format 3 (EP-094): a readable header line, then segments of a 4-byte length,
 * a 12-byte nonce and AES-256-GCM ciphertext. Segment 0 holds the rows and the list of photos;
 * one segment follows for each photo, its JPEG and thumbnail. Each segment is authenticated with
 * the header, its index and the count, so no segment can be changed, moved or dropped. A photo
 * whose file is missing on this device keeps its row and shows as not available after a restore.
 */
export async function createBackup(
  deps: AppDeps,
  open: OpenProfile,
  passphrase: string,
  crypto: BackupCrypto,
  options: BackupOptions = {},
): Promise<{ fileName: string; size: number; parts: Uint8Array[] }> {
  if ([...passphrase].length < MIN_PASSPHRASE_LENGTH) throw new BackupError('passphraseTooShort');
  const cipher = crypto.cipher ?? nobleCipher;
  const snapshot = await open.session.snapshot();
  let photoIds: Uuid[] = [];
  if (options.includePhotos === false) {
    snapshot.records['attachments'] = [];
  } else {
    const rows = livePhotoRows(snapshot);
    snapshot.records['attachments'] = rows;
    const onDisk = new Set(await open.session.photoFiles.ids());
    photoIds = rows.map((r) => r.id).filter((id) => onDisk.has(id));
  }
  const createdAt = deps.clock.now();
  const salt = crypto.randomBytes(16);
  const iterations = crypto.iterations ?? BACKUP_ITERATIONS;
  const header: SegmentHeader = {
    app: BACKUP_FILE_MARKER,
    format: BACKUP_FORMAT,
    dataFormat: DATA_FORMAT,
    tableVersions: { ...KNOWN_SCHEMA_VERSIONS },
    createdAt,
    kdf: { name: 'PBKDF2-SHA256', iterations, salt: toBase64(salt) },
    cipher: { name: 'AES-256-GCM' },
  };
  const headerKey = segmentHeaderBytes(header);
  const key = await deriveKey(passphrase, salt, iterations, crypto.pbkdf2);
  const parts: Uint8Array[] = [];
  let size = 0;
  const emit = async (part: Uint8Array) => {
    size += part.length;
    if (options.write) await options.write(part);
    else parts.push(part);
  };
  const count = photoIds.length + 1;
  const segment = async (index: number, plain: Uint8Array) => {
    const nonce = crypto.randomBytes(NONCE);
    const sealed = await cipher.seal(key, nonce, plain, segmentAad(headerKey, index, count));
    await emit(concatBytes(u32(NONCE + sealed.length), nonce, sealed));
  };
  await emit(concatBytes(utf8ToBytes(JSON.stringify(header)), new Uint8Array([NEWLINE])));
  const data = { profileId: open.session.profileId, snapshot, photos: photoIds };
  await segment(0, utf8ToBytes(JSON.stringify(data)));
  for (let i = 0; i < photoIds.length; i += 1) {
    const id = photoIds[i]!;
    const full = await open.session.photoFiles.get(id, 'full');
    const thumb = await open.session.photoFiles.get(id, 'thumb');
    if (full === null || thumb === null) throw new BackupError('damaged');
    await segment(i + 1, concatBytes(u32(full.length), full, thumb));
  }
  return { fileName: backupFileName(createdAt), size, parts };
}

/**
 * Encrypts a payload into a format 1 or 2 file's text (one JSON object, no photos), as apps
 * before EP-094 wrote them. Tests use it to make files of those formats.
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

/** Header fields shared by every format, refusing a newer or foreign file (ADR-018). */
function checkedHeaderFields(file: unknown) {
  if (!isObject(file) || file['app'] !== BACKUP_FILE_MARKER) throw new BackupError('notABackup');
  const { format, dataFormat, tableVersions, createdAt, kdf, cipher } = file;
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
    kdf['iterations'] > MAX_ITERATIONS
  ) {
    throw new BackupError('notABackup');
  }
  return {
    format,
    dataFormat,
    tableVersions: tableVersions as Record<string, number>,
    createdAt,
    kdf: { name: 'PBKDF2-SHA256' as const, iterations: kdf['iterations'], salt: kdf['salt'] },
    cipher,
    file,
  };
}

/** Reads a format 1 or 2 file's header. */
function parseHeader(text: string): { header: BackupHeader; ciphertext: string } {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new BackupError('notABackup');
  }
  const checked = checkedHeaderFields(file);
  const ciphertext = checked.file['ciphertext'];
  const cipher = checked.cipher;
  if (
    checked.format > 2 ||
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
      format: checked.format,
      dataFormat: checked.dataFormat,
      tableVersions: checked.tableVersions,
      createdAt: checked.createdAt,
      kdf: checked.kdf,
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
    attachments: [],
    profile,
  };
}

/**
 * Decrypts and checks a backup file. Nothing is written: a wrong passphrase, a damaged file or a
 * newer format fails here with a BackupError. A format 3 file's photos are only located here, and
 * read one at a time by the restore.
 */
export async function openBackup(
  file: BackupSource | string,
  passphrase: string,
  pbkdf2?: Pbkdf2,
  cipher: BackupCipher = nobleCipher,
): Promise<OpenedBackup> {
  const source = typeof file === 'string' ? bytesSource(file) : file;
  const start = await source.read(0, Math.min(source.size, 64 * 1024));
  const newline = start.indexOf(NEWLINE);
  // Formats 1 and 2 are one JSON object, which never holds a raw newline.
  if (newline < 0)
    return openLegacy(bytesToUtf8(await source.read(0, source.size)), passphrase, pbkdf2);
  const header = parseSegmentHeader(start.subarray(0, newline));
  const headerKey = segmentHeaderBytes(header);
  const key = await deriveKey(
    passphrase,
    fromBase64(header.kdf.salt),
    header.kdf.iterations,
    pbkdf2,
  );
  const locate = async (at: number) => {
    if (at + 4 > source.size) throw new BackupError('damaged');
    const length = readU32(await source.read(at, 4));
    if (length <= NONCE || length > MAX_SEGMENT || at + 4 + length > source.size) {
      throw new BackupError('damaged');
    }
    return { at: at + 4, length, next: at + 4 + length };
  };
  const decrypt = async (where: { at: number; length: number }, index: number, count: number) => {
    const bytes = await source.read(where.at, where.length);
    try {
      return await cipher.open(
        key,
        bytes.subarray(0, NONCE),
        bytes.subarray(NONCE),
        segmentAad(headerKey, index, count),
      );
    } catch {
      throw new BackupError(index === 0 ? 'wrongPassphraseOrDamaged' : 'damaged');
    }
  };
  // The segments are found from their lengths without decrypting. Their count is part of every
  // segment's associated data, so a dropped or added segment fails like a changed one.
  const segments: { at: number; length: number }[] = [];
  for (let at = newline + 1; at < source.size;) {
    const where = await locate(at);
    segments.push(where);
    at = where.next;
  }
  if (segments.length === 0) throw new BackupError('damaged');
  const plain = await decrypt(segments[0]!, 0, segments.length);
  let parsed: unknown;
  try {
    parsed = JSON.parse(bytesToUtf8(plain));
  } catch {
    throw new BackupError('damaged');
  }
  const payload = checkedPayload(parsed);
  const photoIds = checkedPhotoIds(
    (parsed as Record<string, unknown>)['photos'],
    payload.snapshot.records['attachments'] ?? [],
  );
  if (photoIds.length !== segments.length - 1) throw new BackupError('damaged');
  const count = segments.length;
  return {
    createdAt: header.createdAt,
    profileId: payload.profileId,
    profileName: payload.profile.name,
    locale: payload.profile.locale,
    wallets: payload.snapshot.records['wallets']?.length ?? 0,
    ledgerEntries: payload.snapshot.entries.length,
    photos: photoIds.length,
    snapshot: payload.snapshot,
    async *readPhotos() {
      for (let i = 0; i < photoIds.length; i += 1) {
        const bytes = await decrypt(segments[i + 1]!, i + 1, count);
        if (bytes.length < 4) throw new BackupError('damaged');
        const fullLength = readU32(bytes);
        if (4 + fullLength > bytes.length) throw new BackupError('damaged');
        yield {
          id: photoIds[i]!,
          full: bytes.slice(4, 4 + fullLength),
          thumb: bytes.slice(4 + fullLength),
        };
      }
    },
  };
}

/** The photo list of segment 0: each id names a live photo row of the same file, once. */
function checkedPhotoIds(value: unknown, rows: readonly object[]): Uuid[] {
  if (!Array.isArray(value)) throw new BackupError('damaged');
  const rowIds = new Set(rows.map((r) => (r as Record<string, unknown>)['id']));
  const seen = new Set<string>();
  for (const id of value) {
    if (typeof id !== 'string' || !rowIds.has(id) || seen.has(id)) throw new BackupError('damaged');
    seen.add(id);
  }
  return value as Uuid[];
}

/** The format 3 header line, refusing a newer or foreign file before any key is derived. */
function parseSegmentHeader(line: Uint8Array): SegmentHeader {
  let file: unknown;
  try {
    file = JSON.parse(bytesToUtf8(line));
  } catch {
    throw new BackupError('notABackup');
  }
  const checked = checkedHeaderFields(file);
  if (checked.format < 3 || !isObject(checked.cipher) || checked.cipher['name'] !== 'AES-256-GCM') {
    throw new BackupError('notABackup');
  }
  return {
    app: BACKUP_FILE_MARKER,
    format: checked.format,
    dataFormat: checked.dataFormat,
    tableVersions: checked.tableVersions,
    createdAt: checked.createdAt,
    kdf: checked.kdf,
    cipher: { name: 'AES-256-GCM' },
  };
}

/** Formats 1 and 2 hold no photo bytes. */
// eslint-disable-next-line require-yield, @typescript-eslint/require-await
async function* noPhotos(): AsyncGenerator<{ id: Uuid; full: Uint8Array; thumb: Uint8Array }> {
  return;
}

/** Formats 1 and 2: one JSON object with the whole payload as base64 ciphertext. */
async function openLegacy(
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
    photos: 0,
    snapshot: payload.snapshot,
    readPhotos: noPhotos,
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
  'goals',
  'tags',
  'events',
  'cards',
  'merchants',
  'products',
  'assets',
  'holdings',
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
    for await (const photo of backup.readPhotos()) {
      await session.photoFiles.put(photo.id, photo.full, photo.thumb);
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
