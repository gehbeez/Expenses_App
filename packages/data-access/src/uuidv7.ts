import type { IdGenerator } from '@expense-planner/domain';

/** Fills `length` cryptographically random bytes (Web Crypto, expo-crypto, ...). */
export type RandomBytes = (length: number) => Uint8Array;

/** Web Crypto source for browsers, Node and Deno. Hermes needs expo-crypto (EP-003a). */
export function webCryptoRandom(): RandomBytes {
  const crypto = (globalThis as { crypto?: { getRandomValues?: (a: Uint8Array) => Uint8Array } })
    .crypto;
  const getRandomValues = crypto?.getRandomValues?.bind(crypto);
  if (!getRandomValues) throw new Error('crypto.getRandomValues is not available');
  return (length) => getRandomValues(new Uint8Array(length));
}

/**
 * RFC 9562 UUID version 7: 48-bit Unix milliseconds, then random bits, so IDs sort by
 * creation time (DECISIONS.md, EP-005).
 */
export function uuidV7Generator(random: RandomBytes, now: () => number = Date.now): IdGenerator {
  return {
    newId() {
      const bytes = random(16);
      let ms = now();
      for (let i = 5; i >= 0; i--) {
        bytes[i] = ms % 256;
        ms = Math.floor(ms / 256);
      }
      bytes[6] = 0x70 | ((bytes[6] ?? 0) & 0x0f);
      bytes[8] = 0x80 | ((bytes[8] ?? 0) & 0x3f);
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    },
  };
}
