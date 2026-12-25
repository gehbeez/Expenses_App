// EP-021 (D1): the server check of every sync push. It replays each change with the same domain
// code devices run (packages/sync/src/server.ts), then writes it with apply_push() under the
// account's lock. Local stack only (ADR-008). The service role key never leaves this function.
import { PostgrestService } from '../../../packages/sync/src/postgrestReader.ts';
import { handlePush, loggableError } from '../../../packages/sync/src/pushHandler.ts';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const service = new PostgrestService({ url, serviceKey: Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '' });

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

/**
 * The signed-in caller, checked by the auth server (a revoked session is refused). `banned`:
 * an admin suspended the account (EP-023, D6) while its access token is still valid.
 */
async function callerOf(request: Request): Promise<string | 'banned' | null> {
  const authorization = request.headers.get('Authorization');
  if (!authorization) return null;
  const response = await fetch(`${url}/auth/v1/user`, { headers: { Authorization: authorization, apikey: anonKey } });
  if (!response.ok) {
    const body = (await response.json().catch(() => ({}))) as { error_code?: unknown };
    return body.error_code === 'user_banned' ? 'banned' : null;
  }
  const user = (await response.json()) as { id?: unknown };
  return typeof user.id === 'string' ? user.id : null;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'POST') return json(405, { error: 'POST only' });
  const owner = await callerOf(request);
  if (owner === null) return json(401, { error: 'not signed in' });
  // The account row's status says the same; the ban is what the auth server sees first.
  if (owner === 'banned') return json(200, { status: 'refused', reason: 'accountSuspended' });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'invalid JSON' });
  }
  try {
    const reply = await handlePush(service, owner, body, (line) => console.warn(line));
    return json(reply.status, reply.body);
  } catch (error) {
    // Never the error itself: its text can quote the row with its amounts (EP-025).
    console.error('sync-push failed', loggableError(error));
    return json(500, { error: 'sync-push failed' });
  }
});
