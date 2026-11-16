'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';

/** Button contract (EP-070, docs/design/DESIGN-SYSTEM.md): primary or secondary, 48 px high. */
export type ButtonKind = 'primary' | 'secondary';
/** `compact`: 40 px on screen, still a 48 px touch target (ADR-040, point 4; P2-7). */
export type ButtonSize = 'regular' | 'compact';

export function Button({
  kind = 'secondary',
  size = 'regular',
  busy = false,
  className,
  type = 'button',
  disabled,
  ...rest
}: ComponentProps<'button'> & { kind?: ButtonKind; size?: ButtonSize; busy?: boolean }) {
  return (
    <button
      {...rest}
      type={type}
      // A busy button is disabled so a second press cannot repeat the command.
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={[`button-${kind}`, size === 'compact' && 'button-compact', className]
        .filter(Boolean)
        .join(' ')}
    />
  );
}

/** A link that looks like a button: navigation, never a command (EP-070). */
export function LinkButton({
  kind = 'secondary',
  size = 'regular',
  className,
  ...rest
}: ComponentProps<typeof Link> & { kind?: ButtonKind; size?: ButtonSize }) {
  return (
    <Link
      {...rest}
      className={[
        `button-${kind}`,
        'link-button',
        size === 'compact' && 'button-compact',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    />
  );
}
