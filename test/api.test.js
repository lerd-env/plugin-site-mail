// bin/api as lerd runs it, against stand-ins for lerd's API and Mailpit.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const API = path.join(__dirname, '..', 'bin', 'api');
const TOKEN = 'test-token';
const SITES = [
  { name: 'acme', domain: 'acme.test', domains: ['acme.test'], worktrees: [{ branch: 'feat', domain: 'feat.acme.test' }], instances: [{ name: 'eu', domain: 'eu.acme.test' }, { name: 'us', domain: 'america.test', domains: ['america.test', 'usa.test'] }] },
  { name: 'demo', domain: 'demo.test', domains: ['demo.test'] },
];
const summary = (ID, Subject) => ({ ID, MessageID: `${ID}@example.com`, Subject, Read: false, From: { Name: 'App', Address: 'hello@example.com' }, To: [{ Name: '', Address: 'a@example.com' }], Created: '2026-12-09T21:11:20Z', Attachments: 0, Snippet: 'hi' });
const MAILS = [summary('m4', 'from nobody'), summary('m3', 'from feat'), summary('m2', 'from acme'), summary('m1', 'from demo')];
const HOSTS = { m4: 'fedora.local', m3: 'feat.acme.test', m2: 'acme.test', m1: 'demo.test' };
const PNG = Buffer.from('89504e47', 'hex');

let lerd, mailpit, data, mailpitStatus, published, hits, writes, starts, startFails;

const listen = (handler) => new Promise((r) => {
  const s = http.createServer(handler);
  s.listen(0, '127.0.0.1', () => r(s));
});
const json = (res, body) => res.setHeader('Content-Type', 'application/json').end(JSON.stringify(body));

test.before(async () => {
  mailpit = await listen((req, res) => {
    hits.push(req.url);
    const p = new URL(req.url, 'http://x').pathname;
    if (req.method !== 'GET') {
      let text = '';
      req.on('data', (d) => (text += d));
      req.on('end', () => { writes.push([req.method, p, JSON.parse(text)]); res.end('ok'); });
      return;
    }
    // Every mail matches, so the endpoint has to keep the other sites' out.
    if (p === '/api/v1/search') return json(res, { messages: new URL(req.url, 'http://x').searchParams.get('query') === 'none' ? [] : MAILS });
    if (p === '/api/v1/webui') return json(res, { SpamAssassin: true });
    if (p === '/api/v1/message/m2/raw') return res.end('Subject: raw\r\n\r\n' + 'x'.repeat(2 ** 20));
    if (p === '/api/v1/message/m2/html-check') return json(res, { Total: { Supported: 48.08, Partial: 33.1, Unsupported: 18.82 }, Warnings: [{ Title: 'position', Category: 'css', Description: 'A <code>b</code>', Score: { Found: 30, Supported: 18.75, Partial: 56.25, Unsupported: 25 }, Results: [{}] }] });
    if (p === '/api/v1/message/m2/link-check') return json(res, { Links: [{ URL: 'https://acme.test', StatusCode: 451, Status: 'Blocked private/reserved address' }, { URL: 'https://example.com', StatusCode: 404, Status: 'Not Found' }] });
    if (p === '/api/v1/message/m2/sa-check') return json(res, { IsSpam: false, Error: '', Score: -0.9, Threshold: 5, Rules: [{ Score: -1, Name: 'ALL_TRUSTED', Description: 'ok' }] });
    if (p === '/api/v1/messages') return json(res, { total: MAILS.length, messages: MAILS });
    const headers = p.match(/^\/api\/v1\/message\/(\w+)\/headers$/);
    if (headers && HOSTS[headers[1]]) return json(res, { Received: [`from ${HOSTS[headers[1]]} (php. [10.0.0.1]) by x (Mailpit) with SMTP`], 'X-Lerd-View': ['mail.invoice'], 'X-Two': ['a', 'b'] });
    if (p === '/api/v1/message/m2/part/2') return res.setHeader('Content-Type', 'image/png').end(PNG);
    if (p === '/api/v1/message/m2') {
      return json(res, { ...MAILS[2], Date: '2026-12-09T21:11:11Z', Cc: [], Bcc: [{ Name: '', Address: 'audit@example.com' }], ReplyTo: [{ Name: 'Help', Address: 'help@example.com' }], ReturnPath: 'bounce@example.com', Tags: ['billing'], Size: 2048, HTML: '<img src="cid:logo@x"><p>hi</p>', Text: 'hi',
        Inline: [{ PartID: '2', ContentID: 'logo@x', ContentType: 'image/png', Size: 4 }], Attachments: [{ PartID: '3', FileName: 'bill.pdf', ContentType: 'application/pdf', Size: 1200 }, { PartID: '2', FileName: 'logo.png', ContentType: 'image/png', Size: 4 }] });
    }
    res.writeHead(404).end('not found');
  });
  lerd = await listen((req, res) => {
    if (req.headers['x-lerd-plugin-token'] !== TOKEN) return res.writeHead(401).end('no token');
    if (req.url === '/api/sites') return json(res, SITES);
    if (req.url === '/api/services/mailpit/start' && req.method === 'POST') {
      starts++;
      if (startFails) return json(res, { ok: false, error: 'port 1025 is taken' });
      mailpitStatus = 'active';
      return json(res, { ok: true });
    }
    if (req.url === '/api/services') {
      return json(res, mailpitStatus ? [{ name: 'mysql', preset: 'mysql' }, { name: 'mailpit', preset: 'mailpit', status: mailpitStatus, secondary_ports: [{ container: 8025, default: 8025, published }] }] : []);
    }
    res.writeHead(404).end();
  });
});
test.after(() => { lerd.close(); mailpit.close(); });
test.beforeEach(() => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'site-mail-'));
  mailpitStatus = 'active';
  published = mailpit.address().port;
  hits = [];
  writes = [];
  starts = 0;
  startFails = false;
});
test.afterEach(() => fs.rmSync(data, { recursive: true, force: true }));

