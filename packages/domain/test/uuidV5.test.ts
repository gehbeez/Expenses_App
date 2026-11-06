import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { sha1, uuidV5 } from '../src/index.ts';

const bytes = (text: string) => [...Buffer.from(text, 'utf8')];
const hex = (digest: readonly number[]) => Buffer.from(digest).toString('hex');

describe('SHA-1 against published vectors (FIPS 180)', () => {
  it.each([
    ['', 'da39a3ee5e6b4b0d3255bfef95601890afd80709'],
    ['abc', 'a9993e364706816aba3e25717850c26c9cd0d89d'],
    [
      'abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq',
      '84983e441c3bd26ebaae4aa1f95129e5e54670f1',
    ],
    [
      'abcdefghbcdefghicdefghijdefghijkefghijklfghijklmghijklmnhijklmnoijklmnopjklmnopqklmnopqrlmnopqrsmnopqrstnopqrstu',
      'a49b2446a02c645bf419f995b67091253a04a259',
    ],
  ])('%j', (message, digest) => {
    expect(hex(sha1(bytes(message)))).toBe(digest);
  });

  it('one million a', () => {
    expect(hex(sha1(new Array<number>(1_000_000).fill(0x61)))).toBe(
      '34aa973cd4c4daa4f61eeb2bdbad27316534016f',
    );
  });

  it('agrees with node:crypto at every length around the block boundaries', () => {
    for (let length = 0; length <= 130; length++) {
      const message = Array.from({ length }, (_, i) => (i * 37 + length) % 256);
      expect(hex(sha1(message))).toBe(
        createHash('sha1').update(Buffer.from(message)).digest('hex'),
      );
    }
  });
});

describe('UUID v5', () => {
  const DNS = '6ba7b810-9dad-11d1-80b4-00c04fd430c8';

  it('matches the RFC 9562 example', () => {
    expect(uuidV5(DNS, 'www.example.com')).toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2');
  });

  it('encodes names as UTF-8, including Arabic and characters beyond the BMP', () => {
    for (const name of ['سوبرماركت', 'é', '€', '😀 mixed']) {
      const digest = createHash('sha1')
        .update(Buffer.from(DNS.replaceAll('-', ''), 'hex'))
        .update(Buffer.from(name, 'utf8'))
        .digest('hex');
      const id = uuidV5(DNS, name).replaceAll('-', '');
      // All but the version and variant bits come straight from the digest.
      expect(id.slice(0, 12)).toBe(digest.slice(0, 12));
      expect(id.slice(13, 16)).toBe(digest.slice(13, 16));
      expect(id.slice(18, 32)).toBe(digest.slice(18, 32));
    }
  });

  it('is deterministic and sets the version and variant', () => {
    const id = uuidV5(DNS, 'same');
    expect(uuidV5(DNS, 'same')).toBe(id);
    expect(uuidV5(DNS, 'other')).not.toBe(id);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});
