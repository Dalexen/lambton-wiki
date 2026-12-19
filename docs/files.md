# A guide to every file

Every source file starts with a header explaining its job, and the code is
commented throughout.

| File | What it does |
| --- | --- |
| `compose.yaml` | Docker Compose for any server: port 8090, `./data` and `./library`. |
| `zimaos/compose.yaml` | The same for ZimaOS/CasaOS import; downloads the app code from the GitHub release; books go to `/DATA/Media/Wiki`; signs in with WebMail. |
| `Dockerfile` | `node:22-alpine` and the app code. The reader is downloaded by the app. |
| `app/server.js` | The web server: every page and action, passing `/k/...` through to the reader, suggestions, search, random article, library pictures, and start-up. |
| `app/lib/config.js` | Settings from environment variables. |
| `app/lib/util.js` | HTML escaping, reading forms and cookies, responses, CSRF tokens, the home-network check, sizes, book names. |
| `app/lib/store.js` | `wiki.json`: settings, downloads and the activity list, written safely. |
| `app/lib/kiwix.js` | Installs kiwix-tools, builds the book list, runs and restarts kiwix-serve, reads its catalogue, passes requests through. |
| `app/lib/catalog.js` | The Kiwix online library: search, languages, kinds, one book, Metalinks, the Wikipedia choices. |
| `app/lib/downloads.js` | The download queue: mirrors, resuming, the free-space check, SHA-256 check, pause, resume, cancel, deleting books. |
| `app/lib/signin.js` | Sign-in for people, shared with the other home apps: through the Accounts app when `ACCOUNTS_URL` is set (with a scrambled copy of the list, so sign-ins work while Accounts is off), else with WebMail accounts (with a 30-day offline fallback), else Wiki's own admin password. Sign-ins are kept across restarts in `sessions.json` (hashed ids only). |
| `app/lib/views.js` | The HTML of every page. |
| `app/lib/icons.js` | The shared "Classic Live" icon set and app logos. |
| `app/public/classic.css` | The shared "Classic Live" theme. |
| `app/public/style.css` | This app's own styles. |
| `app/public/app.js` | Confirm questions, title suggestions, keeping the address bar in step with the article, live download progress. |
| `app/public/icons.js` | The icon set for the browser. |
| `app/public/dialog.js` | The shared "Are you sure?" and notice boxes, drawn inside the page in the classic look (the browser's own `confirm()` pop-ups don't show in some embedded browsers). Forms with `data-confirm` ask through it. |
| `app/public/icon.svg` | The app's icon (dashboard tile and browser tab). |
