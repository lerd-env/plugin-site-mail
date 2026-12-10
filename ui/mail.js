// The list: what the site sent, searching it, and changing it.
const EVERY = 5_000;
const { site, domain, lang } = lerd.context;
let mails = [];
let picked = null;
let shown = '';
let asked = 0;
let answered = false;

function when(date) {
  const d = new Date(date);
  const today = d.toDateString() === new Date().toDateString();
  return d.toLocaleString(lang, today ? { timeStyle: 'short' } : { dateStyle: 'medium' });
}

function showEmpty(title, hint, ...more) {
  $('empty').replaceChildren(el('strong', { textContent: title }), hint, ...more);
  $('empty').hidden = false;
  $('layout').hidden = true;
}

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

function mailRow(m) {
  const files = m.attachments ? [el('span', { className: 'files lerd-pill', textContent: count(m.attachments, 'file') })] : [];
  const button = el('button', { type: 'button', className: m.read ? 'mail' : 'mail unread', onclick: () => open(m.id) },
    el('div', { className: 'line' }, el('span', { className: 'subject grow', textContent: m.subject || '(no subject)' }), el('span', { className: 'lerd-muted', textContent: when(m.date) })),
    el('div', { className: 'line' }, el('span', { className: 'grow', textContent: 'To ' + people(m.to) }), ...m.tags.map((t) => el('span', { className: 'lerd-pill accent', textContent: t })), ...files),
    el('div', { className: 'grow lerd-muted', textContent: m.snippet }));
  button.dataset.id = m.id;
  return button;
}

const rowOf = (id) => [...$('list').children].find((b) => b.dataset.id === id);

function markPicked() {
  for (const b of $('list').children) b.setAttribute('aria-current', b.dataset.id === picked);
}

function renderList() {
  const focused = $('list').contains(document.activeElement) && document.activeElement.dataset.id;
  $('list').replaceChildren(...(mails.length ? mails.map(mailRow) : [el('div', { className: 'lerd-empty', textContent: 'No mail matches this search.' })]));
  markPicked();
  if (focused) rowOf(focused)?.focus();
}

const startButton = () => el('div', { className: 'start' }, el('button', { type: 'button', textContent: 'Start Mailpit', onclick: startMailpit }));

async function startMailpit() {
  showEmpty('Starting Mailpit…', '');
  try {
    await call({}, { action: 'start' });
  } catch (e) {
    return showEmpty('Mailpit did not start', e.message, startButton());
  }
  shown = '';
  await refresh();
}

// Opening the tab starts Mailpit, as opening its page in lerd does. One stopped
// while the tab is open was stopped on purpose, so that waits for the button.
function stopped(opening) {
  closeMail();
  if (opening && !document.hidden) return startMailpit();
  showEmpty('Mailpit is not running', 'Start it to see this site\'s mail.', startButton());
}

function render(out) {
  const opening = !answered;
  answered = true;
  if (out.mailpit === 'missing') return showEmpty('Mailpit is not installed', 'Add it from the Services page to catch the mail your sites send.');
  if (out.mailpit === 'stopped') return stopped(opening);
  mails = out.mails;
  if (!out.total) {
    closeMail();
    return showEmpty(`No mail from ${domain || site} yet`, out.unmatched ? `${count(out.unmatched, 'mail')} in Mailpit could not be tied to any site. The plugin's Documentation tab says how to fix that.` : 'Mail this site sends shows up here.');
  }
  $('empty').hidden = true;
  $('layout').hidden = false;
  $('count').textContent = (mails.length < out.total ? `${mails.length} of ` : '') + `${count(out.total, 'mail')}, ${out.unread} unread`;
  $('read-all').disabled = mails.every((m) => m.read);
  $('delete-all').disabled = !mails.length;
  $('unmatched').hidden = !out.unmatched;
  $('unmatched').textContent = `${count(out.unmatched, 'mail')} in Mailpit could not be tied to any site`;
  renderList();
}

async function refresh() {
  const mine = ++asked;
  const q = $('search').value.trim();
  try {
    const out = await call(q ? { q } : {});
    if (mine !== asked) return; // a newer search is on its way
    const text = JSON.stringify(out);
    if (text === shown) return;
    shown = text;
    await render(out);
  } catch (e) {
    if (mine !== asked) return;
    shown = '';
    showEmpty('Could not read the mail', e.message);
  }
}

function closeMail() {
  picked = null;
  $('open').hidden = true;
  $('hint').hidden = false;
  $('layout').classList.remove('reading');
  markPicked();
}

async function open(id) {
  picked = id;
  markPicked();
  showError('');
  try {
    const out = await call({ id });
    if (picked !== id) return; // another mail was picked meanwhile
    if (!out.mail) throw new Error(`Mailpit is ${out.mailpit}`);
    $('hint').hidden = true;
    $('open').hidden = false;
    $('layout').classList.add('reading');
    renderMail(out.mail);
    await refresh(); // opening it marked it read
  } catch (e) {
    if (picked !== id) return;
    closeMail();
    showError(e.message);
  }
}

async function change(action, ids, more = {}) {
  showError('');
  try {
    await call({}, { action, ids, ...more });
    if (ids.includes(picked) && (action === 'delete' || action === 'unread')) closeMail();
  } catch (e) {
    showError(e.message);
  }
  await refresh();
}

// The ids are taken before asking, so mail that arrives meanwhile is kept.
function askDelete(ids) {
  $('confirm-title').textContent = `Delete ${count(ids.length, 'mail')}?`;
  $('confirm-yes').onclick = () => {
    $('confirm').close();
    change('delete', ids);
  };
  $('confirm').showModal();
}

$('confirm-no').onclick = () => $('confirm').close();
$('back').onclick = closeMail;
$('unread').onclick = () => change('unread', [picked]);
$('delete').onclick = () => askDelete([picked]);
$('read-all').onclick = () => change('read', mails.map((m) => m.id));
$('delete-all').onclick = () => askDelete(mails.map((m) => m.id));

let typing;
$('search').oninput = () => {
  clearTimeout(typing);
  typing = setTimeout(refresh, 250);
};

$('list').onkeydown = (e) => {
  const step = { ArrowUp: 'previousElementSibling', ArrowDown: 'nextElementSibling' }[e.key];
  const next = step && document.activeElement[step];
  if (!next) return;
  e.preventDefault();
  next.focus();
  open(next.dataset.id);
};

document.addEventListener('visibilitychange', () => document.hidden || refresh());
setInterval(() => document.hidden || refresh(), EVERY);
refresh().then(() => {
  // A notification's link names the mail it is about.
  if (!lerd.context.open || picked || $('layout').hidden) return;
  rowOf(lerd.context.open)?.scrollIntoView({ block: 'center' });
  open(lerd.context.open);
});
