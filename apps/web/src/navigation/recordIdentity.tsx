'use client';

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  actionTargetProblem,
  type ActionBinding,
  type ActionTargetProblem,
} from '@expense-planner/ui';
import { useServices } from '../app-state/AppProvider.tsx';
import { useLanguage } from '../language/LanguageProvider.tsx';
import { rawParams, screenHref, useScreenParams } from './screenParams.ts';
import type { ScreenName } from './screens.ts';

// EP-107 remediation (record identity, ADR-047). A screen that shows one record at a
// time keeps nothing from one record to the next: when the record named by the address changes,
// the screen starts again, so open panels, confirmations, typed values, errors and idempotency
// keys go with the record they were opened on. Next.js keeps a screen mounted when only its
// parameters change, query string or fragment, so this is done here, not left to the router.
// As a second line, every action on a record is bound to it when it starts and checked again
// before it runs (useRecordAction).

/**
 * The canonical form of an address's parameters (`id=…&type=…`), the same whatever their order
 * or encoding, so the fragment and an older query string of one record compare equal.
 */
function canonicalParams(raw: string): string {
  const entries = [...new URLSearchParams(raw.replace(/^[?#]/, '')).entries()].filter(
    ([, value]) => value !== '',
  );
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return new URLSearchParams(entries).toString();
}

/** The screen's parameters as the address holds them now, in canonical form. */
function currentAddress(): string {
  return typeof window === 'undefined' ? '' : canonicalParams(rawParams());
}

/**
 * Renders a record screen so that it starts again whenever its record changes. Older
 * addresses (`?id=…`) and their rewritten fragment name the same record, so the rewrite does not
 * restart it. Every record screen's page wraps its screen in one.
 */
export function RecordScope<S extends ScreenName>({
  screen,
  children,
}: {
  screen: S;
  children: ReactNode;
}) {
  const params = useScreenParams(screen);
  return <Fragment key={screenHref(screen, params)}>{children}</Fragment>;
}

/** Thrown, and nothing written, when a bound action may not run. */
export class StaleActionError extends Error {
  constructor(readonly reason: ActionTargetProblem | 'duplicate') {
    super(`record action not run: ${reason}`);
    this.name = 'StaleActionError';
  }
}

export interface RecordAction {
  /** Binds an action to the record, profile and address on screen now; call when it starts. */
  bind: () => ActionBinding;
  /**
   * Runs `work` if `bound` still matches the screen and `targetId` (the record the command
   * changes) is the bound record; one at a time. Otherwise throws StaleActionError and
   * `work` never starts. Once started, `work` stays on its own record whatever happens next.
   */
  run: <T>(bound: ActionBinding | null, targetId: string, work: () => Promise<T>) => Promise<T>;
  /** Whether the screen still shows what `bound` was started on: for what follows an action. */
  isCurrent: (bound: ActionBinding) => boolean;
}

/** Action identity for one record on a record screen (requires RecordScope above it). */
export function useRecordAction(recordId: string): RecordAction {
  const { active } = useServices();
  const profileId = active.session.profileId;
  const live = useRef({ recordId, profileId, mounted: false });
  const running = useRef(false);
  useEffect(() => {
    live.current = { recordId, profileId, mounted: true };
  }, [recordId, profileId]);
  useEffect(
    () => () => {
      live.current = { ...live.current, mounted: false };
    },
    [],
  );

  // The address is read when the action starts, not from the render, so a binding made right
  // after a full page load (hydration) names the address the browser shows.
  const bind = useCallback(
    (): ActionBinding => ({ recordId, profileId, address: currentAddress() }),
    [recordId, profileId],
  );
  const isCurrent = useCallback(
    (bound: ActionBinding) =>
      actionTargetProblem(bound, { ...live.current, address: currentAddress() }) === null,
    [],
  );
  const run = useCallback(
    async <T,>(
      bound: ActionBinding | null,
      targetId: string,
      work: () => Promise<T>,
    ): Promise<T> => {
      if (bound === null) throw new StaleActionError('moved');
      const problem = actionTargetProblem(
        bound,
        { ...live.current, address: currentAddress() },
        targetId,
      );
      if (problem !== null) throw new StaleActionError(problem);
      if (running.current) throw new StaleActionError('duplicate');
      running.current = true;
      try {
        return await work();
      } finally {
        running.current = false;
      }
    },
    [],
  );
  return { bind, run, isCurrent };
}

/**
 * A form's binding: made once, when the form opens on its record, so its save is checked
 * against the record the form was opened for (ADR-047). Read `bound.current` on submit.
 */
export function useFormBinding(recordId: string): {
  action: RecordAction;
  bound: { readonly current: ActionBinding | null };
} {
  const action = useRecordAction(recordId);
  const bound = useRef<ActionBinding | null>(null);
  const { bind } = action;
  useEffect(() => {
    bound.current = bind();
  }, [bind]);
  return { action, bound };
}

/**
 * Runs a bound action and reports how it ended: `done` only while the screen still shows the
 * record (so a late answer never closes, toasts or moves on another record's screen),
 * `cancelled` when the binding no longer matched and nothing was written, `failed` for the
 * command's own errors. A second tap while one runs is ignored.
 */
export function runBound(
  action: RecordAction,
  binding: ActionBinding | null,
  targetId: string,
  work: () => Promise<unknown>,
  on: {
    busy: (busy: boolean) => void;
    done: () => void;
    failed: (error: unknown) => void;
    cancelled: () => void;
  },
): void {
  on.busy(true);
  action.run(binding, targetId, work).then(
    () => {
      on.busy(false);
      if (binding !== null && action.isCurrent(binding)) on.done();
    },
    (error: unknown) => {
      if (error instanceof StaleActionError && error.reason === 'duplicate') return;
      on.busy(false);
      if (error instanceof StaleActionError) on.cancelled();
      else on.failed(error);
    },
  );
}

/**
 * EP-107 (ADR-047): a form's save, bound to the record the form was opened for. What follows
 * it (the "Saved" message, the move to the debt) happens only while the form is still shown.
 */
export function useBoundSave(recordId: string, setBusy: (busy: boolean) => void) {
  // A new record's form gets fresh ids each time its editor is read again (after any save), so
  // the form keeps the id it opened with: the one its typed values belong to.
  const [formRecordId] = useState(recordId);
  const { action, bound } = useFormBinding(formRecordId);
  const [cancelled, setCancelled] = useState(false);
  const save = <T,>(
    work: () => Promise<T>,
    done: (result: T) => void,
    failed: (error: unknown) => void,
  ) => {
    setCancelled(false);
    let result: T;
    runBound(
      action,
      bound.current,
      formRecordId,
      async () => {
        result = await work();
      },
      {
        busy: setBusy,
        done: () => done(result),
        failed,
        cancelled: () => setCancelled(true),
      },
    );
  };
  return { save, cancelled };
}

/** An action was cancelled because another record is now shown; nothing was written. */
export function ActionCancelled() {
  const { t } = useLanguage();
  return (
    <p role="alert" className="card notice">
      {t('record.actionCancelled')}
    </p>
  );
}
