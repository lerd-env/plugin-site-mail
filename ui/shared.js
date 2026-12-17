// What the list and the open mail both use. Everything from a mail goes in as
// text, never as markup.
const $ = (id) => document.getElementById(id);

function el(tag, props = {}, ...children) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
}

async function call(params = {}, body) {
  const { site, branch, instance } = lerd.context;
  const query = new URLSearchParams({ site, ...(branch && { branch }), ...(instance && { instance }), ...params });
  const out = JSON.parse(await lerd.api('mail?' + query, body && { method: 'POST', body }));
  if (out.error) throw new Error(out.error);
  return out;
}

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const person = (a) => (a.name ? `${a.name} <${a.address}>` : a.address);
const people = (list) => list.map(person).join(', ');
const size = (bytes) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 ** 2 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1024 ** 2).toFixed(1)} MB`);

// A plugin page may not reach the clipboard API, so fall back to a selection.
// The policy is asked first, since a blocked call logs an error even if caught.
async function copy(text) {
  try {
    const policy = document.permissionsPolicy || document.featurePolicy;
    if (policy && !policy.allowsFeature('clipboard-write')) throw new Error('blocked');
    await navigator.clipboard.writeText(text);
  } catch {
    const field = el('textarea', { value: text, readOnly: true });
    field.style.cssText = 'position:fixed;opacity:0';
    document.body.append(field);
    field.select();
    const done = document.execCommand('copy');
    field.remove();
    if (!done) throw new Error('copy refused');
  }
}
