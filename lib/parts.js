// What an open mail's other views show, read from Mailpit only when asked for.
const { getJSON, getBytes } = require('./mailpit');

const RAW_LIMIT = 512 * 1024;
const PREVIEW_LIMIT = 5 * 1024 * 1024;
// What a plugin page can show; it may not start a download, so the rest has none.
const PREVIEW = /^(image\/|text\/|application\/json\b)/;

async function raw(url, id) {
  const bytes = await getBytes(url, `/api/v1/message/${id}/raw`);
  return { raw: bytes.subarray(0, RAW_LIMIT).toString('utf8'), truncated: bytes.length > RAW_LIMIT };
}

async function check(url, id) {
  const score = (s) => ({ supported: s.Supported, partial: s.Partial, unsupported: s.Unsupported });
  const { Total, Warnings } = await getJSON(url, `/api/v1/message/${id}/html-check`);
  return {
    ...score(Total),
    warnings: (Warnings ?? []).map((w) => ({ title: w.Title, category: w.Category, description: w.Description, found: w.Score.Found, ...score(w.Score) })),
  };
}

// Mailpit answers 451 itself for an address on this machine or network, which
// is every .test site: the link was not tried, so it is not broken either.
function linkState({ URL: url, StatusCode: code, Status: status }) {
  if (code === 451 && /private/i.test(status)) return { url, state: 'local' };
  if (code >= 200 && code < 400) return { url, state: 'ok', status: String(code) };
  return { url, state: 'bad', status: code ? `${code} ${status}` : status };
}

async function links(url, id) {
  const { Links } = await getJSON(url, `/api/v1/message/${id}/link-check`);
  return { links: (Links ?? []).map(linkState) };
}

async function spam(url, id) {
  const out = await getJSON(url, `/api/v1/message/${id}/sa-check`);
  if (out.Error) throw new Error(`SpamAssassin: ${out.Error}`);
  return { spam: out.IsSpam, score: out.Score, threshold: out.Threshold, rules: (out.Rules ?? []).map((r) => ({ score: r.Score, name: r.Name, description: r.Description })) };
}

async function file(url, id, partId) {
  const { Attachments } = await getJSON(url, `/api/v1/message/${id}`);
  const part = (Attachments ?? []).find((a) => a.PartID === partId);
  if (!part) throw new Error('no such attachment');
  if (!PREVIEW.test(part.ContentType) || part.Size > PREVIEW_LIMIT) throw new Error(`no preview for ${part.FileName}`);
  return { type: part.ContentType, base64: (await getBytes(url, `/api/v1/message/${id}/part/${partId}`)).toString('base64') };
}

module.exports = { PARTS: { raw, check, links, spam, file } };
