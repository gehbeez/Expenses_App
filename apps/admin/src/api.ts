// EP-023: calls to the admin functions. Each function checks the role and the second factor on
// the server; the app only reads their answers, parsed with the contracts schemas so nothing it
// does not expect is shown.
import {
  AdminActionResultSchema,
  AdminAuditLogSchema,
  AdminConfigSchema,
  AdminErrorSchema,
  AdminLookupSchema,
  AdminMyRolesSchema,
  AdminSetConfigSchema,
  AdminSyncHealthSchema,
  type AdminReason,
} from '@expense-planner/contracts';
import { supabase } from './client.ts';

/** An answer, a refusal from the server (`FORBIDDEN`, `NOT_FOUND`, …) or a failure to reach it. */
export type Answer<T> = { ok: true; value: T } | { ok: false; error: string };

/** What the contracts schemas offer (zod's `safeParse`), so this app needs no zod import. */
interface Schema<T> {
  safeParse(data: unknown): { success: true; data: T } | { success: false };
}

function parse<T>(schema: Schema<T>, data: unknown): Answer<T> {
  const refused = AdminErrorSchema.safeParse(data);
  if (refused.success) return { ok: false, error: refused.data.error };
  const parsed = schema.safeParse(data);
  return parsed.success ? { ok: true, value: parsed.data } : { ok: false, error: 'UNEXPECTED' };
}

async function rpc<T>(
  name: string,
  args: Record<string, unknown>,
  schema: Schema<T>,
): Promise<Answer<T>> {
  const answer: { data: unknown; error: unknown } = await supabase().rpc(name, args);
  if (answer.error) return { ok: false, error: 'FAILED' };
  return parse(schema, answer.data);
}

export const myRoles = () => rpc('admin_my_roles', {}, AdminMyRolesSchema);
export const recordSignIn = () => supabase().rpc('admin_record_sign_in', {});
export const lookupAccount = (query: string) =>
  rpc('admin_lookup_account', { query }, AdminLookupSchema);
export const syncHealth = () => rpc('admin_sync_health', {}, AdminSyncHealthSchema);
export const getConfig = () => rpc('admin_get_config', {}, AdminConfigSchema);
export const setMinDataFormat = (value: number) =>
  rpc('admin_set_min_data_format', { value }, AdminSetConfigSchema);
export const auditLog = (beforeId: number | null) =>
  rpc('admin_audit_log', { before_id: beforeId, max_rows: 50 }, AdminAuditLogSchema);

/** D6: suspend or restore, through the admin-action function (it holds the service key). */
export async function setAccountStatus(
  action: 'suspend' | 'restore',
  accountId: string,
  reason: AdminReason,
) {
  const answer: { data: unknown; error: unknown } = await supabase().functions.invoke(
    'admin-action',
    { body: { action, accountId, reason } },
  );
  if (answer.error) return { ok: false, error: 'FAILED' } as const;
  return parse(AdminActionResultSchema, answer.data);
}
