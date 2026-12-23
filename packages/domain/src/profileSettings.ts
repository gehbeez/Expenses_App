// EP-103: the profile settings that sync. The id rule only; nothing here touches money.
import type { Uuid } from '@expense-planner/contracts';
import { uuidV5 } from './uuidV5.ts';

/** Namespace of profile settings ids. Never change it: every stored id derives from it. */
const PROFILE_SETTINGS_NAMESPACE = '3f7c2b91-6d4e-4a8b-9e15-c0d27a4b8f63';

/** One record per profile: every device derives the same id, so two devices write one row. */
export function profileSettingsId(ownerId: Uuid): Uuid {
  return uuidV5(PROFILE_SETTINGS_NAMESPACE, `${ownerId}|profile-settings`);
}
