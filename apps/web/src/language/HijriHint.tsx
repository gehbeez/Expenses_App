'use client';

import { formatHijri } from '@expense-planner/ui';
import { useLanguage } from './LanguageProvider.tsx';
import { useDates } from './useDates.ts';

/**
 * EP-096 (D4): under a record's date field, its Hijri date when the setting is on. The field
 * itself stays a Gregorian date input. `value` is the field's "YYYY-MM-DD" or
 * "YYYY-MM-DDTHH:mm".
 */
export function HijriHint({ value, testId }: { value: string; testId?: string }) {
  const { language } = useLanguage();
  const dates = useDates();
  if (!dates.hijri) return null;
  const hijri = formatHijri(value.slice(0, 10), language);
  if (hijri === null) return null;
  return (
    <p className="hint" data-testid={testId}>
      {hijri}
    </p>
  );
}
