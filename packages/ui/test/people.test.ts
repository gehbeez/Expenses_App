import { describe, expect, it } from 'vitest';
import { personDisplayName } from '../src/people.ts';

describe('personDisplayName (Batch 11; owner, 2026-12-13)', () => {
  it('shows the person marked "This is me" as Me (name), in English and Arabic', () => {
    expect(personDisplayName('Omar', true, 'en')).toBe('Me (Omar)');
    expect(personDisplayName('Omar', false, 'en')).toBe('Omar');
    expect(personDisplayName('عمر', true, 'ar')).toBe('أنا (عمر)');
    expect(personDisplayName('عمر', false, 'ar')).toBe('عمر');
  });
});
