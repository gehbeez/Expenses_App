import type { BackupCipher, Pbkdf2 } from '@expense-planner/application';
import { createCipheriv, createDecipheriv, pbkdf2 } from 'react-native-quick-crypto';

/**
 * EP-028: PBKDF2-HMAC-SHA256 in native code (react-native-quick-crypto). The pure JS version took
 * 38 s for 200,000 iterations on Hermes (docs/ep-028/verification.md).
 */
export const nativePbkdf2: Pbkdf2 = (password, salt, iterations, length) =>
  new Promise((resolve, reject) => {
    pbkdf2(password, salt, iterations, length, 'sha256', (error, key) => {
      if (error || !key) reject(error ?? new Error('pbkdf2 failed'));
      else resolve(new Uint8Array(key.buffer, key.byteOffset, key.byteLength));
    });
  });

const bytesOf = (b: { buffer: ArrayBufferLike; byteOffset: number; byteLength: number }) =>
  new Uint8Array(b.buffer, b.byteOffset, b.byteLength);

/** EP-094: AES-256-GCM in native code for backups; output is ciphertext then the 16-byte tag. */
export const nativeCipher: BackupCipher = {
  seal(key, nonce, plain, aad) {
    const cipher = createCipheriv('aes-256-gcm', key, nonce);
    cipher.setAAD(aad as never);
    const body = bytesOf(cipher.update(plain as never));
    const rest = bytesOf(cipher.final());
    const tag = bytesOf(cipher.getAuthTag());
    const out = new Uint8Array(body.length + rest.length + tag.length);
    out.set(body, 0);
    out.set(rest, body.length);
    out.set(tag, body.length + rest.length);
    return Promise.resolve(out);
  },
  open(key, nonce, sealed, aad) {
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, nonce);
      decipher.setAAD(aad as never);
      decipher.setAuthTag(sealed.subarray(sealed.length - 16) as never);
      const body = bytesOf(decipher.update(sealed.subarray(0, sealed.length - 16) as never));
      const rest = bytesOf(decipher.final());
      const out = new Uint8Array(body.length + rest.length);
      out.set(body, 0);
      out.set(rest, body.length);
      return Promise.resolve(out);
    } catch (error) {
      return Promise.reject(error instanceof Error ? error : new Error(String(error)));
    }
  },
};
