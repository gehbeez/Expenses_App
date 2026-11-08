import type { Pbkdf2 } from '@expense-planner/application';
import { pbkdf2 } from 'react-native-quick-crypto';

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
