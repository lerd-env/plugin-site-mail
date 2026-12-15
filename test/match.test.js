const test = require('node:test');
const assert = require('node:assert');
const { greetingHost, ownerOf, checkouts } = require('../lib/match');

const SITES = [
  { name: 'acme', domain: 'acme.test', domains: ['acme.test', 'shop.test'], worktrees: [{ branch: 'feat', domain: 'feat.acme.test' }], instances: [{ name: 'eu', domain: 'eu.acme.test' }, { name: 'us', domain: 'america.test', domains: ['america.test', 'usa.test'] }] },
  { name: 'demo', domain: 'demo.test', domains: ['demo.test'] },
];
const ALL = checkouts(SITES);
const mail = (from, messageId = 'x@example.com') => ({ From: { Address: from }, MessageID: messageId });
const owner = (host, m = mail('hello@example.com')) => ownerOf(ALL, host, m);

test('reads the host a sender greeted Mailpit with', () => {
  const received = ['from feat.acme.test (lerd-php84-fpm. [10.89.0.10]) by e04253fa3357 (Mailpit) with SMTP for <a@example.com>; Wed, 9 Dec 2026 21:11:11 +0000 (UTC)'];
  assert.equal(greetingHost({ Received: received }), 'feat.acme.test');
});

test('the newest Received line wins when a mail was relayed', () => {
  assert.equal(greetingHost({ Received: ['from acme.test (x) by mailpit', 'from demo.test (y) by relay'] }), 'acme.test');
});

test('a mail with no usable Received header has no host', () => {
  assert.equal(greetingHost({}), '');
  assert.equal(greetingHost({ Received: ['garbage'] }), '');
});

test('a site gets its mail and not another site\'s', () => {
  assert.equal(owner('acme.test'), 'acme');
  assert.equal(owner('demo.test'), 'demo');
});

test('every domain of a site counts, and case does not', () => {
  assert.equal(owner('shop.test'), 'acme');
  assert.equal(owner('ACME.test'), 'acme');
});

test('a worktree keeps its own mail, while other subdomains are the site\'s', () => {
  assert.equal(owner('feat.acme.test'), 'acme@feat');
  assert.equal(owner('tenant.acme.test'), 'acme');
});

test('an instance keeps its own mail, on a worktree and on each of its domains', () => {
  assert.equal(owner('eu.acme.test'), 'acme:eu');
  assert.equal(owner('usa.test'), 'acme:us');
  assert.equal(owner('feat.eu.acme.test'), 'acme@feat:eu');
  assert.equal(owner('feat.america.test'), 'acme@feat:us');
});

test('a domain that only ends the same is not a match', () => {
  assert.equal(owner('notacme.test'), null);
});

test('mail() names the container, so the Message-ID or sender decides', () => {
  assert.equal(owner('fedora.local', mail('', 'abc@demo.test')), 'demo');
  assert.equal(owner('fedora.local', mail('wordpress@demo.test')), 'demo');
});

test('the greeting outranks a sender address on another site\'s domain', () => {
  assert.equal(owner('acme.test', mail('hello@demo.test')), 'acme');
});

test('a mail that names no site belongs to none', () => {
  assert.equal(owner('[127.0.0.1]'), null);
  assert.equal(ownerOf(ALL, '', { From: null, MessageID: '' }), null);
});
