# Site mail for Lerd

> See only the mail a [Lerd](https://lerd.sh) site sent, on its own tab in the
> dashboard. Read it, check its HTML and links, and get a notification that
> opens the mail itself.

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Lerd plugin](https://img.shields.io/badge/lerd-plugin-ff2d20)](https://plugins.lerd.sh)
[![Lerd 2.1+](https://img.shields.io/badge/lerd-2.1%2B-ff2d20)](https://lerd.sh)
[![Reddit](https://img.shields.io/badge/Reddit-r%2Flerd-ff2d20?logo=reddit)](https://reddit.com/r/lerd)
[![Discord](https://img.shields.io/badge/Discord-Join-5865F2?logo=discord&logoColor=white)](https://discord.gg/5JK54s7xCC)

![The Mail tab listing one site's mail, with an order confirmation open beside the list](docs/mail.png)

Every site on your machine sends to the same Mailpit, so finding one password reset means picking it out of every other project's mail. This plugin gives each site an inbox of its own: the mail it sent on the left, the one you are reading on the right. A worktree gets its own too, so a branch's mail stays apart from the main site's. New Laravel apps and WordPress need nothing set up, since the plugin works out the site from the mail itself.

## Install

```bash
lerd plugin install site-mail
```

## Use

Open a site in the dashboard and pick the **Mail** tab. If Mailpit is stopped, opening the tab starts it.

- **Find:** search whole mails, with Mailpit's filters such as `is:unread`, `from:ana` or `has:attachment`.
- **Read:** the HTML at full, tablet or phone width, its source, text, headers, the raw mail, attachments and links.
- **Check:** how well mail clients support the HTML it uses, whether its links answer, and its spam score when Lerd's `spamassassin` service runs.
- **Know:** a notification for each new mail names the site it came from, and clicking it opens that mail. It takes the place of Lerd's own, so you get one, not two.
- **Tidy:** mark read or unread, tag, and delete one mail or all the listed ones.
- **On a phone:** the list and the open mail take turns on the whole screen. Reaching the tab from another device needs `lerd remote-control on` and `lerd remote-control full-access on`.

The full instructions are on the plugin's **Documentation** tab in the dashboard.

![The HTML check, listing what the mail uses and how many mail clients support it](docs/check.png)

## What it adds to Lerd

A **Mail** tab on each site, one API endpoint, `mail`, that the tab calls, and the `mail_notification` job: once you allow its notifications, it announces each new mail instead of Lerd. The endpoint answers the dashboard on this machine, and one on another device only with remote full access on. No commands, MCP tools, services or frameworks.

## What it does

- Ties a mail to a site by the name the app greeted Mailpit with, which new Laravel apps take from `APP_URL`, then by the domain in its Message-ID, then by the sender's. The longest domain wins, so a worktree on `feat.acme.test` keeps its mail apart from `acme.test`.
- Counts the mail it could not tie to any site at the foot of the list. [DOCS.md](DOCS.md) says how to make an app name itself.
- Changes and deletes only the selected site's mail, whatever ids it is handed.
- Shows a mail in a sandboxed frame where its scripts never run and a plain click on a link goes nowhere, so a one-time link is not used up by accident.
- Sums up a burst of mail in one notification instead of sending dozens.

## What it reads, changes and sends

It reads the site and service lists from Lerd's API, and the mail in Lerd's Mailpit, which it starts when you open the tab and it is stopped. In Mailpit it marks a mail read when you open it, and marks, tags or deletes mail when you do so in the tab. It never touches a site's files or `.env`. It keeps the name each mail's sender greeted Mailpit with, and which mails it announced, in the plugin's data folder until the mail is gone.

The plugin sends nothing anywhere by itself. A mail you open loads the images and styles it links to, as it would in Mailpit. **Check links** has Mailpit request every link and image in that mail, and runs only when you press it.

## Requirements

- Lerd 2.1 or newer with Mailpit, and Node, which Lerd installs

## Development

```bash
npm install
npm test
lerd plugin install .
```

The tests run the endpoint and the notifications against stand-ins for Lerd's API and Mailpit, and the tab in a real browser, so they need neither.

## License

MIT
