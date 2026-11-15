// EP-021: one push request, as the sync-push function handles it (D1, D4).
import { PushRequestSchema, type PushResponse, type Uuid } from '@expense-planner/contracts';
import { RpcError, type PostgrestService } from './postgrestReader.ts';
import { checkPush } from './server.ts';

/** Validations against moved data before the push gives up with `retryLater` (D4). */
export const PUSH_ATTEMPTS = 3;

export type PushReply =
  { status: 200; body: PushResponse } | { status: 400; body: { error: string } };

/**
 * Checks the push against the account's data, then writes it in one transaction under the
 * account's lock, only if nothing moved meanwhile; otherwise checks it again.
 */
export async function handlePush(
  service: PostgrestService,
  owner: Uuid,
  body: unknown,
): Promise<PushReply> {
  const parsed = PushRequestSchema.safeParse(body);
  if (!parsed.success) return { status: 400, body: { error: 'invalid push request' } };
  const request = parsed.data;
  const minDataFormat = await service.minDataFormat();
  if (request.dataFormat < minDataFormat) {
    return { status: 200, body: { status: 'formatTooOld', minDataFormat } };
  }
  for (let attempt = 0; attempt < PUSH_ATTEMPTS; attempt += 1) {
    const mark = await service.watermark(owner);
    const { results, writes } = await checkPush(request, service.reader(owner));
    const ok = { status: 200, body: { status: 'ok', minDataFormat, results } } as const;
    const empty =
      writes.records.length +
        writes.entries.length +
        writes.revisions.length +
        writes.processed.length ===
      0;
    if (empty) return ok;
    try {
      if ((await service.applyPush(owner, mark, writes)) !== -1) return ok;
    } catch (error) {
      if (!(error instanceof RpcError)) throw error;
      // EP-020: one active profile per account; of two devices linking at once, the first wins.
      if (error.body.includes('profiles_one_active_per_owner')) {
        const change = request.changes.find((c) => c.records.some((r) => r.table === 'profile'));
        // Nothing was written; only the profile change gets a result (results match by key).
        return {
          status: 200,
          body: {
            status: 'ok',
            minDataFormat,
            results: [
              {
                key: change?.key ?? '',
                status: 'rejected',
                code: 'ACCOUNT_HAS_PROFILE',
                message: 'the account already holds another profile',
              },
            ],
          },
        };
      }
      // A write that raced past the check (version or id): check again.
      if (!/VERSION_CONFLICT|23505|duplicate key/.test(error.body)) throw error;
    }
  }
  return { status: 200, body: { status: 'retryLater' } };
}

/**
 * What the sync-push function may log about an unexpected failure (EP-025, security review).
 * A database error's text can quote the row it refused ("Failing row contains (...)"), with
 * amounts and notes, so only the kind of error, the call, its status and the error code are
 * kept. Nothing from the request or the row is logged.
 */
export function loggableError(error: unknown): string {
  if (error instanceof RpcError) {
    let code = 'unknown';
    try {
      const parsed = JSON.parse(error.body) as { code?: unknown };
      if (typeof parsed.code === 'string' && /^[\w-]{1,16}$/.test(parsed.code)) code = parsed.code;
    } catch {
      // Not JSON: keep no part of it.
    }
    return `RpcError ${error.fn} ${error.status} code=${code}`;
  }
  return error instanceof Error ? error.name : typeof error;
}
