# Site mail

![The Mail tab](docs/mail.png)

Every site on your machine sends to the same Mailpit. This plugin adds a **Mail** tab to each site that lists only the mail that site sent, newest first. A worktree's tab lists the worktree's own mail, and with an instance picked the tab lists that instance's.

Opening the tab starts Mailpit when it is stopped. If you stop it while the tab is open it stays stopped, and the tab shows a **Start Mailpit** button.

The list updates every 5 seconds while the tab is on screen. Use the up and down arrows to move through it.

## Finding mail

**Search mail** searches whole mails, and takes Mailpit's own filters, such as `from:ana`, `subject:invoice`, `is:unread`, `has:attachment` or `tag:billing`. It only ever finds this site's mail.

## Reading a mail

The top shows who it is from and to, when it was sent, its size and its tags, plus Cc, Bcc, Reply-To and the bounce address when it has them. **View** is the Laravel view it was rendered from, which Lerd adds while its debug bridge is on; hover it for the package views around it.

- **HTML**, at full, tablet or phone width, **Source** and **Text**.
- **Headers** and **Raw**, the mail as it was received, up to 512 KB.
- **Attachments**, with a preview for images and text up to 5 MB. A plugin's page may not start a download, so open the mail in Mailpit to save a file.
- **Links**, each with a Copy button. To open one, Ctrl+click it in the mail itself, or Cmd+click on a Mac: a plain click does nothing, because a plugin's page may only open a tab without your cookies, where a login or a reset would fail. **Check links** requests every link and image in the mail to see if it answers, which can use up a one-time link. Links to this machine, such as your `.test` sites, are not tried.
- **HTML check**, how well mail clients support the HTML and CSS it uses.
- **Spam**, its SpamAssassin score, once Lerd's `spamassassin` service is installed and running.

## Changing mail

Everything here changes Mailpit itself, for this site's mail only. Opening a mail marks it read, and **Mark unread** undoes that. Type tags separated by commas and press Enter to save them. **Delete** removes the open mail. **Read all** and **Delete all** act on the mails in the list, so on the matches while a search is on. Deleting asks first and cannot be undone.

## Notifications

The plugin tells you when a mail arrives, naming the site that sent it. Clicking the notification opens the mail in the **Mail** tab of that site, worktree or instance; one that counts several mails opens the list. Mail from no site the plugin can name opens in Mailpit instead.

Lerd asks whether to allow them when you install the plugin, and the plugin's card has a switch for later. Once allowed, they take the place of Lerd's own mail notifications, so each mail is announced once. Switch them off, or remove the plugin, and Lerd announces mail itself again.

Mails sent within the same second are announced about a second later, and more than three of them as one notification with a count. Lerd shows at most ten notifications a minute from a plugin; the list always has every mail.

## How a mail is tied to a site

The plugin looks for one of the site's domains, or a subdomain of one, in three places and takes the first that fits:

1. The name the app greeted Mailpit with. A Laravel app whose `config/mail.php` sets `local_domain` from `APP_URL`, as new apps do, sends its own domain here.
2. The domain in the mail's Message-ID.
3. The domain of the sender's address.

## When mail is missing

The foot of the list says how many mails in Mailpit could not be tied to any site. To make a site name itself, do one of these:

- **Any app:** send from an address on the site's domain, such as `hello@myapp.test`.
- **Laravel:** check that `APP_URL` is the site's address. If `config/mail.php` has `'local_domain' => env('MAIL_EHLO_DOMAIN')`, set `MAIL_EHLO_DOMAIN=myapp.test` in `.env`.
- **Symfony:** add the domain to the mailer's address: `MAILER_DSN=smtp://lerd-mailpit:1025?local_domain=myapp.test`.

Only mail sent after the change is affected.

## Known limits

- Releasing a mail to a real inbox and Mailpit's screenshots are not here; use Mailpit for those.
- It looks at the newest 500 mails, which is as many as Mailpit keeps by default.
- From a phone or another computer the tab follows the same rule as Lerd's own Mailpit page: the dashboard has to be shared with `lerd remote-control on`, and `lerd remote-control full-access on` lets it read and change mail.
