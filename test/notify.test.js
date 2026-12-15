// bin/notify as lerd runs it when Mailpit catches a mail, against stand-ins
// for lerd's API and Mailpit.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const NOTIFY = path.join(__dirname, '..', 'bin', 'notify');
const SITES = [{ name: 'acme', domain: 'acme.test', domains: ['acme.test'], worktrees: [{ branch: 'feat', domain: 'feat.acme.test' }], instances: [{ name: 'eu', domain: 'eu.acme.test' }, { name: 'us', domain: 'america.test', domains: ['america.test', 'usa.test'] }] }];
const mail = (ID, more) => ({ ID, Created: '2026-12-10T09:00:00.000Z', MessageID: `${ID}@example.com`, Subject: 'Reset your password', From: { Name: 'App', Address: 'hello@example.com' }, To: [{ Name: '', Address: 'ana@example.com' }], ...more });
const MAILS = [mail('Main1'), mail('Feat1'), mail('Lost1'), mail('Long1', { Subject: '\u{1F4E7}'.repeat(300), To: Array(80).fill({ Name: 'Ana', Address: 'ana@example.com' }) }), mail('None1', { Subject: '  ', To: null })];
const HOSTS = { Main1: 'acme.test', Feat1: 'feat.acme.test', Lost1: 'fedora.local', Long1: 'acme.test', None1: 'acme.test' };

let lerd, mailpit, data, sent, answer, extra;
const listen = (handler) => new Promise((r) => {
  const s = http.createServer(handler);
  s.listen(0, '127.0.0.1', () => r(s));
});
const json = (res, body) => res.setHeader('Content-Type', 'application/json').end(JSON.stringify(body));

test.before(async () => {
  mailpit = await listen((req, res) => {
    const id = req.url.match(/^\/api\/v1\/message\/(\w+)\/headers$/)?.[1];
    json(res, id ? { Received: [`from ${HOSTS[id] ?? 'acme.test'} (php) by x (Mailpit)`] } : { messages: [...extra, ...MAILS] });
  });
  lerd = await listen((req, res) => {
    if (req.headers['x-lerd-plugin-token'] !== 'test-token') return res.writeHead(401).end('no token');
    if (req.url === '/api/sites') return json(res, SITES);
    if (req.url === '/api/services') return json(res, [{ name: 'mailpit', status: 'active', secondary_ports: [{ container: 8025, published: mailpit.address().port }] }]);
    let text = '';
    req.on('data', (d) => (text += d));
    req.on('end', () => { sent.push([req.method, req.url, JSON.parse(text)]); res.writeHead(answer).end('said no'); });
  });
});
test.after(() => { lerd.close(); mailpit.close(); });
test.beforeEach(() => {
  data = fs.mkdtempSync(path.join(os.tmpdir(), 'site-mail-'));
  sent = [];
  answer = 204;
  extra = [];
});
test.afterEach(() => fs.rmSync(data, { recursive: true, force: true }));
const titles = () => sent.map((s) => s[2].title);
const later = (ID, ms) => mail(ID, { Subject: ID, Created: `2026-12-10T09:00:00.${ms}Z` });

const run = (id) => new Promise((resolve) => {
  const p = spawn(NOTIFY, ['send'], { env: { PATH: process.env.PATH, LERD_API_URL: `http://127.0.0.1:${lerd.address().port}`, LERD_API_TOKEN: 'test-token', LERD_PLUGIN_DATA: data, LERD_MAIL: id } });
  let err = '';
  p.stderr.on('data', (d) => (err += d));
  p.on('close', (code) => resolve({ code, err }));
  p.stdin.end();
});

test('names the site and opens the mail in its Mail tab', async () => {
  assert.equal((await run('Main1')).code, 0);
  assert.deepEqual(sent, [['POST', '/api/notifications/plugin', { title: 'Reset your password', body: 'acme.test to ana@example.com', url: '#sites/acme.test/plugin:site-mail/Main1' }]]);
});

test('a worktree\'s mail names the worktree and opens the mail in its own tab', async () => {
  await run('Feat1');
  assert.deepEqual([sent[0][2].body, sent[0][2].url], ['feat.acme.test to ana@example.com', '#sites/feat.acme.test/plugin:site-mail/Feat1']);
});

test('a mail that names no site is still announced', async () => {
  await run('Lost1');
  assert.deepEqual([sent[0][2].body, sent[0][2].url], ['hello@example.com to ana@example.com', '#service/mailpit/view/Lost1']);
});

test('fits lerd\'s limits, and an empty subject gets a title', async () => {
  await run('Long1');
  assert.equal([...sent[0][2].title].length, 100);
  assert.equal([...sent[0][2].body].length, 300);
  await run('None1');
  assert.deepEqual([sent[1][2].title, sent[1][2].body], ['(no subject)', 'acme.test']);
});

test('a refusal or a limit is not a failure, anything else is', async () => {
  answer = 403;
  assert.equal((await run('Main1')).code, 0);
  answer = 429;
  assert.equal((await run('Feat1')).code, 0);
  answer = 400;
  const r = await run('Lost1');
  assert.equal(r.code, 1);
  assert.match(r.err, /400 said no/);
});

test('a mail deleted before this ran is nothing to announce', async () => {
  assert.equal((await run('Gone1')).code, 0);
  assert.deepEqual(sent, []);
});

// Mailpit reports one mail a second and skips the others.
test('announces the mails Mailpit skipped right after the reported one', async () => {
  extra = [later('Late2', '200'), later('Late1', '100')];
  await run('Main1');
  assert.deepEqual(titles(), ['Reset your password', 'Late1', 'Late2']);
});

test('announces a mail that lands while it is running', async () => {
  const done = run('Main1');
  while (!sent.length) await new Promise((r) => setTimeout(r, 10));
  extra = [later('Late1', '900')];
  await done;
  assert.deepEqual(titles(), ['Reset your password', 'Late1']);
});

test('sums up a burst instead of using up what lerd allows a minute', async () => {
  extra = ['b5', 'b4', 'b3', 'b2', 'b1'].map((id, i) => later(id, `${500 - i}`));
  await run('Main1');
  assert.deepEqual(sent.map((s) => s[2]).slice(1), [{ title: '5 more mails', body: 'acme.test', url: '#sites/acme.test/plugin:site-mail' }]);
});

test('a burst from several places names them and opens Mailpit', async () => {
  extra = [...['b4', 'b3', 'b2', 'b1'].map((id, i) => later(id, `${500 - i}`)), mail('Feat1', { Created: '2026-12-10T09:00:00.600Z' })];
  await run('Main1');
  assert.deepEqual(sent[1][2], { title: '5 more mails', body: 'feat.acme.test, acme.test', url: '#service/mailpit' });
});

test('two runs at once announce each mail once', async () => {
  extra = [later('Late2', '200'), later('Late1', '100')];
  await Promise.all([run('Main1'), run('Late1')]);
  assert.deepEqual(titles().sort(), ['Late1', 'Late2', 'Reset your password']);
});

test('forgets what it announced once the mail is gone', async () => {
  const dir = path.join(data, 'announced');
  fs.mkdirSync(dir);
  for (const id of ['Old1', 'Fresh1']) fs.writeFileSync(path.join(dir, id), '');
  const past = new Date(Date.now() - 3600_000);
  fs.utimesSync(path.join(dir, 'Old1'), past, past);
  await run('Main1');
  // Fresh1 may be a mail newer than this run's list, claimed by another one.
  assert.deepEqual(fs.readdirSync(dir).sort(), ['Fresh1', 'Main1']);
});
