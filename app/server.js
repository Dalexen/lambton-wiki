'use strict';
// ============================================================================
// server.js — Wiki's web server (codename Lambton), port 8090.
//
// Pages to search and read offline books (Wikipedia and others, as .zim
// files), to browse the Kiwix online library and to download books. The
// articles themselves come from kiwix-serve (see lib/kiwix.js), passed
// through under /k/... so they need the same sign-in as everything else.
//
// It answers only home-network and VPN (Tailscale) addresses unless
// ALLOW_PUBLIC=true, and needs a sign-in with a WebMail account (see
// lib/signin.js). Anyone signed in may read and search; downloading,
// deleting and settings are for the administrator (the WebMail admin password).
// ============================================================================
const http = require('http');
const fs = require('fs');
const path = require('path');
const config = require('./lib/config');
const store = require('./lib/store');
const util = require('./lib/util');
const kiwix = require('./lib/kiwix');
const catalog = require('./lib/catalog');
const downloads = require('./lib/downloads');
const views = require('./lib/views');
const signin = require('./lib/signin');

const { html, json, send, redirect, isBookName } = util;

// Sign-in with your WebMail account (any WebMail user may read).
const auth = signin.create({
  updates: { repo: 'Dalexen/lambton-wiki' },
  appName: config.APP_NAME, cookie: 'lw_session', dataDir: config.DATA_DIR, webmailUrl: config.WEBMAIL_URL, accountsUrl: config.ACCOUNTS_URL, appId: 'wiki',
  page: (title, inner) => views.signinPage(title, inner),
  // The first-use screens when Wiki runs on its own (see lib/signin.js).
  welcome: {
    about: 'Read Wikipedia and other reference books offline: Wiki downloads them once and serves them to everyone at home.',
    next: [
      { href: '/library', label: 'Kiwix library', text: 'choose a Wikipedia (or another book) to download' },
      { href: '/downloads', label: 'Downloads', text: 'follow a download' },
      { href: '/settings', label: 'Settings', text: 'where books are saved' },
    ],
  },
});

// ---------- Static files ----------
const PUBLIC = path.join(__dirname, 'public');
const STATIC = {
  '/classic.css': 'text/css; charset=utf-8',
  '/style.css': 'text/css; charset=utf-8',
  '/icons.js': 'text/javascript; charset=utf-8',
  '/dialog.js': 'text/javascript; charset=utf-8',
  '/app.js': 'text/javascript; charset=utf-8',
  '/icon.svg': 'image/svg+xml',
};

// Messages shown after an action, picked by ?done=<code>.
const DONE = {
  queued: ['Downloading in the background. Big books take hours; you can close this page.', 'ok'],
  deleted: ['Deleted.', 'ok'],
  saved: ['Saved.', 'ok'],
  restarted: ['The reader was restarted.', 'ok'],
  rescanned: ['The library folder was checked for new files.', 'ok'],
};
// Only these actions are for the administrator.
const ADMIN_POSTS = /^\/(library\/download|downloads\/[^/]+\/(pause|resume|cancel)|books\/(delete|rescan)|settings(\/restart)?)$/;

// ---------- Helpers ----------

// The books the reader shows, each with its file name, and the number downloading.
function books() {
  const files = kiwix.zimFiles().map((f) => path.basename(f));
  return kiwix.books().map((b) => ({
    ...b,
    // kiwix-serve names a book after its file ("wikipedia_en_all_maxi_2026-08").
    file: files.find((f) => f.replace(/\.zim$/i, '') === b.name) || '',
    // Its picture, through this app.
    icon: b.icon ? b.icon.replace(/^(?!\/k\/)\/?/, '/k/') : '',
  }));
}
const downloadingCount = () => downloads.list().filter((d) => ['queued', 'downloading', 'checking'].includes(d.status)).length;
// Only follow "back" addresses that stay on this site.
const safeBack = (b, fallback) => (typeof b === 'string' && /^\/(?![/\\])[^\s]*$/.test(b) ? b : fallback);

