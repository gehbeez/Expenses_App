import { z } from 'zod';

/**
 * EP-023: what the admin functions (`public.admin_*`, supabase/migrations/20261225000000_admin.sql)
 * and the `admin-action` Edge Function answer. The admin app parses every answer with these, so
 * a field it does not expect is never shown. None of them carries financial data (ADR-008).
 */

/** D2: the roles of R1. */
export const ADMIN_ROLES = ['support', 'operations', 'platform', 'auditor'] as const;
export const AdminRoleSchema = z.enum(ADMIN_ROLES);
export type AdminRole = z.infer<typeof AdminRoleSchema>;

/** D6: the fixed reasons for suspending or restoring an account; no free text. */
export const ADMIN_REASONS = ['security', 'abuse', 'userRequest', 'other'] as const;
export const AdminReasonSchema = z.enum(ADMIN_REASONS);
export type AdminReason = z.infer<typeof AdminReasonSchema>;

/** A refusal or a validation answer from an admin function. */
export const AdminErrorSchema = z.object({ error: z.string() });

export const AdminMyRolesSchema = z.object({
  // A role a newer server knows is left out rather than failing the sign-in.
  roles: z
    .array(z.string())
    .transform((roles) =>
      roles.filter((r): r is AdminRole => AdminRoleSchema.safeParse(r).success),
    ),
  aal: z.string(),
});
export type AdminMyRoles = z.infer<typeof AdminMyRolesSchema>;

const Timestamp = z.string().nullable();

/** D5: one account, by exact email or id. */
export const AdminAccountSchema = z.object({
  id: z.string(),
  email: z.string().nullable(),
  createdAt: z.string(),
  lastSignInAt: Timestamp,
  status: z.enum(['active', 'suspended']),
  statusChangedAt: Timestamp,
  profileLinked: z.boolean(),
  isAdmin: z.boolean(),
  lastPushAt: Timestamp,
  lastPullAt: Timestamp,
  lastErrorCode: z.string().nullable(),
  lastErrorAt: Timestamp,
});
export type AdminAccount = z.infer<typeof AdminAccountSchema>;
export const AdminLookupSchema = z.object({ account: AdminAccountSchema.nullable() });

/** `admin-action`: suspend or restore. */
export const AdminActionResultSchema = z.object({
  status: z.enum(['active', 'suspended']),
  changed: z.boolean(),
  banApplied: z.boolean(),
});
export type AdminActionResult = z.infer<typeof AdminActionResultSchema>;

/** D7: sync health, as counts only. */
export const AdminSyncHealthSchema = z.object({
  synced24h: z.number(),
  synced7d: z.number(),
  suspended: z.number(),
  outcomes24h: z.record(z.string(), z.number()),
  latestRefusals: z.array(
    z.object({ at: z.string(), code: z.string().nullable(), accountId: z.string() }),
  ),
});
export type AdminSyncHealth = z.infer<typeof AdminSyncHealthSchema>;

/** D1: configuration, the minimum data format only (ADR-018). */
export const AdminConfigSchema = z.object({ minDataFormat: z.number().int() });
export const AdminSetConfigSchema = z.object({
  minDataFormat: z.number().int(),
  changed: z.boolean(),
});

/** D8: one audit event. `details` holds only the fields each action is defined with. */
export const AdminAuditEventSchema = z.object({
  id: z.number(),
  at: z.string(),
  actorId: z.string().nullable(),
  actorKind: z.string(),
  action: z.string(),
  targetId: z.string().nullable(),
  details: z.record(z.string(), z.unknown()),
});
export type AdminAuditEvent = z.infer<typeof AdminAuditEventSchema>;
export const AdminAuditLogSchema = z.object({ events: z.array(AdminAuditEventSchema) });
