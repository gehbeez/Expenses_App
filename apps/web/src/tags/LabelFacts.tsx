'use client';

import type { Event, Tag } from '@expense-planner/contracts';
import Link from 'next/link';
import { eventHref, tagHistoryHref } from '../events/parts.ts';
import { useLanguage } from '../language/LanguageProvider.tsx';

/**
 * EP-039 (PR B): a record's tags and event on S05, only when set. A refund shows its original's
 * (D3), marked as coming from it. Facts inside the detail's <dl>.
 */
export function LabelFacts({
  tags,
  event,
  fromOriginal = false,
}: {
  tags: readonly Tag[];
  event: Event | null;
  fromOriginal?: boolean;
}) {
  const { t } = useLanguage();
  const origin = fromOriginal ? <span className="hint"> · {t('detail.fromOriginal')}</span> : null;
  return (
    <>
      {tags.length > 0 && (
        <div className="fact" data-testid="detail-tags">
          <dt className="hint">{t('detail.tags')}</dt>
          <dd>
            <span className="tag-list">
              {tags.map((tag) => (
                <Link key={tag.id} className="tag-chip" href={tagHistoryHref(tag.id)}>
                  {tag.name}
                </Link>
              ))}
            </span>
            {origin}
          </dd>
        </div>
      )}
      {event && (
        <div className="fact" data-testid="detail-event">
          <dt className="hint">{t('detail.event')}</dt>
          <dd>
            <Link href={eventHref(event.id)}>{event.name}</Link>
            {origin}
          </dd>
        </div>
      )}
    </>
  );
}