// Pictures from the Kiwix library, fetched once and kept in memory.
const iconCache = new Map();
async function libraryIcon(res, id) {
  let hit = iconCache.get(id);
  if (!hit) {
    try {
      const r = await fetch(`${config.CATALOG_BASE}/catalog/v2/illustration/${id}/?size=48`, { headers: { 'User-Agent': config.USER_AGENT }, signal: AbortSignal.timeout(15e3) });
      const type = r.headers.get('content-type') || '';
      if (!r.ok || !/^image\/(png|jpeg|webp|gif)/.test(type)) throw new Error('no picture');
      hit = { type, body: Buffer.from(await r.arrayBuffer()) };
    } catch {
      hit = { type: '', body: null };
    }
    iconCache.set(id, hit);
    if (iconCache.size > 1000) iconCache.delete(iconCache.keys().next().value);
  }
  if (!hit.body) return send(res, 404, '', { 'Cache-Control': 'max-age=3600' });
  return send(res, 200, hit.body, { 'Content-Type': hit.type, 'Cache-Control': 'max-age=86400' });
}

// Full-text search in one book. kiwix-serve answers in RSS:
// <item><title>…</title><link>/k/content/<book>/<path></link><description>…<b>word</b>…</description><wordCount>…</wordCount></item>
// Wikipedia's behind-the-scenes pages ("Category:Moon", "Template:…",
// "Portal:…"): listed after real articles in results and suggestions.
const BACKSTAGE = /^(Category|Template|Portal|Help|Wikipedia|File|Module|Draft|Talk|User|Special|MediaWiki|TimedText|Book)( talk)?:/i;
const isBackstage = (title) => BACKSTAGE.test(String(title || ''));
// Real articles first, keeping each group in the reader's order.
const articlesFirst = (list, titleOf) => [...list.filter((x) => !isBackstage(titleOf(x))), ...list.filter((x) => isBackstage(titleOf(x)))];

// Search a book, a page at a time. The reader ranks behind-the-scenes pages
// alongside articles (a search for "moon" starts with six Category pages), so
// the first GATHER results are fetched in one go and put articles first.
// Past those, pages come from the reader in its own order. Recent searches
// are kept for two minutes, so the next page doesn't search again.
const GATHER = 140;              // the most the reader gives in one answer
const recent = new Map();        // "book|query" → { at, total, results }
async function searchBook(book, q, start, perPage) {
  const key = `${book}|${q.toLowerCase()}`;
  let first = recent.get(key);
  if (!first || Date.now() - first.at > 120e3) {
    const r = await readerSearch(book, q, 0, GATHER);
    first = { at: Date.now(), total: r.total, results: articlesFirst(r.results, (x) => x.title) };
    recent.set(key, first);
    if (recent.size > 30) recent.delete(recent.keys().next().value); // forget the oldest
  }
  const got = first.results.length;
  if (start >= got) return readerSearch(book, q, start, perPage);
  let results = first.results.slice(start, start + perPage);
  // A page that runs past the gathered results: top it up from the reader.
  if (start + perPage > got && first.total > got) results = results.concat((await readerSearch(book, q, got, start + perPage - got)).results);
  return { total: first.total, results };
}

// One request to the reader's full-text search: { total, results }.
async function readerSearch(book, q, start, count) {
  const p = new URLSearchParams({ 'books.name': book, pattern: q, start: String(start), pageLength: String(count), format: 'xml' });
  const r = await kiwix.get(`${kiwix.ROOT}/search?${p}`);
  if (r.status === 404 || r.status === 400) return { total: 0, results: [] };
  if (r.status !== 200) throw new Error(`The reader answered ${r.status}.`);
  const total = Number(kiwix.tagText(r.body, 'opensearch:totalResults')) || 0;
  const results = [...r.body.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
    const link = kiwix.tagText(m[1], 'link');
    return {
      title: kiwix.tagText(m[1], 'title'),
      // Our reader page for the same article.
      href: link.startsWith(`${kiwix.ROOT}/content/`) ? '/read/' + link.slice(`${kiwix.ROOT}/content/`.length) : '#',
      // The snippet is HTML; keep only its bold words, escape the rest.
      snippet: util.esc(kiwix.tagText(m[1], 'description').replace(/<(?!\/?b>)[^>]*>/g, '')).replace(/&lt;(\/?)b&gt;/g, '<$1b>'),
      words: Number(kiwix.tagText(m[1], 'wordCount')) || 0,
    };
  });
  return { total, results };
}

