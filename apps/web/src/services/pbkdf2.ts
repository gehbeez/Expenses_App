import type { Pbkdf2 } from '@expense-planner/application';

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
