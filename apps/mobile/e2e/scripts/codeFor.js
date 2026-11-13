// EP-020: reads the newest 6-digit code sent to EMAIL from the local stack's mail catcher
// (Mailpit on the host). Local stack only.
var search = json(
  http.get('http://127.0.0.1:54324/api/v1/search?query=' + encodeURIComponent('to:' + EMAIL)).body,
);
var message = json(http.get('http://127.0.0.1:54324/api/v1/message/' + search.messages[0].ID).body);
output.code = /\b(\d{6})\b/.exec(message.Text)[1];