// ---------- Routes ----------

async function routes(req, res, url) {
  const p = url.pathname;
  const csrf = util.csrfToken(req, res);
  const done = DONE[url.searchParams.get('done')] || [];

  if ((req.method === 'GET' || req.method === 'HEAD') && STATIC[p]) {
    return send(res, 200, fs.readFileSync(path.join(PUBLIC, p.slice(1))), { 'Content-Type': STATIC[p], 'Cache-Control': 'no-cache' });
  }
  if (p === '/health') return send(res, 200, 'ok\n', { 'Content-Type': 'text/plain' });

  // Sign in / out, then everything else needs a signed-in person.
  if (await auth.handle(req, res, url)) return undefined;
  const who = auth.guard(req, res, url);
  if (!who) return undefined;
  res.signinHeader = auth.headerHtml(who, auth.csrf(req, res));
  const admin = Boolean(who.admin);
  const common = () => ({ csrf, books: books(), downloading: downloadingCount() });

  // Articles, pictures and search from kiwix-serve (reading only).
  if (p.startsWith(`${kiwix.ROOT}/`) && (req.method === 'GET' || req.method === 'HEAD')) {
    return kiwix.proxy(req, res, { scripts: store.load().settings.scripts });
  }

  // Downloading, deleting and settings are for the administrator.
  if (req.method === 'POST' && ADMIN_POSTS.test(p) && !admin) {
    return html(res, views.errorPage({ ...common(), title: 'Administrator only', message: 'Only the administrator can download or delete books and change settings. Sign out, then sign in as admin with the WebMail admin password.' }), 403);
  }
  // Form posts must carry the CSRF token.
  let form = {};
  if (req.method === 'POST') {
    form = await util.readForm(req);
    if (!util.csrfOk(req, form.csrf)) return send(res, 403, 'This form has expired. Go back, reload the page and try again.\n', { 'Content-Type': 'text/plain; charset=utf-8' });
  }

  // Home.
  if (req.method === 'GET' && p === '/') {
    const list = books();
    let choices = null;
    if (!list.length) { try { choices = await catalog.wikipediaChoices(store.load().settings.language || 'eng'); } catch { choices = null; } }
    const active = downloads.list().filter((d) => ['queued', 'downloading', 'checking'].includes(d.status));
    return html(res, views.homePage({ ...common(), choices, admin, active, reader: kiwix.state, flashMsg: done[0], flashKind: done[1] }));
  }

  // Search one book.
  if (req.method === 'GET' && p === '/search') {
    const list = books();
    const q = (url.searchParams.get('q') || '').trim().slice(0, 200);
    let book = url.searchParams.get('book') || '';
    if (!list.some((b) => b.name === book)) book = list.length ? list[0].name : '';
    const perPage = 25;
    const start = Math.max(0, Math.min(10000, Number(url.searchParams.get('start')) || 0));
    let r = { total: 0, results: [] };
    let error = '';
    if (q && book) { try { r = await searchBook(book, q, start, perPage); } catch (e) { error = `Search didn't work: ${e.message}`; } }
    return html(res, views.searchPage({ ...common(), q, book, results: r.results, total: r.total, start, perPage, error }));
  }

  // Suggestions while typing (titles that start with what was typed).
  if (req.method === 'GET' && p === '/api/suggest') {
    const book = url.searchParams.get('book') || '';
    const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
    if (!isBookName(book) || !q) return json(res, []);
    try {
      // The reader's suggest takes the book as "content" (not "books.name" as search does).
      const r = await kiwix.get(`${kiwix.ROOT}/suggest?${new URLSearchParams({ content: book, term: q, count: '20' })}`, { timeout: 8e3 });
      const list = r.status === 200 ? JSON.parse(r.body) : [];
      // [{ label, value, path, kind: "path" | "pattern" }] → titles with their reader address,
      // real articles first, ten at most.
      const found = list.filter((s) => s.kind !== 'pattern' && s.path).map((s) => ({ title: kiwix.unxml(String(s.value || s.label).replace(/<[^>]*>/g, '')), href: `/read/${book}/${String(s.path).split('/').map(encodeURIComponent).join('/')}` }));
      return json(res, articlesFirst(found, (x) => x.title).slice(0, 10));
    } catch {
      return json(res, []);
    }
  }

  // Read: /read/<book> (its main page) or /read/<book>/<article path>.
  let m = /^\/read\/([^/]+)(\/.*)?$/.exec(p);
  if (req.method === 'GET' && m) {
    const book = books().find((b) => b.name === decodeURIComponent(m[1]));
    if (!book) return html(res, views.errorPage({ ...common(), title: 'Not found', message: 'That book isn\u2019t in your library (any more).' }), 404);
    // The article path stays exactly as the browser sent it (already encoded).
    const rest = m[2] && m[2] !== '/' ? m[2] : '';
    if (/(^|\/)\.\.?(\/|$)/.test(rest)) return redirect(res, `/read/${book.name}`);
    const src = `${kiwix.ROOT}/content/${encodeURIComponent(book.name)}${rest}${url.search}`;
    return html(res, views.readPage({ ...common(), book, src }));
  }

  // A random article from a book.
  if (req.method === 'GET' && p === '/random') {
    const list = books();
    const book = list.find((b) => b.name === url.searchParams.get('book')) || list[0];
    if (!book) return redirect(res, '/');
    try {
      const r = await kiwix.get(`${kiwix.ROOT}/random?${new URLSearchParams({ content: book.name })}`, { timeout: 8e3 });
      const loc = String(r.headers.location || '');
      const at = loc.indexOf(`${kiwix.ROOT}/content/`);
      if (at >= 0) return redirect(res, '/read/' + loc.slice(at + `${kiwix.ROOT}/content/`.length));
    } catch { /* fall through */ }
    return redirect(res, `/read/${book.name}`);
  }

  // The Kiwix online library.
  if (req.method === 'GET' && p === '/library') {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 100);
    const lang = /^[a-z]{2,3}(,[a-z]{2,3})*$/.test(url.searchParams.get('lang') || '') ? url.searchParams.get('lang')
      : url.searchParams.has('lang') ? '' : store.load().settings.language;
    const category = /^[A-Za-z0-9_-]{1,40}$/.test(url.searchParams.get('category') || '') ? url.searchParams.get('category') : '';
    const perPage = 25;
    const start = Math.max(0, Math.min(100000, Number(url.searchParams.get('start')) || 0));
    let r = { total: 0, entries: [] };
    let langs = [];
    let cats = [];
    let error = '';
    try {
      [r, langs, cats] = await Promise.all([catalog.search({ q, lang, category, start, count: perPage }), catalog.languages().catch(() => []), catalog.categories().catch(() => [])]);
    } catch (e) { error = `The Kiwix library couldn't be reached: ${e.message}`; }
    // Library pictures go through this app (the page may only load its own).
    const results = r.entries.map((e) => ({ ...e, icon: e.icon ? `/libicon/${e.id}` : '' }));
    const have = new Set(kiwix.zimFiles().map((f) => path.basename(f)));
    const queued = new Set(downloads.list().filter((d) => d.status !== 'done').map((d) => d.id));
    return html(res, views.libraryPage({ ...common(), q, lang, category, langs, cats, results, total: r.total, start, perPage, error, admin, have, queued, free: downloads.freeSpace() }));
  }
  m = /^\/libicon\/([0-9a-f-]{36})$/.exec(p);
  if (req.method === 'GET' && m) return libraryIcon(res, m[1]);
  if (req.method === 'POST' && p === '/library/download') {
    try {
      await downloads.add(String(form.id || ''));
      return redirect(res, '/downloads?done=queued');
    } catch (e) {
      return html(res, views.errorPage({ ...common(), title: 'Couldn\u2019t download', message: e.message }), 400);
    }
  }

  // Downloads.
  if (req.method === 'GET' && p === '/downloads') {
    return html(res, views.downloadsPage({ ...common(), list: downloads.list(), admin, free: downloads.freeSpace() }));
  }
  if (req.method === 'GET' && p === '/api/downloads') {
    return json(res, downloads.list().map((d) => ({ id: d.id, status: d.status, received: d.received, size: d.size, speed: d.speed, error: d.error })));
  }
  m = /^\/downloads\/([0-9a-f-]{36})\/(pause|resume|cancel)$/.exec(p);
  if (req.method === 'POST' && m) {
    ({ pause: downloads.pause, resume: downloads.resume, cancel: downloads.cancel })[m[2]](m[1]);
    return redirect(res, '/downloads');
  }

  // My books.
  if (req.method === 'GET' && p === '/books') {
    const files = kiwix.zimFiles().map((f) => path.basename(f));
    return html(res, views.booksPage({ ...common(), files, admin, reader: kiwix.state, flashMsg: done[0], flashKind: done[1] }));
  }
  if (req.method === 'POST' && p === '/books/delete') {
    try { await downloads.removeBook(String(form.file || '')); } catch (e) {
      return html(res, views.errorPage({ ...common(), title: 'Couldn\u2019t delete', message: e.message }), 400);
    }
    return redirect(res, '/books?done=deleted');
  }
  if (req.method === 'POST' && p === '/books/rescan') { await kiwix.refresh(); return redirect(res, '/books?done=rescanned'); }

  // Settings.
  if (req.method === 'GET' && p === '/settings') {
    const langs = await catalog.languages().catch(() => []);
    return html(res, views.settingsPage({ ...common(), settings: store.load().settings, admin, reader: kiwix.state, langs, free: downloads.freeSpace(), flashMsg: done[0], flashKind: done[1] }));
  }
  if (req.method === 'POST' && p === '/settings') {
    store.update((s) => {
      s.settings.scripts = form.scripts === '1';
      s.settings.language = /^[a-z]{2,3}(,[a-z]{2,3})*$/.test(form.language || '') ? form.language : '';
    });
    store.event(`Settings changed by ${who.username}`);
    return redirect(res, '/settings?done=saved');
  }
  if (req.method === 'POST' && p === '/settings/restart') { await kiwix.refresh(); return redirect(res, '/settings?done=restarted'); }

  // Activity.
  if (req.method === 'GET' && p === '/activity') {
    return html(res, views.activityPage({ ...common(), log: store.load().log }));
  }

  return html(res, views.errorPage({ ...common(), title: 'Not found', message: 'There\u2019s no page at this address.' }), 404);
}

