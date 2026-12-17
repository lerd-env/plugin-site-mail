// The Mail tab in a real browser: ui/ is served as lerd serves it, with lerd.js
// swapped for a stub that answers the plugin's endpoint from fixtures.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require('playwright');

const UI = path.join(__dirname, '..', 'ui');
const EVIL = '<img src=x onerror="window.pwned=1">';
const STUB = `{
const EVIL = ${JSON.stringify(EVIL)};
window.paths = [];
window.posts = [];
const from = { name: 'Acme', address: 'hello@example.com' };
const to = [{ name: '', address: 'ana@example.com' }];
const row = (id, subject, attachments = 0) => ({ id, subject, from, to, date: '2026-12-09T21:11:20Z', read: false, attachments, tags: [], snippet: 'snippet of ' + id });
window.newMail = row('m3', 'Just in');
window.box = [row('m2', 'Reset your password', 1), row('m1', EVIL)];
window.state = new URLSearchParams(location.search).has('stopped') ? { mailpit: 'stopped' } : null;
if (new URLSearchParams(location.search).has('refuse')) window.refuse = 'port 1025 is taken';
const mail = (id, more) => ({ id, subject: id, from, to, cc: [], bcc: [], replyTo: [], returnPath: 'hello@example.com', date: '2026-12-09T21:11:20Z', size: 2048, tags: [], view: '', spam: false, html: '', source: '', text: '', attachments: [], headers: [['Subject', 'x'], ['X-Evil', EVIL]], ...more });
const html = '<script>parent.postMessage("pwned","*")</script><h1>Hello</h1><a href="https://acme.test/reset/abc?a=1&amp;b=2">Reset</a><a href="javascript:alert(1)">bad</a>';
window.mails = {
  m2: mail('m2', { subject: 'Reset your password', replyTo: [{ name: 'Help', address: 'help@example.com' }], view: 'mail.reset', spam: true, tags: ['auth'], html, source: html, text: 'Reset it',
    attachments: [{ part: '2', name: 'logo.png', type: 'image/png', size: 1200 }, { part: '3', name: 'bill.pdf', type: 'application/pdf', size: 9 }] }),
  m1: mail('m1', { text: 'only <b>text</b>' }),
  m3: mail('m3', { text: 'new' }),
};
const PARTS = {
  raw: { raw: 'Subject: raw', truncated: true },
  check: { supported: 48.08, partial: 33.1, unsupported: 18.82, warnings: [{ title: 'position', category: 'css', description: 'Uses <code>fixed</code>' + EVIL, found: 30, supported: 18.75, partial: 56.25, unsupported: 25 }] },
  links: { links: [{ url: 'https://acme.test/reset/abc?a=1&b=2', state: 'local' }, { url: 'https://example.com/gone', state: 'bad', status: '404 Not Found' }] },
  spam: { spam: false, score: -0.9, threshold: 5, rules: [{ score: -1, name: 'ALL_TRUSTED', description: 'Trusted' }] },
  file: { type: 'image/png', base64: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==' },
};
window.addEventListener('message', (e) => { if (e.data === 'pwned') window.pwned = 1; });
window.lerd = {
  context: { site: 'acme', domain: 'acme.test', branch: new URLSearchParams(location.search).get('branch') || '', instance: new URLSearchParams(location.search).get('instance') || '', open: new URLSearchParams(location.search).get('open') || '', lang: 'en' },
  async api(p, { body } = {}) {
    if (body) {
      window.posts.push(body);
      if (window.refuse) return JSON.stringify({ error: window.refuse });
      if (body.action === 'start') { window.state = null; return '{"ok":true}'; }
      if (body.action === 'delete') window.box = window.box.filter((m) => !body.ids.includes(m.id));
      for (const m of window.box) if (body.ids.includes(m.id) && /read/.test(body.action)) m.read = body.action === 'read';
      return '{"ok":true}';
    }
    window.paths.push(p);
    const q = new URLSearchParams(p.split('?')[1]);
    const id = q.get('id');
    if (id && window.slow === id) await new Promise((r) => (window.release = r));
    if (q.get('part')) return JSON.stringify(PARTS[q.get('part')]);
    if (id && !window.mails[id]) return JSON.stringify({ error: 'that mail is gone' });
    if (id) { window.box.find((m) => m.id === id).read = true; return JSON.stringify({ mail: window.mails[id] }); }
    const found = window.box.filter((m) => m.subject.toLowerCase().includes((q.get('q') || '').toLowerCase()));
    return JSON.stringify(window.state || { mails: found, total: window.box.length, unread: window.box.filter((m) => !m.read).length, unmatched: 2 });
  },
};
}`;

