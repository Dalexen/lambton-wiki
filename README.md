# Lambton Wiki

**Wiki** (codename Lambton) keeps Wikipedia on your own server, so every
device at home can search and read it, with or without the internet. It can
also download anything else in the [Kiwix](https://kiwix.org) library:
Wikipedia in other languages, Wiktionary, Wikivoyage, Project Gutenberg,
Stack Exchange, iFixit and more.

- **Download Wikipedia once**: pick the size that suits your disk, from the 100 most-read articles (350 MB) to all of English Wikipedia with pictures (about 120 GB).
- **Search** every article, with title suggestions as you type, and **read** in the browser.
- **Random article**, main page, and links between articles all work offline.
- **Big downloads are safe**: they resume after a restart or a dropped connection, try other mirrors, and each finished file is checked against the checksum Kiwix publishes.
- **Bring your own files**: any `.zim` file copied into the library folder appears by itself.
- **Sign in with WebMail**: everyone uses their WebMail account; the administrator (user name `admin`, with the WebMail admin password) downloads and deletes books. Without WebMail, Wiki has its own admin password.
- A classic late-2000s look (the "Classic Live" theme shared with [Pemberley WebMail](https://github.com/Dalexen/pemberley-webmail), [Netherfield NetBoot](https://github.com/Dalexen/netherfield-netboot), [Rosings Arcade](https://github.com/Dalexen/rosings-arcade) and [Longbourn Podcasts](https://github.com/Dalexen/longbourn-podcasts)).
- Plain Node.js with no npm packages; every line is commented.

Articles are read by **kiwix-serve**, the Kiwix project's own open-source
reader, which Wiki downloads (and checks) on its first start and runs
inside the app.


## What's new in 1.3.0

- **Updates itself**: an Updates page for administrators checks GitHub for new releases, installs one with a click, and can install them by itself at night (3–5 a.m.).
- **Remember this computer**: a box on the sign-in page keeps you signed in on that device for 30 days.

## Install with Docker Compose

```bash
git clone https://github.com/Dalexen/lambton-wiki.git
cd lambton-wiki
docker compose up -d
```

Open `http://<server>:8090`, set the admin password, and pick a Wikipedia to
download. Books are saved in `./library`.

## Install on ZimaOS or CasaOS

App Store › Custom install › **Import**, paste [zimaos/compose.yaml](zimaos/compose.yaml), Install.
Books are saved in `/DATA/Media/Wiki`. Set `WEBMAIL_URL` to your WebMail's
address to sign in with WebMail accounts (or leave it empty).

## Which Wikipedia?

| Choice | Size (English) | What's in it |
| --- | --- | --- |
| 100 most-read articles | 0.35 GB | A sample, to try it out. |
| Best-known articles, introductions only | 0.3 GB | About 50,000 articles, first section only. |
| Best-known articles, no pictures | 2.7 GB | About 50,000 articles in full. |
| Best-known articles, with pictures | 7 GB | The same with pictures. |
| All of Wikipedia, introductions only | 14 GB | Every article's first section. |
| All of Wikipedia, no pictures | 53 GB | Every article in full, no pictures. |
| All of Wikipedia, with pictures | 127 GB | Everything. |

Sizes change as Kiwix publishes new editions (about every few months). To
update, download the new edition, then delete the old one under **My books**.

## Who can use it

Everyone needs to sign in. And it **only answers home-network and VPN
addresses** (192.168.x.x, 10.x.x.x, 172.16–31.x.x, and Tailscale's
100.64–127.x.x). To read away from home, use a VPN such as
[Tailscale](https://tailscale.com/). Don't forward port 8090 from your router.

## Home accounts

With the [Accounts](https://github.com/Dalexen/gracechurch-accounts) app, set `ACCOUNTS_URL` to its
address (for example `http://192.168.1.20:8094`) and press **Allow** next to Wiki on
Accounts' Apps page. People then sign in with their home account, and Accounts decides who
may use Wiki and who is an administrator here. Wiki keeps a scrambled copy of the list, so
sign-ins keep working while Accounts is off. Without `ACCOUNTS_URL`, Wiki works as
described above.

## Settings

In the app (**Settings**, administrator only): which language the library
starts with, and whether articles may run their own scripts (off by default:
safer, and Wikipedia reads fine without).

As environment variables, all optional:

| Variable | Default | What it does |
| --- | --- | --- |
| `WEB_PORT` | `8090` | Port for the pages. |
| `DATA_DIR` | `/data` | Settings, the installed reader and its book list. |
| `LIBRARY_DIR` | `/library` | Where books (`.zim` files) are saved. |
| `LIBRARY_HINT` | (none) | The same folder as people see it on the server (shown on the pages). |
| `ACCOUNTS_URL` | (none) | The Accounts app's address, to sign in with home accounts (checked before `WEBMAIL_URL`). |
| `WEBMAIL_URL` | (none) | WebMail's address, to sign in with WebMail accounts. |
| `ALLOW_PUBLIC` | `false` | `true` answers any address. |
| `KIWIX_PORT` | `8091` | The reader's private port inside the container. |
| `KIWIX_VERSION` | `3.8.2` | Which kiwix-tools release to install. |
| `CATALOG_URL` | Kiwix's library | Where the list of downloadable books comes from. |

## Documentation

- [docs/how-it-works.md](docs/how-it-works.md): the reader, the library, downloads, search and signing in.
- [docs/files.md](docs/files.md): a guide to every file.

## The other home apps

**On its own.** Without `ACCOUNTS_URL` or `WEBMAIL_URL`, Wiki needs
nothing else: the first visit shows a welcome screen that says what it
does, and offers two ways to start: choose a password for its
administrator (then a short list of where to start), or type the address of
your Accounts app to sign in with home accounts.

**With Accounts.** People added in Accounts with a one-time password choose
their own password right on Wiki's sign-in page, at their first sign-in.

Wiki shares the "Classic Live" look and the home accounts with [Pemberley WebMail](https://github.com/Dalexen/pemberley-webmail), [Gracechurch Accounts](https://github.com/Dalexen/gracechurch-accounts), [Netherfield NetBoot](https://github.com/Dalexen/netherfield-netboot), [Rosings Arcade](https://github.com/Dalexen/rosings-arcade), [Longbourn Podcasts](https://github.com/Dalexen/longbourn-podcasts), [Meryton Network](https://github.com/Dalexen/meryton-network), [Hunsford Backups](https://github.com/Dalexen/hunsford-backups) and [Kympton Virtual Machines](https://github.com/Dalexen/kympton-vms).
Your own apps can sign people in with the same accounts through the
[Accounts API](https://github.com/Dalexen/gracechurch-accounts-api).

## License

MIT, see [LICENSE](LICENSE). Wikipedia's text is available under
[CC BY-SA](https://creativecommons.org/licenses/by-sa/4.0/); other books
carry their own licences. Kiwix and kiwix-tools are GPL-3.0 software by the
Kiwix project, downloaded from Kiwix's own servers.
