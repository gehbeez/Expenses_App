// EP-023 (D6): suspend or restore an account. Local stack only (ADR-008).
//
// The caller's own session decides: admin_set_account_status() runs as the caller, checks the
// support role and the second factor (aal2), and writes the status and its audit event in one
// transaction. Only after that does this function ban or unban the auth user, which needs the
// service role; that key never leaves this function. Repeating an action is safe: the status
// call then changes nothing and writes no event, and the ban is applied again, so a ban that
// failed the first time is completed by trying again.
const url = Deno.env.get('SUPABASE_URL') ?? '';
const anonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** About 100 years: GoTrue has no permanent ban, and "none" lifts one. */
const BAN = '876000h';

interface ActionBody {
  action?: unknown;
  accountId?: unknown;
  reason?: unknown;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response(null, { headers: cors });
  if (request.method !== 'POST') return json(405, { error: 'POST only' });
  const authorization = request.headers.get('Authorization');
  if (!authorization) return json(401, { error: 'not signed in' });
  let body: ActionBody;
  try {
    body = (await request.json()) as ActionBody;
  } catch {
    return json(400, { error: 'invalid JSON' });
  }
  const status = body.action === 'suspend' ? 'suspended' : body.action === 'restore' ? 'active' : null;
  if (status === null || typeof body.accountId !== 'string' || !UUID.test(body.accountId)) {
    return json(400, { error: 'invalid request' });
  }
  const target = body.accountId.toLowerCase();
  // Runs as the caller: the role, the second factor and the audit event are the database's.
  const checked = await fetch(`${url}/rest/v1/rpc/admin_set_account_status`, {
    method: 'POST',
    headers: { Authorization: authorization, apikey: anonKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ target, new_status: status, reason: body.reason ?? null }),
  });
  if (checked.status === 401) return json(401, { error: 'not signed in' });
  if (!checked.ok) {
    console.error('admin-action: status call failed', checked.status);
    return json(500, { error: 'admin-action failed' });
  }
  const result = (await checked.json()) as { error?: string; status?: string; changed?: boolean };
  if (typeof result.error === 'string') return json(200, { error: result.error });
  const banned = await fetch(`${url}/auth/v1/admin/users/${target}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${serviceKey}`, apikey: serviceKey, 'Content-Type': 'application/json' },
    body: JSON.stringify({ ban_duration: status === 'suspended' ? BAN : 'none' }),
  });
  if (!banned.ok) {
    // The status already stops sync (D6); trying the action again applies the ban.
    console.error('admin-action: ban call failed', banned.status);
    return json(200, { status: result.status, changed: result.changed, banApplied: false });
  }
  return json(200, { status: result.status, changed: result.changed, banApplied: true });
});
