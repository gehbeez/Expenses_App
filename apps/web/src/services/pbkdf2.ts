import type { BackupCipher, BackupSource, Pbkdf2 } from '@expense-planner/application';

/** EP-028: PBKDF2-HMAC-SHA256 through WebCrypto, native in every ADR-010 browser. */
export const webPbkdf2: Pbkdf2 = async (password, salt, iterations, length) => {
  const key = await crypto.subtle.importKey('raw', new Uint8Array(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(salt), iterations },
    key,
    length * 8,
  );
  return new Uint8Array(bits);
};

/** EP-094: AES-256-GCM through WebCrypto for backups; output is ciphertext then the 16-byte tag. */
export const webCipher: BackupCipher = {
  async seal(key, nonce, plain, aad) {
    const k = await crypto.subtle.importKey('raw', new Uint8Array(key), 'AES-GCM', false, [
      'encrypt',
    ]);
    const out = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: new Uint8Array(nonce), additionalData: new Uint8Array(aad) },
      k,
      new Uint8Array(plain),
    );
    return new Uint8Array(out);
  },
  async open(key, nonce, sealed, aad) {
    const k = await crypto.subtle.importKey('raw', new Uint8Array(key), 'AES-GCM', false, [
      'decrypt',
    ]);
    const out = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(nonce), additionalData: new Uint8Array(aad) },
      k,
      new Uint8Array(sealed),
    );
    return new Uint8Array(out);
  },
};

/** A picked file, read in pieces (EP-094), so a large backup never becomes one string. */
export const fileSource = (file: Blob): BackupSource => ({
  size: file.size,
  read: async (offset, length) =>
    new Uint8Array(await file.slice(offset, offset + length).arrayBuffer()),
});
