import {
  RecurringError,
  type EntryRef,
  type RecurringEditorRequest,
  type RecurringForm,
  type RecurringProblem,
} from '@expense-planner/application';
import type { MessageKey } from '@expense-planner/ui';
import { screenHref } from '../navigation/screenParams.ts';

export const RECURRING_HREF = screenHref('recurringList', {});
export const UPCOMING_HREF = screenHref('recurringList', { tab: 'upcoming' });
export const CALENDAR_HREF = screenHref('recurringList', { tab: 'calendar' });

export const ruleHref = (id: string) => screenHref('ruleDetail', { id });

/** S20 editor: new, edit, or "Make recurring" from a template, an entry or the S04 form. */
export function ruleEditorHref(
  from?: { ruleId: string } | { templateId: string } | { entry: EntryRef } | { draft: true },
): string {
  if (!from) return screenHref('ruleEdit', {});
  if ('ruleId' in from) return screenHref('ruleEdit', { id: from.ruleId });
  if ('templateId' in from) return screenHref('ruleEdit', { template: from.templateId });
  if ('entry' in from) {
    return screenHref('ruleEdit', { entry: `${from.entry.type}:${from.entry.id}` });
  }
  return screenHref('ruleEdit', { draft: '1' });
}

/** S04 confirmation of a pending occurrence (a variant of S04). */
export const confirmHref = (occurrenceId: string) =>
  screenHref('add', { occurrence: occurrenceId });

// "Make recurring" on S04 hands the unsaved form to the editor in memory; after a reload the
// editor starts empty, as nothing was saved.
let draft: RecurringForm | null = null;
export function handOffDraft(form: RecurringForm) {
  draft = form;
}
function takeDraft(): RecurringForm | null {
  const taken = draft;
  draft = null;
  return taken;
}

export function editorRequestOf(params: URLSearchParams): RecurringEditorRequest {
  const id = params.get('id');
  if (id) return { action: 'edit', ruleId: id };
  const templateId = params.get('template');
  if (templateId) return { action: 'create', templateId };
  const entry = params.get('entry');
  if (entry) {
    const [type, entryId] = entry.split(':');
    if ((type === 'transaction' || type === 'transfer') && entryId) {
      return { action: 'create', entry: { type, id: entryId } };
    }
  }
  if (params.get('draft')) {
    const initial = takeDraft();
    if (initial) return { action: 'create', initial };
  }
  return { action: 'create' };
}

export type RecProblem = RecurringProblem | 'generic';

export const recProblemOf = (error: unknown): RecProblem =>
  error instanceof RecurringError ? error.problem : 'generic';

export const recMessage = (problem: RecProblem): MessageKey =>
  problem === 'generic' ? 'error.generic' : (`rec.error.${problem}` as MessageKey);
