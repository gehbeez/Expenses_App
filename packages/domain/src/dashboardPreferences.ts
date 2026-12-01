// EP-053: Home preferences (F-15.16). Pure rules for the derived id and the stored order; nothing
// here touches money.
import type { DashboardSectionPreference, FormFactor, Uuid } from '@expense-planner/contracts';
import { uuidV5 } from './uuidV5.ts';

/** Namespace of dashboard preference ids. Never change it: every stored id derives from it. */
const DASHBOARD_PREFERENCES_NAMESPACE = 'b8a1e6f4-5c2d-4e39-8f17-2d6a9c3e0b54';

/**
 * One record per profile, dashboard and form factor (Batch 8, D4): every device derives the same
 * id, so two devices never create two records for the same set.
 */
export function dashboardPreferencesId(
  ownerId: Uuid,
  dashboardId: string,
  formFactor: FormFactor,
): Uuid {
  return uuidV5(DASHBOARD_PREFERENCES_NAMESPACE, `${ownerId}|${dashboardId}|${formFactor}`);
}

export interface ArrangedSection<Id extends string> {
  id: Id;
  visible: boolean;
}

/**
 * The known sections in display order: stored ones by their stored order, then any the record
 * does not name yet (a section added by a newer version of this app) in their default place.
 * Stored ids this app does not know are left out here; `storedSections` keeps them.
 */
export function arrangeSections<Id extends string>(
  known: readonly Id[],
  stored: readonly DashboardSectionPreference[],
): ArrangedSection<Id>[] {
  const byId = new Map(stored.map((s) => [s.id, s]));
  const listed = known
    .filter((id) => byId.has(id))
    .sort((a, b) => byId.get(a)!.order - byId.get(b)!.order || known.indexOf(a) - known.indexOf(b));
  const out: ArrangedSection<Id>[] = listed.map((id) => ({ id, visible: byId.get(id)!.visible }));
  // A known section the record does not list goes after the one before it in the default order.
  known.forEach((id, index) => {
    if (byId.has(id)) return;
    const before = known
      .slice(0, index)
      .reverse()
      .find((k) => out.some((s) => s.id === k));
    const at = before === undefined ? 0 : out.findIndex((s) => s.id === before) + 1;
    out.splice(at, 0, { id, visible: true });
  });
  return out;
}

/**
 * The sections to store for an arrangement: the known ones in their new order, and every stored
 * id this app does not know, kept with its visibility and order (ADR-018).
 */
export function storedSections(
  known: readonly string[],
  arranged: readonly ArrangedSection<string>[],
  previous: readonly DashboardSectionPreference[],
): DashboardSectionPreference[] {
  const knownSet = new Set(known);
  const unknown = previous.filter((s) => !knownSet.has(s.id));
  const taken = new Set(unknown.map((s) => s.order));
  let next = 0;
  const own = arranged.map((s) => {
    while (taken.has(next)) next += 1;
    return { id: s.id, visible: s.visible, order: next++ };
  });
  return [...own, ...unknown].sort((a, b) => a.order - b.order);
}