function call(query, body) {
  return new Promise((resolve) => {
    const params = new URLSearchParams(query);
    const p = spawn(API, [], { env: { PATH: process.env.PATH, LERD_API_URL: `http://127.0.0.1:${lerd.address().port}`, LERD_API_TOKEN: TOKEN, LERD_PLUGIN_DATA: data, LERD_SITE: params.get('site') ?? '', LERD_QUERY: query, LERD_METHOD: body ? 'POST' : 'GET' } });
    let out = '', err = '';
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('close', (code) => resolve({ code, err, body: out ? JSON.parse(out) : null }));
    p.stdin.end(body ? JSON.stringify(body) : '');
  });
}
const subjects = (r) => r.body.mails.map((m) => m.subject);

test('lists only the selected site\'s mail and counts what names no site', async () => {
  const r = await call('site=acme');
  assert.deepEqual(subjects(r), ['from acme']);
  assert.equal(r.body.unmatched, 1);
});

test('a worktree lists its own mail', async () => {
  assert.deepEqual(subjects(await call('site=acme&branch=feat')), ['from feat']);
});

test('a picked instance lists its own mail, and the main lists none of it', async () => {
  HOSTS.m2 = 'eu.acme.test';
  try {
    assert.deepEqual(subjects(await call('site=acme&instance=eu')), ['from acme']);
    assert.deepEqual(subjects(await call('site=acme')), []);
    assert.deepEqual(subjects(await call('site=acme&branch=feat&instance=eu')), []);
    assert.match((await call('site=acme&instance=zz')).body.error, /no instance zz/);
  } finally {
    HOSTS.m2 = 'acme.test';
  }
});

test('an unknown worktree is refused, never answered from the main site', async () => {
  const r = await call('site=acme&branch=gone');
  assert.match(r.body.error, /no worktree gone/);
});

test('an unknown or missing site is refused', async () => {
  assert.match((await call('site=ghost')).body.error, /ghost/);
  assert.match((await call('')).body.error, /pick a site/);
});

test('headers are read once per mail', async () => {
  await call('site=acme');
  hits = [];
  assert.deepEqual(subjects(await call('site=demo')), ['from demo']);
  assert.deepEqual(hits.filter((u) => u.includes('/headers')), []);
});

test('a damaged cache is rebuilt', async () => {
  fs.writeFileSync(path.join(data, 'hosts.json'), '{nope');
  assert.deepEqual(subjects(await call('site=acme')), ['from acme']);
});

test('says so when Mailpit is stopped, missing or not answering', async () => {
  mailpitStatus = 'inactive';
  assert.equal((await call('site=acme')).body.mailpit, 'stopped');
  mailpitStatus = '';
  assert.equal((await call('site=acme')).body.mailpit, 'missing');
  mailpitStatus = 'active';
  published = 1;
  const r = await call('site=acme');
  assert.equal(r.code, 0);
  assert.match(r.body.error, /Mailpit/);
});

test('an older lerd names no preset and leaves out a port at its default', () => {
  const { findMailpit } = require('../lib/mailpit');
  const older = { name: 'mailpit', status: 'active', secondary_ports: [{ container: 8025, default: 8025 }] };
  assert.deepEqual(findMailpit([older]), { state: 'active', url: 'http://127.0.0.1:8025' });
});

test('opens one mail with its embedded images inlined', async () => {
  const { body } = await call('site=acme&id=m2');
  assert.equal(body.mail.html, `<img src="data:image/png;base64,${PNG.toString('base64')}"><p>hi</p>`);
  assert.deepEqual(body.mail.attachments, [{ part: '3', name: 'bill.pdf', type: 'application/pdf', size: 1200 }, { part: '2', name: 'logo.png', type: 'image/png', size: 4 }]);
});