// ---------- Start ----------

http.createServer(async (req, res) => {
  if (!config.ALLOW_PUBLIC && !util.isPrivate(util.clientIp(req))) {
    return send(res, 403, `${config.APP_NAME} only answers devices on your home network or VPN.\n`, { 'Content-Type': 'text/plain' });
  }
  try {
    await routes(req, res, new URL(req.url, 'http://localhost'));
  } catch (e) {
    console.error(new Date().toISOString(), req.method, req.url, e);
    if (!res.headersSent) send(res, e.status || 500, 'Something went wrong. Try again.\n', { 'Content-Type': 'text/plain' });
    else res.destroy();
  }
  return undefined;
}).listen(config.WEB_PORT, () => console.log(`${config.APP_NAME}: listening on port ${config.WEB_PORT}`));

fs.mkdirSync(config.LIBRARY_DIR, { recursive: true });
store.load();
// Install the reader if needed, open the books, then carry on any downloads.
kiwix.install().catch(() => {}).then(() => kiwix.refresh()).then(() => downloads.startup());
// Every five minutes, notice .zim files copied into (or removed from) the library folder by hand.
let lastFiles = '';
setInterval(() => {
  const now = kiwix.zimFiles().join('\n');
  if (lastFiles && now !== lastFiles) kiwix.refresh();
  lastFiles = now;
}, 5 * 60e3).unref();
setTimeout(() => { lastFiles = kiwix.zimFiles().join('\n'); }, 1000);
// Save everything and stop the reader before the container stops.
process.on('SIGTERM', () => { store.save(); kiwix.stop().finally(() => process.exit(0)); });
