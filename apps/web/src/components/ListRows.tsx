'use client';

import type { IconName } from '@expense-planner/ui';
import Link from 'next/link';
import { useId, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';

/**
 * A titled group of rows in one card (Batch 2: S16 Settings and the More hub). Each row has
 * an icon badge, a label and either a chevron to a sub-page or a control below its label.
 */
export function ListGroup({
  title,
  children,
  testId,
}: {
  title?: string;
  children: ReactNode;
  testId?: string;
}) {
  const id = useId();
  return (
    <section
      className="list-group"
      aria-labelledby={title === undefined ? undefined : id}
      data-testid={testId}
    >
      {title !== undefined && (
        <h2 id={id} className="list-group-title">
          {title}
        </h2>
      )}
      <ul className="list-rows card">{children}</ul>
    </section>
  );
}

function Badge({ icon }: { icon: IconName }) {
  return (
    <span className="list-row-icon category-icon category-icon-md">
      <Icon name={icon} size={20} />
    </span>
  );
}

/** A row that opens a sub-page: icon, label, the current value, a chevron. */
export function ListLinkRow({
  href,
  icon,
  label,
  value,
  testId,
  dataMore,
}: {
  href: string;
  icon: IconName;
  label: string;
  value?: string | undefined;
  testId?: string;
  /** The More hub marks each destination by its screen id. */
  dataMore?: string;
}) {
  return (
    <li>
      <Link
        href={href}
        className="list-row list-row-link"
        data-testid={testId}
        data-more={dataMore}
      >
        <Badge icon={icon} />
        <span className="list-row-label">{label}</span>
        {value !== undefined && <span className="list-row-value">{value}</span>}
        <Icon name="forward" size={18} className="list-row-chevron" />
      </Link>
    </li>
  );
}

/**
 * A row holding its own control (a segmented choice, a select, a checkbox, a button). The
 * label element comes from the caller, so it can be a `<label htmlFor>` or the id a
 * segmented control is labelled by.
 */
export function ListControlRow({
  icon,
  label,
  hint,
  children,
  testId,
}: {
  icon: IconName;
  label: ReactNode;
  hint?: ReactNode;
  children?: ReactNode;
  testId?: string;
}) {
  return (
    <li className="list-row list-row-control" data-testid={testId}>
      <Badge icon={icon} />
      <div className="list-row-body">
        <div className="list-row-label">{label}</div>
        {hint !== undefined && <div className="list-row-hint hint">{hint}</div>}
        {children !== undefined && <div className="list-row-slot">{children}</div>}
      </div>
    </li>
  );
}

/** The back link at the top of a sub-page. */
export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="back-link">
      <Icon name="back" size={18} />
      <span>{label}</span>
    </Link>
  );
}
