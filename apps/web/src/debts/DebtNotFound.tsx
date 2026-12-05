'use client';

import { RecordNotFound } from '../navigation/RecordNotFound.tsx';
import { debtsHref } from './parts.ts';

/** EP-107 (ADR-046): the address names no debt of this profile. */
export function DebtNotFound() {
  return (
    <RecordNotFound
      screenId="S15"
      title="screen.S15"
      message="debt.error.notFound"
      list={{ href: debtsHref, label: 'screen.S15' }}
    />
  );
}
