// Which site a mail in Mailpit came from. Every site shares one Mailpit, so the
// mail itself has to say: Laravel greets the SMTP server with the host of its
// APP_URL, and mail() senders such as WordPress put the site's domain in the
// Message-ID or the sender address.

// The host the sender greeted Mailpit with. Mailpit adds its Received line on
// top, so the first one is ours even on a mail that was relayed before.
function greetingHost(headers) {
  return headers.Received?.[0]?.match(/^from (\S+) /)?.[1] ?? '';
}

// The instances a site runs as, each on domains of its own, which a worktree
// serves under its branch.
const instancesOf = (s, key, label = '') => (s.instances ?? []).map((i) => ({
  key: `${key}:${i.name}`, domain: label + i.domain, domains: (i.domains ?? [i.domain]).map((d) => label + d),
}));

// Every site, worktree and instance lerd lists, with the domains that name it.
function checkouts(sites) {
  return sites.flatMap((s) => [
    { key: s.name, domain: s.domain, domains: s.domains?.length ? s.domains : [s.domain] },
    ...instancesOf(s, s.name),
    ...(s.worktrees ?? []).flatMap((w) => [
      { key: `${s.name}@${w.branch}`, domain: w.domain, domains: [w.domain] },
      ...(w.instances_left_out ? [] : instancesOf(s, `${s.name}@${w.branch}`, `${w.branch}.`)),
    ]),
  ]);
}

// The checkout a host belongs to. The longest domain wins, so a worktree on
// feat.acme.test keeps its mail while tenant.acme.test still counts as acme's.
function checkoutOfHost(all, host) {
  const name = host.toLowerCase();
  let best = { key: null, length: 0 };
  for (const { key, domains } of all) {
    for (const d of domains.filter(Boolean).map((x) => x.toLowerCase())) {
      if ((name === d || name.endsWith('.' + d)) && d.length > best.length) best = { key, length: d.length };
    }
  }
  return best.key;
}

const hostOf = (address) => String(address ?? '').split('@').pop();

// The greeting comes first: a sender address can be on any domain.
function ownerOf(all, greeting, mail) {
  for (const host of [greeting, hostOf(mail.MessageID), hostOf(mail.From?.Address)]) {
    const key = checkoutOfHost(all, host);
    if (key) return key;
  }
  return null;
}

module.exports = { greetingHost, checkouts, ownerOf };