test('an open mail carries its details, every header and the view lerd stamped on it', async () => {
  const { mail } = (await call('site=acme&id=m2')).body;
  assert.deepEqual(mail.bcc, [{ name: '', address: 'audit@example.com' }]);
  assert.deepEqual(mail.replyTo, [{ name: 'Help', address: 'help@example.com' }]);
  assert.deepEqual([mail.returnPath, mail.size, mail.tags, mail.view], ['bounce@example.com', 2048, ['billing'], 'mail.invoice']);
  assert.deepEqual(mail.headers.slice(1), [['X-Lerd-View', 'mail.invoice'], ['X-Two', 'a'], ['X-Two', 'b']]);
});

test('a search keeps to the site and still counts all its mail', async () => {
  const found = await call('site=acme&q=hello');
  assert.deepEqual([subjects(found), found.body.total, found.body.unread], [['from acme'], 1, 1]);
  const none = await call('site=acme&q=none');
  assert.deepEqual([subjects(none), none.body.total], [[], 1]);
});

test('answers the raw mail up to a limit, and each check', async () => {
  const part = async (p) => (await call('site=acme&id=m2&part=' + p)).body;
  const raw = await part('raw');
  assert.match(raw.raw, /^Subject: raw/);
  assert.equal(raw.truncated, true);
  assert.deepEqual(await part('check'), { supported: 48.08, partial: 33.1, unsupported: 18.82, warnings: [{ title: 'position', category: 'css', description: 'A <code>b</code>', found: 30, supported: 18.75, partial: 56.25, unsupported: 25 }] });
  assert.deepEqual((await part('links')).links, [{ url: 'https://acme.test', state: 'local' }, { url: 'https://example.com', state: 'bad', status: '404 Not Found' }]);
  assert.deepEqual(await part('spam'), { spam: false, score: -0.9, threshold: 5, rules: [{ score: -1, name: 'ALL_TRUSTED', description: 'ok' }] });
  assert.match((await part('nope')).error, /unknown part/);
});

test('previews an attachment it can show and refuses the rest', async () => {
  assert.deepEqual((await call('site=acme&id=m2&part=file&file=2')).body, { type: 'image/png', base64: PNG.toString('base64') });
  assert.match((await call('site=acme&id=m2&part=file&file=3')).body.error, /no preview/);
  assert.match((await call('site=acme&id=m2&part=file&file=../raw')).body.error, /no such attachment/);
});

test('changes only the mail of the selected site', async () => {
  await call('site=acme', { action: 'delete', ids: ['m1', 'm2', 'm3', 'm4'] });
  await call('site=acme', { action: 'unread', ids: ['m2'] });
  await call('site=acme', { action: 'tags', ids: ['m2'], tags: ['billing'] });
  assert.deepEqual(writes, [
    ['DELETE', '/api/v1/messages', { IDs: ['m2'] }],
    ['PUT', '/api/v1/messages', { IDs: ['m2'], Read: false }],
    ['PUT', '/api/v1/tags', { IDs: ['m2'], Tags: ['billing'] }],
  ]);
});

test('never sends Mailpit an empty list, which it takes as every mail', async () => {
  for (const body of [{ action: 'delete', ids: [] }, { action: 'delete' }, { action: 'delete', ids: ['m1'] }, { action: 'read', ids: 'm2' }, { action: 'wipe', ids: ['m2'] }]) {
    assert.ok((await call('site=acme', body)).body.error, JSON.stringify(body));
  }
  assert.deepEqual(writes, []);
});

test('never opens another site\'s mail, a deleted one or a made-up path', async () => {
  for (const id of ['m1', 'm9', '../info']) {
    const r = await call('site=acme&id=' + encodeURIComponent(id));
    assert.match(r.body.error, /no such mail/);
  }
});

test('starts a stopped Mailpit only when asked, and answers once it does', async () => {
  mailpitStatus = 'inactive';
  await call('site=acme');
  assert.equal(starts, 0);
  assert.deepEqual((await call('site=acme', { action: 'start' })).body, { ok: true });
  assert.equal(starts, 1);
  assert.ok(hits.includes('/api/v1/webui'));
  assert.deepEqual(subjects(await call('site=acme')), ['from acme']);
});

test('a start leaves a running or missing Mailpit alone', async () => {
  assert.deepEqual((await call('site=acme', { action: 'start' })).body, { ok: true });
  mailpitStatus = '';
  assert.deepEqual((await call('site=acme', { action: 'start' })).body, { mailpit: 'missing' });
  assert.equal(starts, 0);
});

test('passes on why Mailpit did not start', async () => {
  mailpitStatus = 'inactive';
  startFails = true;
  assert.match((await call('site=acme', { action: 'start' })).body.error, /port 1025 is taken/);
});
