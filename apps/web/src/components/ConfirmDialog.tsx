'use client';

import { useEffect, useId, useRef } from 'react';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { Button } from './Button.tsx';

/**
 * ConfirmDialog contract (EP-071), replacing `window.confirm`: a modal on the native
 * <dialog> element, so the browser traps focus and keeps the page inert. It is open while
 * mounted, so render it only while confirming. Escape and Cancel cancel; focus starts on
 * Cancel, the safe choice, and returns to the opening control when the dialog goes.
 */
export function ConfirmDialog({
  message,
  confirmLabel,
  onConfirm,
  onCancel,
}: {
  message: string;
  confirmLabel: string;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const { t } = useLanguage();
  const dialog = useRef<HTMLDialogElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const messageId = useId();

  useEffect(() => {
    const node = dialog.current;
    const opener = document.activeElement as HTMLElement | null;
    if (node && !node.open) node.showModal();
    cancel.current?.focus();
    return () => {
      if (node?.open) node.close();
      // The opener may have left the page (a deleted row); then focus stays where it lands.
      // An opener inside a menu that has since closed hands focus to the menu's button.
      if (!opener?.isConnected) return;
      const menu = opener.closest('details');
      if (menu && !menu.open) menu.querySelector<HTMLElement>('summary')?.focus();
      else opener.focus();
    };
  }, []);

  return (
    <dialog
      ref={dialog}
      className="confirm-dialog"
      role="alertdialog"
      aria-labelledby={messageId}
      data-testid="confirm-dialog"
      // Escape fires "cancel"; the parent's state removes the dialog, not the browser.
      onCancel={(event) => {
        event.preventDefault();
        onCancel();
      }}
    >
      <p id={messageId} className="confirm-dialog-message">
        {message}
      </p>
      <div className="actions">
        <Button ref={cancel} onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button kind="primary" onClick={onConfirm}>
          {confirmLabel}
        </Button>
      </div>
    </dialog>
  );
}
