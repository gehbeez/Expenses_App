import type { PhotoFilesPort } from '@expense-planner/application';
import { getRandomBytes } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as SecureStore from 'expo-secure-store';
import { createCipheriv, createDecipheriv } from 'react-native-quick-crypto';

/**
 * EP-094, D5: a profile's photo bytes as files in the app's private storage, each encrypted with
 * AES-256-GCM (native, react-native-quick-crypto) under a per-profile key kept in the Keystore,
 * beside the database key. A file holds the 12-byte nonce, the ciphertext and the 16-byte tag,
 * so a changed or truncated file fails to open instead of showing something else. Android
 * backup is off (`allowBackup` false), so these files never leave the device that way.
 */
const KEY_OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const keyName = (profileId: string) => `ep.photokey.${profileId}`;
const NONCE = 12;
const TAG = 16;

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function fromHex(text: string): Uint8Array {
  const out = new Uint8Array(text.length / 2);
  for (let i = 0; i < out.length; i += 1) out[i] = parseInt(text.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function photoKey(profileId: string): Promise<Uint8Array> {
  const existing = await SecureStore.getItemAsync(keyName(profileId), KEY_OPTIONS);
  if (existing) return fromHex(existing);
  const key = getRandomBytes(32);
  await SecureStore.setItemAsync(keyName(profileId), hex(key), KEY_OPTIONS);
  return key;
}

const bytesOf = (b: { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }) =>
  new Uint8Array(b.buffer, b.byteOffset, b.byteLength);

export function encryptPhoto(key: Uint8Array, plain: Uint8Array): Uint8Array {
  const nonce = getRandomBytes(NONCE);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  const body = bytesOf(cipher.update(plain));
  const rest = bytesOf(cipher.final());
  const tag = bytesOf(cipher.getAuthTag());
  const out = new Uint8Array(NONCE + body.length + rest.length + TAG);
  out.set(nonce, 0);
  out.set(body, NONCE);
  out.set(rest, NONCE + body.length);
  out.set(tag, NONCE + body.length + rest.length);
  return out;
}

export function decryptPhoto(key: Uint8Array, sealed: Uint8Array): Uint8Array {
  if (sealed.length < NONCE + TAG) throw new Error('photo file is damaged');
  const decipher = createDecipheriv('aes-256-gcm', key, sealed.subarray(0, NONCE));
  decipher.setAuthTag(sealed.subarray(sealed.length - TAG) as never);
  const body = bytesOf(decipher.update(sealed.subarray(NONCE, sealed.length - TAG) as never));
  const rest = bytesOf(decipher.final());
  const out = new Uint8Array(body.length + rest.length);
  out.set(body, 0);
  out.set(rest, body.length);
  return out;
}

function folder(profileId: string): Directory {
  return new Directory(Paths.document, 'photos', profileId);
}

const fileName = (id: string, size: 'full' | 'thumb') => `${id}.${size}.bin`;

export function nativePhotoFiles(profileId: string): PhotoFilesPort {
  let key: Promise<Uint8Array> | null = null;
  const theKey = () => (key ??= photoKey(profileId));
  const dir = folder(profileId);
  const write = async (name: string, bytes: Uint8Array) => {
    const file = new File(dir, name);
    if (file.exists) file.delete();
    file.create();
    await file.write(bytes);
  };
  return {
    async put(id, full, thumb) {
      const k = await theKey();
      if (!dir.exists) dir.create({ intermediates: true, idempotent: true });
      await write(fileName(id, 'thumb'), encryptPhoto(k, thumb));
      await write(fileName(id, 'full'), encryptPhoto(k, full));
    },
    async get(id, size) {
      const file = new File(dir, fileName(id, size));
      if (!file.exists) return null;
      return decryptPhoto(await theKey(), await file.bytes());
    },
    remove(id) {
      for (const size of ['full', 'thumb'] as const) {
        const file = new File(dir, fileName(id, size));
        if (file.exists) file.delete();
      }
      return Promise.resolve();
    },
    ids() {
      if (!dir.exists) return Promise.resolve([]);
      const found = new Set<string>();
      for (const entry of dir.list()) {
        const match = /^([0-9a-f-]{36})\.(full|thumb)\.bin$/.exec(entry.name);
        if (match?.[1]) found.add(match[1]);
      }
      return Promise.resolve([...found].sort());
    },
  };
}

/** Reset data and a replaced profile: the photo files, then their key. */
export async function erasePhotoFiles(profileId: string): Promise<void> {
  const dir = folder(profileId);
  if (dir.exists) dir.delete();
  await SecureStore.deleteItemAsync(keyName(profileId), KEY_OPTIONS);
}
