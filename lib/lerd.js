// lerd's own API, which every plugin process may call with its token.
async function api(path, method = 'GET') {
  const res = await fetch(process.env.LERD_API_URL + path, {
    method,
    headers: { 'X-Lerd-Plugin-Token': process.env.LERD_API_TOKEN },
  });
  if (!res.ok) throw new Error(`lerd API ${path}: ${res.status} ${await res.text()}`);
  return res.json();
}

// Shows the user a notification, once they allowed them for this plugin. Lerd
// answers 403 until then and 429 past ten a minute: both are its answer to
// give, not a failure of ours.
async function notify(message) {
  const res = await fetch(process.env.LERD_API_URL + '/api/notifications/plugin', {
    method: 'POST',
    headers: { 'X-Lerd-Plugin-Token': process.env.LERD_API_TOKEN, 'Content-Type': 'application/json' },
    body: JSON.stringify(message),
  });
  if (res.ok) return;
  const why = `notification not shown: ${res.status} ${await res.text()}`;
  if (res.status !== 403 && res.status !== 429) throw new Error(why);
  console.error(why);
}

module.exports = { api, notify };
