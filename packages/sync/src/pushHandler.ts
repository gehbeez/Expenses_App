// EP-021: one push request, as the sync-push function handles it (D1, D4).
import {
  PushRequestSchema,
  type PushRequest,
  type PushResponse,
  type Uuid,
} from '@expense-planner/contracts';
import { RpcError, type PostgrestService, type PushOutcome } from './postgrestReader.ts';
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
  /** EP-100 (D4): told when a push gives up on a refused unique key, without row data. */
  log: (line: string) => void = () => undefined,
): Promise<PushReply> {
  const parsed = PushRequestSchema.safeParse(body);
  if (!parsed.success) return { status: 400, body: { error: 'invalid push request' } };
  // EP-023 (D6, D9): a suspended or admin account is refused before anything is checked.
  const refusal = await service.pushGate(owner);
  const reply: PushReply =
    refusal === null
      ? await decide(service, owner, parsed.data, log)
      : { status: 200, body: { status: 'refused', reason: refusal } };
  const [outcome, code] = outcomeOf(reply.body as PushResponse);
  // Sync health (D7) never fails a push.
  await service.recordPush(owner, outcome, code).catch(() => undefined);
  return reply;
}

/** What a push came to, and the code of its refusal, if any (EP-023, D7). */
export function outcomeOf(response: PushResponse): [PushOutcome, string | null] {
  switch (response.status) {
    case 'formatTooOld':
      return ['formatTooOld', 'FORMAT_TOO_OLD'];
    case 'retryLater':
      return ['retryLater', null];
    case 'refused':
      return response.reason === 'accountSuspended'
        ? ['suspended', 'ACCOUNT_SUSPENDED']
        : ['adminAccount', 'ADMIN_ACCOUNT'];
    case 'ok': {
      const rejected = response.results.find((r) => r.status === 'rejected');
      if (rejected?.status === 'rejected') {
        return [rejected.code === 'VERSION_CONFLICT' ? 'conflict' : 'rejected', rejected.code];
      }
      const replays =
        response.results.length > 0 && response.results.every((r) => r.status === 'replayed');
      return [replays ? 'replay' : 'accepted', null];
    }
  }
}

async function decide(
  service: PostgrestService,
  owner: Uuid,
  request: PushRequest,
  log: (line: string) => void,
): Promise<PushReply> {
  const minDataFormat = await service.minDataFormat();
  if (request.dataFormat < minDataFormat) {
    return { status: 200, body: { status: 'formatTooOld', minDataFormat } };
  }
  let duplicate: RpcError | null = null;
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
      duplicate = /23505|duplicate key/.test(error.body) ? error : null;
    }
  }
  // A unique key that keeps refusing is not a race: name the rule, so it can be found (EP-100).
  if (duplicate !== null) log(`sync-push gave up: ${loggableError(duplicate)}`);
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
    // EP-100 (D4): the name of a refused constraint is part of the schema, never row data.
    const constraint = /constraint "([a-z0-9_]{1,63})"/.exec(parsedMessage(error.body))?.[1];
    return `RpcError ${error.fn} ${error.status} code=${code}${constraint ? ` constraint=${constraint}` : ''}`;
  }
  return error instanceof Error ? error.name : typeof error;
}

/** The `message` of a PostgREST error body, or '' when it has none. */
function parsedMessage(body: string): string {
  try {
    const parsed = JSON.parse(body) as { message?: unknown };
    return typeof parsed.message === 'string' ? parsed.message : '';
  } catch {
    return '';
  }
}
