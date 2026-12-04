'use client';

import Link from 'next/link';
import type { MessageKey } from '@expense-planner/ui';
import { useLanguage } from '../language/LanguageProvider.tsx';

/**
 * RecordNotFound (EP-107, ADR-046): the address names a record this profile does not have,
 * because its id is malformed, unknown here or deleted. Nothing is retried, as retrying cannot
 * find it; the screen says so and links to its list.
 */
export function RecordNotFound({
  screenId,
  title,
  message,
  list,
}: {
  screenId: string;
  title: MessageKey;
  message: MessageKey;
  list: { href: string; label: MessageKey };
}) {
  const { t } = useLanguage();
  return (
    <section className="screen" data-screen-id={screenId} data-testid="record-not-found">
      <h1 className="screen-title">{t(title)}</h1>
      <div className="screen-error">
        <p className="field-error" role="alert">
          {t(message)}
        </p>
        <Link href={list.href}>{t(list.label)}</Link>
      </div>
    </section>
  );
}
