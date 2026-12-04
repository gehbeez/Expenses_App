// EP-107 remediation (record identity): an action on a record (delete, adjust, rename, pay,
// settle and the like) is bound, when it starts, to the record it was started on, the open
// profile and the screen's address. Before it runs, the binding must still describe what is on
// screen and the record the command will change; otherwise it is cancelled and nothing is
// written. Shared by web and, later, Android.

/** What a pending action was started against. Never changes once made. */
export interface ActionBinding {
  readonly recordId: string;
  readonly profileId: string;
  /** The screen's parameters when the action started, in canonical form. */
  readonly address: string;
}

/** What the screen shows now. */
export interface ActionContext {
  readonly recordId: string;
  readonly profileId: string;
  readonly address: string;
  /** False once the screen that started the action is gone. */
  readonly mounted: boolean;
}

/**
 * Why an action may not run: the screen moved on or was left (`moved`), the command or the
 * screen names another record (`otherRecord`), or another profile is open (`otherProfile`).
 */
export type ActionTargetProblem = 'moved' | 'otherRecord' | 'otherProfile';

/**
 * Null when the action bound to `bound` may run against `targetId` now. `targetId` is the id of
 * the record the command will change, so a command built from another record is refused even if
 * the screen still matches.
 */
export function actionTargetProblem(
  bound: ActionBinding,
  now: ActionContext,
  targetId: string = bound.recordId,
): ActionTargetProblem | null {
  if (!now.mounted) return 'moved';
  if (now.profileId !== bound.profileId) return 'otherProfile';
  if (targetId !== bound.recordId || now.recordId !== bound.recordId) return 'otherRecord';
  if (now.address !== bound.address) return 'moved';
  return null;
}

/**
 * The canonical form of an address's parameters (`id=…&type=…`), the same whatever their order
 * or encoding, so the fragment and an older query string of one record compare equal.
 */
export function canonicalParams(raw: string): string {
  const entries = [...new URLSearchParams(raw.replace(/^[?#]/, '')).entries()].filter(
    ([, value]) => value !== '',
  );
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return new URLSearchParams(entries).toString();
}
