// The open mail: its details and the views under its tabs. Views that cost
// Mailpit work are read the first time their tab is opened.
const tabs = [...document.querySelectorAll('[data-view]')];
const note = (text) => el('p', { className: 'note lerd-muted', textContent: text });
const cell = (textContent, className = '') => el('td', { textContent, className });
const percent = (n) => Math.round(n) + '%';
let mail = null;
let loaded = new Set();

// The frame's sandbox stops popups but not a link that loads in the frame
// itself, which would really request it, so every link is made to ask for one.
// Ctrl+click is the browser's own and opens a normal tab, cookies and all.
function withDeadLinks(html) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  for (const link of doc.querySelectorAll('a, area')) link.setAttribute('target', '_blank');
  return '<!doctype html><meta name="color-scheme" content="light">' + doc.documentElement.outerHTML;
}

// Laravel's mail layout renders a handful of package views around the app's
// own, which is the one to go and edit.
function ownViews(list) {
  const views = [...new Set(list.split(', '))];
  const own = views.filter((name) => !name.includes('::'));
  return el('span', { textContent: (own.length ? own : views.slice(0, 1)).join(', ') });
}

function renderDetails() {
  const tags = el('input', { id: 'tags', value: mail.tags.join(', '), placeholder: 'Add tags', title: 'Separate tags with commas, Enter saves' });
  tags.setAttribute('aria-label', 'Tags');
  const id = mail.id;
  tags.onchange = () => change('tags', [id], { tags: tags.value.split(',').map((t) => t.trim()).filter(Boolean) });
  const rows = [
    ['From', person(mail.from)], ['To', people(mail.to)], ['Cc', people(mail.cc)], ['Bcc', people(mail.bcc)],
    ['Reply-To', people(mail.replyTo)],
    ['Bounces to', mail.returnPath === mail.from.address ? '' : mail.returnPath],
    ['Date', new Date(mail.date).toLocaleString(lerd.context.lang)], ['Size', size(mail.size)], ['View', mail.view && ownViews(mail.view), mail.view], ['Tags', tags],
  ];
  $('details').replaceChildren(...rows.filter(([, value]) => value).map(([name, value, title = '']) =>
    el('div', {}, el('dt', { className: 'lerd-muted', textContent: name }), el('dd', { title }, value))));
}

function renderHeaders() {
  $('headers').replaceChildren(el('table', {}, el('tbody', {}, ...mail.headers.map(([name, value]) =>
    el('tr', {}, el('th', { textContent: name }), cell(value, 'lerd-mono'))))));
}

