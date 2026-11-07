'use client';

import Link from 'next/link';
import type { ComponentProps } from 'react';

/** Button contract (EP-070, docs/design/DESIGN-SYSTEM.md): primary or secondary, 48 px high. */
export type ButtonKind = 'primary' | 'secondary';

export function Button({
  kind = 'secondary',
  busy = false,
  className,
  type = 'button',
  disabled,
  ...rest
}: ComponentProps<'button'> & { kind?: ButtonKind; busy?: boolean }) {
  return (
    <button
      {...rest}
      type={type}
      // A busy button is disabled so a second press cannot repeat the command.
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      className={[`button-${kind}`, className].filter(Boolean).join(' ')}
    />
  );
}

/** A link that looks like a button: navigation, never a command (EP-070). */
export function LinkButton({
  kind = 'secondary',
  className,
  ...rest
}: ComponentProps<typeof Link> & { kind?: ButtonKind }) {
  return (
    <Link
      {...rest}
      className={[`button-${kind}`, 'link-button', className].filter(Boolean).join(' ')}
    />
  );
}
