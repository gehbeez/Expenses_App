'use client';

import { RecordNotFound } from '../navigation/RecordNotFound.tsx';

/** S05 for an address whose record this profile does not have (EP-107). */
export function EntryNotFound({ refund }: { refund: boolean }) {
  return (
    <RecordNotFound
      screenId="S05"
      title="screen.S05"
      message={refund ? 'refund.error.notFound' : 'tx.error.notFound'}
      list={{ href: '/more/transactions/', label: 'screen.S03' }}
    />
  );
}
