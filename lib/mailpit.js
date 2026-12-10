const fs = require('node:fs');
const path = require('node:path');
const { greetingHost, ownerOf } = require('./match');

const WEB_PORT = 8025;
// Mailpit keeps 500 mails unless told otherwise.
const LIMIT = 500;
const AT_ONCE = 20;
const READY_WITHIN = 15_000;

// Where Mailpit's API answers on this machine, which is not always 8025: lerd
// moves a port that was taken, and leaves `published` out when it did not.
function findMailpit(services) {
  const service = services.find((s) => s.preset === 'mailpit' || s.name === 'mailpit');
  if (!service) return { state: 'missing' };
  if (service.status !== 'active') return { state: 'stopped', name: service.name };
  const port = service.secondary_ports?.find((p) => p.container === WEB_PORT);
  return { state: 'active', url: `http://127.0.0.1:${port?.published || port?.default || WEB_PORT}` };
}

async function request(url, path, init) {
  let res;
  try {
    res = await fetch(url + path, init);
  } catch {
    throw new Error(`Mailpit does not answer on ${url}`);
  }
  if (!res.ok) throw new Error(`Mailpit answered ${res.status} for ${path}: ${(await res.text()).slice(0, 200)}`);
  return res;
}
const getJSON = async (url, path) => (await request(url, path)).json();
const getBytes = async (url, path) => Buffer.from(await (await request(url, path)).arrayBuffer());

// Lerd calls the container active a moment before Mailpit answers in it.
async function untilReady(url) {
  const end = Date.now() + READY_WITHIN;
  for (;;) {
    try {
      return await getJSON(url, '/api/v1/webui');
    } catch (e) {
      if (Date.now() > end) throw e;
      await new Promise((r) => setTimeout(r, 200));
    }
  }
}

const listMails = async (url) => (await getJSON(url, `/api/v1/messages?limit=${LIMIT}`)).messages ?? [];

// The ids Mailpit's own search finds, which reads whole mails and knows filters
// such as from:, is:unread and has:attachment.
async function searchIds(url, query) {
  const found = await getJSON(url, `/api/v1/search?${new URLSearchParams({ query, limit: LIMIT })}`);
  return new Set((found.messages ?? []).map((m) => m.ID));
}

function readHosts(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return {}; // none yet, or damaged: every host can be read again
  }
}

// The greeting of each mail by id. Mailpit cannot search it and only gives it
// out one mail at a time, so it is remembered for as long as the mail exists.
async function greetings(url, mails, dataDir) {
  const file = path.join(dataDir, 'hosts.json');
  const known = readHosts(file);
  const hosts = Object.fromEntries(mails.filter((m) => m.ID in known).map((m) => [m.ID, known[m.ID]]));
  const unread = mails.filter((m) => !(m.ID in hosts));
  for (let i = 0; i < unread.length; i += AT_ONCE) {
    await Promise.all(unread.slice(i, i + AT_ONCE).map(async ({ ID }) => {
      hosts[ID] = greetingHost(await getJSON(url, `/api/v1/message/${ID}/headers`));
    }));
  }
  if (unread.length || Object.keys(known).length !== mails.length) {
    // Two dashboards can ask at once, so the file is swapped in whole.
    const tmp = `${file}.${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(hosts));
    fs.renameSync(tmp, file);
  }
  return hosts;
}

// Every mail in Mailpit, newest first, each with the key of the checkout that
// sent it, or null.
async function ownedMails(url, all, dataDir) {
  const mails = await listMails(url);
  const hosts = await greetings(url, mails, dataDir);
  return mails.map((mail) => ({ mail, owner: ownerOf(all, hosts[mail.ID], mail) }));
}

// A mail with the images it carries put in place of their cid: links, which
// only a mail client can follow. Mailpit marks it read, as opening it there does.
async function openMail(url, id) {
  const [mail, headers, webui] = await Promise.all([
    getJSON(url, `/api/v1/message/${id}`),
    getJSON(url, `/api/v1/message/${id}/headers`),
    getJSON(url, '/api/v1/webui'),
  ]);
  let html = mail.HTML ?? '';
  for (const part of mail.Inline ?? []) {
    if (!part.ContentID || !html.includes('cid:' + part.ContentID)) continue;
    const bytes = await getBytes(url, `/api/v1/message/${id}/part/${part.PartID}`);
    html = html.replaceAll('cid:' + part.ContentID, `data:${part.ContentType};base64,${bytes.toString('base64')}`);
  }
  return { mail, html, headers, spam: Boolean(webui.SpamAssassin) };
}

// Mailpit takes an empty list of ids as every mail of every site, so nothing
// that changes mail gets past here without at least one.
async function changeMails(url, { action, ids, tags }) {
  if (!ids.length) throw new Error('none of those mails are on this site any more');
  const send = (method, path, body) => request(url, path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ IDs: ids, ...body }) });
  if (action === 'delete') return send('DELETE', '/api/v1/messages');
  if (action === 'read' || action === 'unread') return send('PUT', '/api/v1/messages', { Read: action === 'read' });
  if (action === 'tags' && Array.isArray(tags)) return send('PUT', '/api/v1/tags', { Tags: tags.map(String) });
  throw new Error(`unknown action ${action}`);
}

module.exports = { findMailpit, untilReady, ownedMails, searchIds, openMail, changeMails, getJSON, getBytes };