let server, browser, url, page;
let followed = [];
test.before(async () => {
  server = http.createServer((req, res) => {
    const name = new URL(req.url, 'http://x').pathname.slice(1);
    if (name === 'lerd.js') return res.end(STUB);
    if (name.startsWith('followed')) { followed.push(name); return res.end('gone'); }
    const file = path.join(UI, name);
    if (!name || !fs.existsSync(file)) return res.writeHead(404).end();
    res.setHeader('Content-Type', name.endsWith('.html') ? 'text/html' : 'text/javascript');
    res.end(fs.readFileSync(file));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  url = `http://127.0.0.1:${server.address().port}/mail.html`;
  browser = await chromium.launch();
});
test.after(async () => { await browser?.close(); server?.close(); });
test.beforeEach(async () => {
  page = await browser.newPage();
  page.setDefaultTimeout(3000);
  await page.goto(url);
  await page.waitForSelector('.mail');
});
// Whatever a mail holds, none of it may ever run in the tab.
test.afterEach(async () => {
  const pwned = await page.evaluate(() => window.pwned);
  await page.close();
  assert.equal(pwned, undefined);
});

const openMail = async (n) => {
  await page.click(`.mail >> nth=${n}`);
  await page.waitForSelector('#open:not([hidden])');
};
const view = (name) => page.click(`[data-view=${name}]`);
const posts = () => page.evaluate(() => window.posts);

test('lists the mail with its start, its attachments and what names no site', async () => {
  assert.equal(await page.locator('.mail').count(), 2);
  assert.match(await page.textContent('.mail >> nth=0'), /snippet of m2/);
  assert.equal(await page.locator('.mail >> nth=0').locator('.files').count(), 1);
  assert.equal(await page.locator('.mail >> nth=1').locator('.files').count(), 0);
  assert.match(await page.textContent('#count'), /2 mails, 2 unread/);
  assert.match(await page.textContent('#unmatched'), /2 mails/);
});

test('fills the tab edge to edge, with no cards', async () => {
  const { width, height } = page.viewportSize();
  assert.deepEqual(await page.locator('#layout').boundingBox(), { x: 0, y: 0, width, height });
  assert.equal(await page.locator('.lerd-card').count(), 0);
  await openMail(0);
  const html = await page.locator('#html').boundingBox();
  assert.deepEqual([html.x + html.width, html.y + html.height], [width, height]);
});

test('a worktree tab asks for the worktree', async () => {
  await page.goto(url + '?branch=feat/x');
  await page.waitForSelector('.mail');
  assert.match((await page.evaluate(() => window.paths))[0], /site=acme&branch=feat%2Fx/);
});

test('an instance picked on the tab asks for its mail', async () => {
  await page.goto(url + '?instance=eu');
  await page.waitForSelector('.mail');
  assert.match((await page.evaluate(() => window.paths))[0], /site=acme&instance=eu/);
});

test('search asks Mailpit, and stays through a refresh', async () => {
  await page.fill('#search', 'PASSWORD');
  await page.waitForFunction(() => document.querySelectorAll('.mail').length === 1);
  assert.match(await page.textContent('#count'), /1 of 2 mails/);
  await page.evaluate(() => { window.box.unshift(window.newMail); return refresh(); });
  assert.equal(await page.locator('.mail').count(), 1);
  await page.fill('#search', 'nothing like it');
  await page.getByText('No mail matches').waitFor();
  assert.equal(await page.isVisible('#search'), true);
});

test('opens a mail as HTML, with its scripts dead, at the width asked for', async () => {
  await openMail(0);
  assert.equal(await page.frameLocator('#frame').locator('h1').textContent(), 'Hello');
  assert.equal(await page.getAttribute('#frame', 'sandbox'), '');
  await page.selectOption('#width', '375');
  assert.equal((await page.locator('#frame').boundingBox()).width, 375);
  await view('text');
  assert.equal(await page.isVisible('#width'), false);
});

test('a plain click on a link in the mail goes nowhere, a Ctrl+click opens a tab', async () => {
  followed = [];
  await page.evaluate(() => {
    const to = (n) => `${location.origin}/followed-${n}`;
    window.mails.m2.html = `<base target="_self"><a href="${to('plain')}">plain</a> <a target="_self" href="${to('self')}">self</a> <a target="_top" href="${to('top')}">top</a>
      <svg width="60" height="20"><a href="${to('svg')}"><text y="15">svg</text></a></svg>`;
  });
  await openMail(0);
  const frame = page.frameLocator('#frame');
  for (const name of ['plain', 'self', 'top', 'svg']) {
    await frame.getByText(name, { exact: true }).click();
    await page.waitForTimeout(150);
  }
  assert.deepEqual(followed, []);
  // Asking the browser for a new tab still works, and leaves the mail in place.
  const tab = page.context().waitForEvent('page');
  await frame.getByText('self', { exact: true }).click({ modifiers: ['ControlOrMeta'] });
  await (await tab).getByText('gone').waitFor();
  assert.deepEqual(followed, ['followed-self']);
  assert.equal(await frame.getByText('plain', { exact: true }).isVisible(), true);
});

test('shows the details a mail has and leaves out the ones it does not', async () => {
  await openMail(0);
  assert.deepEqual(await page.locator('#details dt').allTextContents(), ['From', 'To', 'Reply-To', 'Date', 'Size', 'View', 'Tags']);
  assert.match(await page.textContent('#details'), /Help <help@example\.com>.*2 KB.*mail\.reset/s);
});

test('the header stays two short lines, however many views Laravel rendered', async () => {
  await page.setViewportSize({ width: 1400, height: 800 });
  await page.evaluate(() => { window.mails.m2.view = 'mail::message, mail::header, mail::themes.default, emails.otp, mail::message, emails.otp'; });
  await openMail(0);
  const view = page.locator('#details div', { hasText: 'View' }).locator('dd');
  assert.equal(await view.textContent(), 'emails.otp');
  assert.match(await view.getAttribute('title'), /mail::themes\.default/);
  assert.ok((await page.locator('#details').boundingBox()).height <= 68);
});

test('a mail built only from package views still names one', async () => {
  await page.evaluate(() => { window.mails.m2.view = 'notifications::email, mail::header, notifications::email'; });
  await openMail(0);
  assert.equal(await page.locator('#details div', { hasText: 'View' }).locator('dd').textContent(), 'notifications::email');
});

test('the open tab\'s underline sits on the line below it', async () => {
  await openMail(0);
  const tab = await page.locator('[data-view=html]').boundingBox();
  const bar = await page.locator('.views').boundingBox();
  const view = await page.locator('#html').boundingBox();
  assert.ok(bar.y + bar.height - (tab.y + tab.height) <= 1, 'no gap under the tab');
  assert.equal(view.y, bar.y + bar.height);
});

test('on a phone the list and the mail take turns on the whole screen', async () => {
  await page.setViewportSize({ width: 375, height: 667 });
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  assert.deepEqual([await page.isVisible('.main'), (await page.locator('.side').boundingBox()).width, await fits()], [false, 375, true]);
  await openMail(0);
  assert.deepEqual([await page.isVisible('.side'), (await page.locator('.main').boundingBox()).width, await fits()], [false, 375, true]);
  assert.ok((await page.locator('#html').boundingBox()).height > 300, 'the mail gets most of the screen');
  for (const id of ['#back', '#unread', '#delete']) {
    const box = await page.locator(id).boundingBox();
    assert.ok(box.x >= 0 && box.x + box.width <= 375 && box.height >= 36, id + ' is on screen and big enough to tap');
  }
  await page.locator('[data-view=spam]').scrollIntoViewIfNeeded();
  await view('spam');
  await page.locator('#spam', { hasText: 'ALL_TRUSTED' }).waitFor();
  assert.equal(await fits(), true);
  await page.click('#back');
  assert.deepEqual([await page.isVisible('.side'), await page.isVisible('.main')], [true, false]);
});

test('on a phone a refused change is still seen from the list', async () => {
  await page.setViewportSize({ width: 375, height: 667 });
  await page.evaluate(() => { window.refuse = 'Mailpit answered 400'; });
  await page.click('#read-all');
  await page.locator('#error', { hasText: 'answered 400' }).waitFor();
});

test('a wide window has both panes and no Back', async () => {
  await openMail(0);
  assert.deepEqual([await page.isVisible('.side'), await page.isVisible('#back')], [true, false]);
});

test('shows source, text and every header as text', async () => {
  await openMail(0);
  await view('source');
  assert.match(await page.textContent('#source'), /<h1>Hello<\/h1>/);
  await view('headers');
  assert.deepEqual(await page.locator('#headers th').allTextContents(), ['Subject', 'X-Evil']);
  assert.equal(await page.locator('#headers td').nth(1).textContent(), EVIL);
});

test('a text mail opens on its text and hides the views it has nothing for', async () => {
  await openMail(1);
  assert.equal(await page.textContent('#text'), 'only <b>text</b>');
  const tabs = page.locator('[data-view]:visible');
  assert.deepEqual(await tabs.allTextContents(), ['Text', 'Headers', 'Raw']);
});

test('reads the raw mail, the HTML check and the spam score when asked', async () => {
  await openMail(0);
  assert.equal((await page.evaluate(() => window.paths)).some((p) => p.includes('part=')), false);
  await view('raw');
  await page.locator('#raw', { hasText: 'Subject: raw' }).waitFor();
  await view('check');
  await page.locator('#check', { hasText: 'position' }).waitFor();
  assert.match(await page.textContent('#check'), /48% supported.*Uses fixed/s);
  await view('spam');
  await page.locator('#spam', { hasText: 'ALL_TRUSTED' }).waitFor();
  assert.match(await page.textContent('#spam'), /-0\.9 of 5/);
});

test('lists web links to copy, and checks them only when asked', async () => {
  await openMail(0);
  await view('links');
  assert.deepEqual(await page.locator('#links .link').allTextContents(), ['https://acme.test/reset/abc?a=1&b=2']);
  await page.click('#links .copy');
  await page.waitForFunction(() => document.querySelector('#links .copy').textContent === 'Copied');
  assert.equal((await page.evaluate(() => window.paths)).some((p) => p.includes('part=links')), false);
  await page.click('#check-links');
  await page.locator('#links', { hasText: '404 Not Found' }).waitFor();
  assert.match(await page.textContent('#links'), /local, not checked/);
});

test('previews an image attachment and offers none for a pdf', async () => {
  await openMail(0);
  await view('files');
  assert.equal(await page.locator('#files button').count(), 1);
  await page.click('#files button');
  await page.waitForFunction(() => document.querySelector('#files img')?.naturalWidth === 1);
});

test('marks a mail unread again, and all of them read', async () => {
  await openMail(0);
  await page.waitForFunction(() => /2 mails, 1 unread/.test(document.querySelector('#count').textContent));
  await page.click('#unread');
  await page.waitForFunction(() => /2 unread/.test(document.querySelector('#count').textContent));
  assert.equal(await page.isVisible('#open'), false);
  await page.click('#read-all');
  await page.waitForFunction(() => !document.querySelector('.mail.unread'));
  assert.deepEqual(await posts(), [{ action: 'unread', ids: ['m2'] }, { action: 'read', ids: ['m2', 'm1'] }]);
});

test('deletes only after a yes, and only the mails that were listed', async () => {
  await page.click('#delete-all');
  assert.match(await page.textContent('#confirm'), /2 mails/);
  await page.click('#confirm-no');
  assert.deepEqual(await posts(), []);
  await page.click('#delete-all');
  await page.evaluate(() => { window.box.unshift(window.newMail); return refresh(); });
  await page.click('#confirm-yes');
  await page.waitForFunction(() => document.querySelectorAll('.mail').length === 1);
  assert.deepEqual(await posts(), [{ action: 'delete', ids: ['m2', 'm1'] }]);
});

test('deletes the open mail, not the one opened behind the question', async () => {
  await openMail(0);
  await page.click('#delete');
  await page.click('#confirm-yes');
  await page.waitForFunction(() => document.querySelectorAll('.mail').length === 1);
  assert.deepEqual(await posts(), [{ action: 'delete', ids: ['m2'] }]);
  assert.equal(await page.isVisible('#open'), false);
});

test('saves tags, and says so when Mailpit refuses a change', async () => {
  await openMail(0);
  assert.equal(await page.inputValue('#tags'), 'auth');
  await page.fill('#tags', 'auth, , billing ');
  await page.press('#tags', 'Enter');
  await page.waitForFunction(() => window.posts.length === 1);
  assert.deepEqual(await posts(), [{ action: 'tags', ids: ['m2'], tags: ['auth', 'billing'] }]);
  await page.evaluate(() => { window.refuse = 'Mailpit answered 400'; });
  await page.click('#unread');
  await page.locator('#error', { hasText: 'answered 400' }).waitFor();
});

test('new mail arrives without closing the open one or losing the keyboard', async () => {
  await openMail(0);
  await page.evaluate(() => { window.box.unshift(window.newMail); return refresh(); });
  assert.equal(await page.locator('.mail').count(), 3);
  assert.equal(await page.textContent('.mail[aria-current=true] .subject'), 'Reset your password');
  await page.keyboard.press('ArrowUp');
  await page.waitForFunction(() => document.querySelector('#subject').textContent === 'm3');
  assert.deepEqual(await page.evaluate(() => document.activeElement.dataset.id), 'm3');
});

test('a slow mail never replaces the one picked after it', async () => {
  await page.evaluate(() => { window.slow = 'm2'; });
  await page.click('.mail >> nth=0');
  await openMail(1);
  await page.evaluate(async () => { window.release(); await new Promise((r) => setTimeout(r, 20)); });
  assert.equal(await page.textContent('#subject'), 'm1');
});

test('explains an empty list, a stopped Mailpit and an error', async () => {
  for (const [state, text] of [[{ mails: [], total: 0, unread: 0, unmatched: 0 }, /No mail from acme\.test/], [{ mailpit: 'stopped' }, /not running/], [{ mailpit: 'missing' }, /not installed/], [{ error: 'Mailpit does not answer' }, /does not answer/]]) {
    await page.evaluate((s) => { window.state = s; return refresh(); }, state);
    assert.match(await page.textContent('#empty'), text);
    assert.equal(await page.isVisible('#layout'), false);
  }
  await page.evaluate(() => { window.state = null; return refresh(); });
  assert.equal(await page.isVisible('#layout'), true);
});

test('a notification opens its mail, once', async () => {
  await page.goto(url + '?open=m1');
  await page.waitForSelector('#open:not([hidden])');
  assert.equal(await page.textContent('#subject'), 'm1');
  assert.equal(await page.getAttribute('.mail >> nth=1', 'aria-current'), 'true');
  await openMail(0);
  await page.evaluate(() => refresh());
  assert.equal(await page.textContent('#subject'), 'Reset your password');
});

test('a notification for a mail deleted since says so and still lists the rest', async () => {
  await page.goto(url + '?open=gone');
  await page.waitForSelector('#error:not([hidden])');
  assert.match(await page.textContent('#error'), /gone/);
  assert.equal(await page.locator('.mail').count(), 2);
  assert.equal(await page.isVisible('#open'), false);
});

const posted = () => page.evaluate(() => window.posts);

test('opening the tab starts a stopped Mailpit, then opens the mail a link names', async () => {
  await page.goto(url + '?stopped&open=m1');
  await page.waitForSelector('#open:not([hidden])');
  assert.equal(await page.textContent('#subject'), 'm1');
  assert.deepEqual(await posted(), [{ action: 'start' }]);
});

test('a Mailpit stopped while the tab is open stays stopped until Start is pressed', async () => {
  await page.evaluate(() => { window.state = { mailpit: 'stopped' }; return refresh(); });
  await page.evaluate(() => refresh());
  assert.deepEqual(await posted(), []);
  await page.click('#empty button');
  await page.waitForSelector('.mail');
  assert.deepEqual(await posted(), [{ action: 'start' }]);
});

test('a start that fails says why, is not repeated, and can be tried again', async () => {
  await page.goto(url + '?stopped&refuse&open=m1');
  await page.waitForSelector('#empty button');
  await page.evaluate(() => refresh());
  assert.match(await page.textContent('#empty'), /did not start.*port 1025 is taken/);
  assert.equal(await page.isVisible('#error'), false);
  assert.equal((await posted()).length, 1);
  await page.evaluate(() => { window.refuse = ''; });
  await page.click('#empty button');
  await page.waitForSelector('.mail');
});
