import {
  RecurringError,
  type EntryRef,
  type RecurringEditorRequest,
  type RecurringForm,
  type RecurringProblem,
} from '@expense-planner/application';
import type { MessageKey } from '@expense-planner/ui';

export const RECURRING_ROUTE = '/more/recurring' as const;

/**
 * S20 opened on its Upcoming tab (Home's "Coming up", EP-056). `at` makes each link new, so S20
 * already open in the More stack still switches tab.
 */
export const upcomingRoute = () =>
  ({ pathname: RECURRING_ROUTE, params: { tab: 'upcoming', at: String(Date.now()) } }) as const;

export const ruleRoute = (id: string) => ({ pathname: '/recurring-rule' as const, params: { id } });

/** S20 editor: new, edit, or "Make recurring" from a template, an entry or the S04 form. */
export function ruleEditorRoute(
  from?: { ruleId: string } | { templateId: string } | { entry: EntryRef } | { draft: true },
) {
  const pathname = '/recurring-edit' as const;
  if (!from) return { pathname, params: {} };
  if ('ruleId' in from) return { pathname, params: { id: from.ruleId } };
  if ('templateId' in from) return { pathname, params: { template: from.templateId } };
  if ('entry' in from)
    return { pathname, params: { entry: `${from.entry.type}:${from.entry.id}` } };
  return { pathname, params: { draft: '1' } };
}

/** S04 confirmation of a pending occurrence (a variant of S04). */
export const confirmRoute = (occurrenceId: string) => ({
  pathname: '/entry' as const,
  params: { action: 'occurrence', id: occurrenceId },
});

// "Make recurring" on S04 hands the unsaved form to the editor in memory.
let draft: RecurringForm | null = null;
export function handOffDraft(form: RecurringForm) {
  draft = form;
}

export function editorRequestOf(
  params: Record<string, string | undefined>,
): RecurringEditorRequest {
  if (params.id) return { action: 'edit', ruleId: params.id };
  if (params.template) return { action: 'create', templateId: params.template };
  if (params.entry) {
    const [type, id] = params.entry.split(':');
    if ((type === 'transaction' || type === 'transfer') && id) {
      return { action: 'create', entry: { type, id } };
    }
  }
  if (params.draft && draft) {
    const initial = draft;
    draft = null;
    return { action: 'create', initial };
  }
  return { action: 'create' };
}

export type RecProblem = RecurringProblem | 'generic';

export const recProblemOf = (error: unknown): RecProblem =>
  error instanceof RecurringError ? error.problem : 'generic';

export const recMessage = (problem: RecProblem): MessageKey =>
  problem === 'generic' ? 'error.generic' : (`rec.error.${problem}` as MessageKey);
