'use client';

import { useEffect } from 'react';

/**
 * Focus on errors (EP-071): when a save finishes with a problem, move focus to the first
 * field marked `aria-invalid` on the screen. A problem with no field (a conflict, say) leaves
 * focus where it is; its message is announced by its alert. Runs again after every failed
 * save, as `busy` turns false each time.
 */
export function useFocusFirstInvalid(problem: unknown, busy: boolean): void {
  useEffect(() => {
    if (problem === null || problem === undefined || busy) return;
    document.querySelector<HTMLElement>('main [aria-invalid="true"]')?.focus();
  }, [problem, busy]);
}