// The web links in the mail, each once. Its HTML is parsed, never run.
function linksInMail() {
  const found = mail.source
    ? [...new DOMParser().parseFromString(mail.source, 'text/html').querySelectorAll('a[href]')].map((a) => a.getAttribute('href').trim())
    : (mail.text.match(/https?:\/\/[^\s<>"]+/g) ?? []).map((l) => l.replace(/[.,;:!?)\]]+$/, ''));
  return [...new Set(found.filter((l) => /^https?:\/\//i.test(l)))];
}

const LINK_PILL = { ok: 'ok', bad: 'bad', local: '' };
function linkRow({ url, state, status }) {
  const button = el('button', { type: 'button', className: 'copy', textContent: 'Copy' });
  button.onclick = () => copy(url).then(() => (button.textContent = 'Copied'), () => (button.textContent = 'Select it to copy'));
  const pill = state ? [el('span', { className: `lerd-pill ${LINK_PILL[state]}`, textContent: state === 'local' ? 'local, not checked' : status })] : [];
  return el('div', { className: 'lerd-row' }, el('span', { className: 'link grow lerd-mono', textContent: url }), ...pill, button);
}

function renderLinks(links) {
  const button = el('button', { type: 'button', id: 'check-links', textContent: 'Check links' });
  const bar = el('div', { className: 'lerd-row' }, el('span', { className: 'grow lerd-muted', textContent: 'Ctrl+click a link in the mail, Cmd+click on a Mac, to open it in a new tab. Checking requests every link and image in the mail, which can use up a one-time link. Links to this machine are left alone.' }), button);
  const from = mail;
  button.onclick = async () => {
    button.disabled = true;
    button.textContent = 'Checking…';
    try {
      const out = await call({ id: from.id, part: 'links' });
      if (mail === from) renderLinks(out.links);
    } catch (e) {
      button.disabled = false;
      button.textContent = 'Check links';
      showError(e.message);
    }
  };
  $('links').replaceChildren(bar, ...links.map(linkRow));
}

const CAN_PREVIEW = /^(image\/|text\/|application\/json\b)/;
function renderFiles() {
  const preview = el('div', { className: 'preview', hidden: true });
  const from = mail;
  const show = async (file) => {
    preview.hidden = false;
    preview.textContent = 'Loading…';
    try {
      const { type, base64 } = await call({ id: from.id, part: 'file', file: file.part });
      preview.replaceChildren(type.startsWith('image/')
        ? el('img', { src: `data:${type};base64,${base64}`, alt: file.name })
        : el('pre', { className: 'lerd-mono', textContent: new TextDecoder().decode(Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))) }));
    } catch (e) {
      preview.textContent = e.message;
    }
  };
  $('files').replaceChildren(...mail.attachments.map((f) => el('div', { className: 'lerd-row' },
    el('span', { className: 'grow', textContent: f.name }), el('span', { className: 'lerd-muted', textContent: `${f.type}, ${size(f.size)}` }),
    ...(CAN_PREVIEW.test(f.type) ? [el('button', { type: 'button', textContent: 'Preview', onclick: () => show(f) })] : []))), preview);
}

function table(heads, rows) {
  return el('table', {}, el('thead', {}, el('tr', {}, ...heads.map(([textContent, className = '']) => el('th', { textContent, className })))), el('tbody', {}, ...rows));
}

// Views filled on first open, each from its own answer.
const LAZY = {
  raw(out) {
    $('raw').textContent = out.raw + (out.truncated ? '\n\n[cut here, the mail is longer]' : '');
  },
  check(out) {
    // Descriptions come with markup, of which only the text is wanted.
    const plain = (html) => new DOMParser().parseFromString(html, 'text/html').body.textContent;
    $('check').replaceChildren(
      note(`Across mail clients, what this mail uses is ${percent(out.supported)} supported, ${percent(out.partial)} partly and ${percent(out.unsupported)} not at all.`),
      out.warnings.length ? table([['Feature'], ['Used', 'num'], ['Partly', 'num'], ['Not supported', 'num']], out.warnings.map((w) => el('tr', {},
        el('td', {}, el('strong', { textContent: w.title }), ' ', el('span', { className: 'lerd-pill', textContent: w.category }), el('div', { className: 'lerd-muted', textContent: plain(w.description) })),
        cell(w.found, 'num'), cell(percent(w.partial), 'num'), cell(percent(w.unsupported), 'num')))) : '');
  },
  spam(out) {
    $('spam').replaceChildren(
      note(`SpamAssassin scores it ${out.score} of ${out.threshold}: ${out.spam ? 'it would be marked as spam.' : 'not spam.'}`),
      table([['Score', 'num'], ['Rule'], ['Why']], out.rules.map((r) => el('tr', {}, cell(r.score, 'num'), cell(r.name, 'lerd-mono'), cell(r.description)))));
  },
};

async function load(view) {
  if (!LAZY[view] || loaded.has(view)) return;
  loaded.add(view);
  const from = mail;
  $(view).textContent = 'Loading…';
  try {
    const out = await call({ id: from.id, part: view });
    if (mail === from) LAZY[view](out);
  } catch (e) {
    if (mail !== from) return;
    loaded.delete(view);
    $(view).replaceChildren(note(e.message));
  }
}

function showView(view) {
  for (const t of tabs) {
    t.setAttribute('aria-selected', t.dataset.view === view);
    $(t.dataset.view).hidden = t.dataset.view !== view;
  }
  $('width').hidden = view !== 'html';
  load(view);
}
for (const t of tabs) t.onclick = () => showView(t.dataset.view);
$('width').onchange = () => { $('frame').style.width = $('width').value ? $('width').value + 'px' : ''; };

function renderMail(opened) {
  mail = opened;
  loaded = new Set();
  const links = linksInMail();
  $('subject').textContent = $('subject').title = mail.subject || '(no subject)';
  $('frame').srcdoc = withDeadLinks(mail.html);
  $('source').textContent = mail.source;
  $('text').textContent = mail.text;
  renderDetails();
  renderHeaders();
  renderFiles();
  renderLinks(links.map((url) => ({ url })));
  const has = { html: mail.html, source: mail.source, text: mail.text || !mail.html, headers: true, raw: true, files: mail.attachments.length, links: links.length, check: mail.html, spam: mail.spam };
  for (const t of tabs) t.hidden = !has[t.dataset.view];
  showView(mail.html ? 'html' : 'text');
}
