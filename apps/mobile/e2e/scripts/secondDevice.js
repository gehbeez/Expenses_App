// EP-021: plays a second device for cloud-sync.yaml, on the local stack only (host 127.0.0.1).
// With the service role (SERVICE_KEY), finds EMAIL's account, then either reports what the
// server holds (ACTION=count: ledger entries and the first wallet's name) or renames that wallet
// to NAME the way the sync-push function writes (ACTION=rename: apply_push at the current
// watermark, one version up).
var BASE = 'http://127.0.0.1:54321';
var headers = {
  apikey: SERVICE_KEY,
  Authorization: 'Bearer ' + SERVICE_KEY,
  'Content-Type': 'application/json',
};
var users = json(
  http.get(BASE + '/auth/v1/admin/users?per_page=1000', { headers: headers }).body,
).users;
var owner = users.filter(function (u) {
  return u.email === EMAIL;
})[0].id;
var rest = BASE + '/rest/v1/';
var wallet = json(
  http.get(rest + 'wallets?select=data&owner_id=eq.' + owner, { headers: headers }).body,
)[0].data;
if (ACTION === 'count') {
  var entries = json(
    http.get(rest + 'ledger_entries?select=id&owner_id=eq.' + owner, { headers: headers }).body,
  );
  output.entries = String(entries.length);
  output.walletName = wallet.name;
} else {
  var mark = json(
    http.post(rest + 'rpc/sync_watermark', {
      headers: headers,
      body: JSON.stringify({ owner: owner }),
    }).body,
  );
  var next = JSON.parse(JSON.stringify(wallet));
  next.name = NAME;
  next.version = wallet.version + 1;
  next.updatedAt = new Date().toISOString();
  next.deviceId = '00000000-0000-4000-8000-00000000d002';
  var applied = json(
    http.post(rest + 'rpc/apply_push', {
      headers: headers,
      body: JSON.stringify({
        owner: owner,
        expected_seq: mark,
        writes: {
          records: [
            {
              table: 'wallets',
              id: wallet.id,
              version: next.version,
              baseVersion: wallet.version,
              data: next,
            },
          ],
          entries: [],
          revisions: [],
          processed: [],
        },
      }),
    }).body,
  );
  if (!(applied > 0)) throw new Error('apply_push refused: ' + applied);
}
