# How Lambton Wiki works

## Books are .zim files

Kiwix publishes Wikipedia (and much else) as **.zim** files: one file per
book, holding every article, picture and a full-text search index,
compressed. Wiki keeps them in the library folder (`/library` in the
container, `/DATA/Media/Wiki` on ZimaOS). Nothing else is needed to read
them: no database, no internet.

## The reader

Wiki doesn't open .zim files itself. On its first start it downloads
**kiwix-tools** from `download.kiwix.org` (the "musl" build, which runs on
the container's Alpine Linux), checks its MD5 checksum against the one
Kiwix publishes, and unpacks it into `/data/kiwix/<version>/`
(`lib/kiwix.js`).

Then, whenever the set of books changes, it:

1. rebuilds Kiwix's book list, `/data/library.xml`, with `kiwix-manage add`
   for each .zim file (a damaged file is skipped, not fatal);
2. (re)starts `kiwix-serve --library /data/library.xml` on `127.0.0.1:8091`
   with `--urlRootLocation /k`, so all its addresses start with `/k/`;
3. reads the book list back from kiwix-serve's own catalogue
   (`/k/catalog/v2/entries`).

Port 8091 is only reachable inside the container. Wiki passes `/k/...`
requests through to it (`kiwix.proxy`) **after** checking the sign-in, so
articles are as private as the rest of the app. It passes only GET and HEAD,
drops the browser's cookies, and adds headers so articles:

- can only be shown inside Wiki's own pages (`frame-ancestors 'self'`);
- can't run their own scripts, unless the administrator allows it in
  Settings (a `Content-Security-Policy: sandbox` without `allow-scripts`).

If kiwix-serve stops by itself, it's started again after five seconds.
Every five minutes Wiki also checks whether .zim files were copied into or
removed from the library folder by hand, and reloads if so.

## Reading

`/read/<book>/<article>` shows Wiki's header and toolbar with the article
below it in a frame, loaded from `/k/content/<book>/<article>`. Links between
articles stay in the frame; `app.js` keeps the address bar and tab title in
step with the article shown (so you can bookmark or share it) and makes
links to other websites open in a new tab.

**Random** asks kiwix-serve for `/k/random?content=<book>` and follows where
it points.

## Search

- **Suggestions** while typing come from kiwix-serve's title index
  (`/k/suggest?content=<book>&term=…`; suggest names the book `content`,
  unlike search). Picking one opens it directly.
- **Search** uses the book's full-text index (`/k/search?books.name=…&pattern=…&format=xml`),
  25 results a page, each with a snippet. The snippet's HTML is reduced to
  its bold words before it's shown.
- Wikipedia's behind-the-scenes pages (`Category:`, `Template:`, `Portal:`…)
  come after real articles, in both. kiwix-serve ranks them alongside
  articles, so Wiki fetches the first 140 results in one go, puts articles
  first and pages through them itself (kept for two minutes); results past
  140 come straight from kiwix-serve.

With several books, a menu beside the search box picks which one to search.

## The Kiwix library

**Kiwix library** browses Kiwix's online catalogue,
`library.kiwix.org/catalog/v2/entries` (OPDS: an Atom XML feed), filtered by
words, language and kind (`lib/catalog.js`). Answers are cached for an hour.
Pictures of books are fetched through Wiki (the pages only load from Wiki
itself) and kept in memory.

The home page, with no books yet, lists the Wikipedia editions for your
language, smallest first:

| Name | Meaning |
| --- | --- |
| `wikipedia_<lang>_100` | The 100 most-read articles. |
| `wikipedia_<lang>_top` | The best-known articles (about 50,000). |
| `wikipedia_<lang>_top1m` | The million most-read. |
| `wikipedia_<lang>_all` | Everything. |

each as **mini** (each article's introduction only), **nopic** (full text,
no pictures) or **maxi** (everything).

## Downloads

`lib/downloads.js` downloads one book at a time:

1. The catalogue entry points to a **Metalink** (`.meta4`): the file's size,
   its SHA-256 checksum and a list of mirrors in order of preference.
2. Before starting, Wiki checks there's room (the book's size plus 1 GB).
3. The file is written as `.<name>.zim.part` in the library folder. If the
   download stops (pause, restart, dropped connection, a mirror failing),
   the next attempt asks for the rest with an HTTP `Range` request. A
   connection that sends nothing for two minutes is dropped and retried on
   the next mirror.
4. When complete, the whole file's SHA-256 is compared with the Metalink's.
   A mismatch deletes the file and says so; a match renames it to
   `<name>.zim` and reloads the reader.

Progress is saved every two seconds, so after a restart downloads carry on
where they were.

## Signing in

Wiki uses the same sign-in as the other home apps (`lib/signin.js`):

- With `WEBMAIL_URL` set, people sign in with their WebMail user name and
  password; Wiki asks WebMail (`POST /api/auth/check`, which only answers
  home-network addresses) whether they're right. **admin** with the WebMail
  admin password signs in as the administrator.
- If WebMail can't be reached, someone who signed in within the last 30 days
  can still sign in with the same password (Wiki remembers a scrypt hash,
  never the password), so Wiki keeps working on its own.
- Without `WEBMAIL_URL`, Wiki asks for its own admin password on first visit.

Anyone signed in can search and read. Downloading, deleting, the settings and
restarting the reader are for the administrator.

## Where things are kept

| Path (in the container) | What |
| --- | --- |
| `/data/wiki.json` | Settings, downloads in progress, the activity list. |
| `/data/library.xml` | Kiwix's book list (rebuilt from the .zim files). |
| `/data/kiwix/<version>/` | The installed kiwix-tools. |
| `/data/signin.json` | Remembered sign-ins (hashes) and, without WebMail, the admin password hash. |
| `/data/sessions.json` | Who is signed in, so a restart or update doesn't sign anyone out. Holds only a SHA-256 of each session id; sessions end after 12 hours without a visit. |
| `/library/*.zim` | The books. |

## Signing in with Accounts

When `ACCOUNTS_URL` is set, `lib/signin.js` checks sign-ins with the Accounts app first:

1. **Joining.** Wiki makes an id and a random key, keeps them in `signin.json`
   (readable by this app only) and asks to join (`POST /api/apps/join`), sending only a
   SHA-256 of the key. The administrator presses **Allow** on Accounts' Apps page. Until
   then, the sign-in page says so and Wiki uses WebMail (or its own password) as before.
2. **Checking a sign-in.** `POST /api/auth/check` with the user name and password, and the
   key as `Authorization: Bearer <id>.<key>`. Accounts answers whether the password is
   right and what the person may do in Wiki: use it, administer it, or nothing.
3. **The copy.** Every five minutes (every minute while waiting to be allowed), Wiki
   copies the people who may use it (`GET /api/directory`): user names, other names
   (email address, aliases), names, roles and scrypt verifiers, never passwords. People
   who were removed, turned off or lost access are signed out.
4. **Accounts off.** If Accounts can't be reached, sign-ins are checked against the copy,
   so the same user names and passwords keep working. People who aren't on the copy aren't
   let in through WebMail either.

