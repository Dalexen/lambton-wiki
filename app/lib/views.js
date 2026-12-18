'use strict';
// ============================================================================
// views.js — the HTML for every page, built as template strings.
// Everything that came from the Kiwix library, a book or a person goes
// through esc() so it can't inject HTML. Styling: public/classic.css (the
// shared "Classic Live" theme) and public/style.css (this app's own parts).
// ============================================================================
const { esc, fmtSize } = require('./util');
const icons = require('./icons');
const config = require('./config');

const BRAND = config.APP_NAME;            // "Wiki" (Lambton is only the codename)
const LOGO = icons.logo('wiki');          // the glossy teal open-book orb

// Logo + name; a two-word name shows its second word smaller.
function brandHtml() {
  const [first, ...rest] = BRAND.split(' ');
  return `${LOGO}<span>${esc(first)}${rest.length ? ` <small>${esc(rest.join(' '))}</small>` : ''}</span>`;
}

// A whole HTML document.
function page(title, body, bodyClass = '') {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} - ${esc(BRAND)}</title>
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/classic.css">
<link rel="stylesheet" href="/style.css">
</head>
<body${bodyClass ? ` class="${bodyClass}"` : ''}>
${body}
<script src="/dialog.js"></script>
<script src="/app.js"></script>
</body>
</html>`;
}

// A coloured notice (kind: info, ok, warn, error); nothing without a message.
function flash(msg, kind = 'info') {
  if (!msg) return '';
  return `<div class="cl-note ${kind === 'info' ? '' : esc(kind)}" role="status">${esc(msg)}</div>`;
}
// "Dec 17, 2026"
function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}
// "Dec 17, 3:04 PM"
function fmtTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}
// 6,912,345
const fmtCount = (n) => Number(n || 0).toLocaleString('en-US');
// A form with one button that posts to `action`.
function postButton(action, csrf, label, { cls = 'cl-btn cl-btn-small', confirm = '', fields = {}, icon = '', title = '' } = {}) {
  const hidden = Object.entries(fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('');
  return `<form method="post" action="${esc(action)}" class="lw-inline"${confirm ? ` data-confirm="${esc(confirm)}"` : ''}>
    <input type="hidden" name="csrf" value="${esc(csrf)}">${hidden}<button class="${cls}" type="submit"${title ? ` title="${esc(title)}"` : ''}>${icon ? icons.svg(icon) + ' ' : ''}${esc(label)}</button></form>`;
}
// A toolbar button that is a link, and one that posts a small form.
const tool = (href, icon, label, extra = '') => `<a class="cl-tool" href="${esc(href)}"${extra}>${icons.svg(icon)}<span class="cl-label">${label}</span></a>`;
const toolPost = (action, csrf, icon, label) => `<form method="post" action="${action}" class="lw-inline"><input type="hidden" name="csrf" value="${esc(csrf)}"><button class="cl-tool" type="submit">${icons.svg(icon)}<span class="cl-label">${label}</span></button></form>`;

// What the Kiwix "flavours" mean, in plain words.
const FLAVOURS = {
  maxi: 'Everything, with pictures',
  full: 'Everything, with pictures',
  nopic: 'Full text, no pictures',
  mini: 'Just the introduction of each article',
};
const flavourText = (f) => FLAVOURS[f] || (f ? f : 'Standard');
// What the Wikipedia selections mean.
const SELECTIONS = {
  100: 'A small sample: the 100 most-read articles',
  top: 'The best-known articles (about 50,000)',
  top1m: 'The million most-read articles',
  all: 'All of Wikipedia',
};
// Wikipedias that are a variant of a language ("wikipedia_en-simple_all").
const VARIANTS = { simple: 'Simple English Wikipedia (easier words)' };
// "wikipedia_en_top" → "The best-known articles (about 50,000)";
// "wikipedia_en-simple_all" → "Simple English Wikipedia (easier words): all of it".
const selectionText = (name, title) => {
  const m = /^wikipedia_[a-z]+(?:-([a-z]+))?_(\w+)$/.exec(name || '');
  if (!m || !SELECTIONS[m[2]]) return '';
  if (!m[1]) return SELECTIONS[m[2]];
  const variant = VARIANTS[m[1]] || title || name;
  return m[2] === 'all' ? `${variant}: all of it` : `${variant}: ${SELECTIONS[m[2]].replace(/^./, (c) => c.toLowerCase())}`;
};
// Friendly names for the library's categories.
const CATEGORIES = {
  wikipedia: 'Wikipedia', wiktionary: 'Wiktionary (dictionary)', wikivoyage: 'Wikivoyage (travel)', wikibooks: 'Wikibooks',
  wikiquote: 'Wikiquote', wikisource: 'Wikisource (texts)', wikiversity: 'Wikiversity', vikidia: 'Vikidia (for children)',
  gutenberg: 'Project Gutenberg (books)', stack_exchange: 'Stack Exchange (Q&A)', ted: 'TED talks', phet: 'PhET (science simulations)',
  ifixit: 'iFixit (repair guides)', mooc: 'Courses', other: 'Other', books: 'Books', education: 'Education',
};
const categoryText = (c) => CATEGORIES[String(c).toLowerCase()] || c;
// A book's picture: from the reader for downloaded books, else from the library (both via this app).
const bookIcon = (b, cls = 'lw-book-icon') => `<span class="${cls}">${b.icon ? `<img src="${esc(b.icon)}" alt="" loading="lazy">` : icons.svg('book')}</span>`;

// ---------- The main layout ----------

// Header, toolbar, navigation pane and content. `reading` hides the
// navigation pane so an article gets the whole width.
function shell(title, active, inner, csrf, { toolbar = '', books = [], downloading = 0, reading = false } = {}) {
  const item = (href, id, label, icon, count) => `<a class="cl-item${active === id ? ' active' : ''}" href="${esc(href)}">${icons.svg(icon)}<span class="cl-name">${label}</span>${count ? `<span class="cl-count">${count}</span>` : ''}</a>`;
  return page(title, `
<div class="cl-app${reading ? ' lw-reading' : ''}" data-csrf="${esc(csrf)}">
  <header class="cl-header">
    <a class="cl-brand" href="/">${brandHtml()}</a>
    <div class="cl-header-links"><!--signin--><a href="/settings">Settings</a></div>
  </header>
  ${toolbar ? `<div class="cl-toolbar">${toolbar}</div>` : ''}
  <div class="cl-body">
    <nav class="cl-nav">
      <div class="cl-nav-head">Read</div>
      <div class="cl-navlist">
        ${item('/', 'home', 'Home', 'home')}
        ${item('/search', 'search', 'Search', 'search')}
        ${item('/books', 'books', 'My books', 'book', books.length)}
      </div>
      <div class="cl-nav-head">Books</div>
      <div class="cl-navlist">
        ${books.length ? books.map((b) => item(`/read/${b.name}`, `book-${b.name}`, esc(b.title), 'book')).join('') : '<p class="cl-small cl-muted lw-navnote">None yet</p>'}
      </div>
      <div class="cl-nav-head">Get more</div>
      <div class="cl-navlist">
        ${item('/library', 'library', 'Kiwix library', 'globe')}
        ${item('/downloads', 'downloads', 'Downloads', 'download', downloading)}
      </div>
      <div class="cl-nav-head">Options</div>
      <div class="cl-navlist">
        ${item('/settings', 'settings', 'Settings', 'settings')}
        ${item('/activity', 'activity', 'Activity', 'server')}
      </div>
    </nav>
    <main class="cl-main">${inner}</main>
  </div>
  ${reading ? '' : `<footer class="cl-footer"><span>${esc(BRAND)}</span> &middot; <span>Works without the internet once a book is downloaded${config.LIBRARY_HINT ? ` &middot; Books are saved in <span class="cl-code">${esc(config.LIBRARY_HINT)}</span>` : ''}</span></footer>`}
</div>`, reading ? 'lw-reading-page' : '');
}

// The search box used on several pages. With more than one book there's a
// choice of which to search. `big` makes it the large home-page version.
function searchForm({ q = '', book = '', books = [], big = false, id = 'q' } = {}) {
  const choose = books.length > 1
    ? `<select name="book" class="cl-input lw-book-select" aria-label="Book">${books.map((b) => `<option value="${esc(b.name)}"${b.name === book ? ' selected' : ''}>${esc(b.title)}${b.flavour ? ` (${esc(b.flavour)})` : ''}</option>`).join('')}</select>`
    : books.length ? `<input type="hidden" name="book" value="${esc(books[0].name)}">` : '';
  return `<form method="get" action="/search" class="lw-search${big ? ' lw-search-big' : ''}" role="search" data-search-form>
    <input class="cl-input" type="search" name="q" id="${id}" value="${esc(q)}" placeholder="Search for an article" autocomplete="off" list="${id}-suggest" data-suggest required${big ? ' autofocus' : ''}>
    <datalist id="${id}-suggest"></datalist>
    ${choose}
    <button class="cl-btn cl-btn-primary" type="submit">${icons.svg('search')} Search</button>
  </form>`;
}

// ---------- Pages ----------

// Home: a big search box, your books, and (with none yet) how to get one.
function homePage({ csrf, books, choices, admin, downloading, active, reader, flashMsg, flashKind }) {
  const tiles = books.map((b) => `
    <a class="lw-tile" href="/read/${esc(b.name)}">${bookIcon(b, 'lw-tile-icon')}
      <span class="lw-tile-name">${esc(b.title)}</span>
      <span class="cl-small cl-muted">${esc(flavourText(b.flavour))}</span>
      <span class="cl-small">${b.size ? fmtSize(b.size) : ''}</span></a>`).join('');
  const start = books.length ? '' : `
<div class="cl-box">
  <div class="cl-box-title">Get started: download Wikipedia</div>
  <div class="cl-box-body">
    <p>${esc(BRAND)} keeps a copy of Wikipedia on your server, so it works without the internet. Pick how much of it you want. You can add more later from the <a href="/library">Kiwix library</a>.</p>
    ${active.length ? `<p>${icons.svg('download')} Downloading now: <a href="/downloads">${active.map((d) => esc(d.title)).join(', ')}</a></p>` : ''}
    ${choices && choices.length ? choiceTable(choices, csrf, admin) : '<p class="cl-muted">The list of downloads couldn\u2019t be loaded. Check the server\u2019s internet connection, then reload.</p>'}
    ${admin ? '' : '<p class="cl-small cl-muted">Only the administrator can download books. Sign in as admin to choose one.</p>'}
  </div>
</div>`;
  return shell('Home', 'home', `
${flash(flashMsg, flashKind)}
${reader.error ? flash(reader.error, 'error') : ''}
<div class="lw-hero">
  <div class="lw-hero-logo">${LOGO}</div>
  <h1>${esc(BRAND)}</h1>
  <p class="cl-muted">${books.length ? `Search ${books.length === 1 ? esc(books[0].title) : `${books.length} books`}, even without the internet.` : 'Your own copy of Wikipedia.'}</p>
  ${books.length ? searchForm({ books, big: true }) : ''}
  ${books.length ? `<p class="lw-hero-links"><a href="/random?book=${esc(books[0].name)}">${icons.svg('refresh')} Random article</a> &middot; <a href="/read/${esc(books[0].name)}">${icons.svg('home')} Main page</a></p>` : ''}
</div>
${start}
${books.length ? `<div class="cl-box">
  <div class="cl-box-title">My books <span class="cl-muted">&middot; ${books.length}</span></div>
  <div class="cl-box-body"><div class="lw-tiles">${tiles}</div></div>
</div>` : ''}`, csrf, { books, downloading });
}

// The suggested Wikipedia downloads, as a table with Download buttons.
function choiceTable(choices, csrf, admin) {
  const rows = choices.map((e) => `<tr>
    <td class="lw-grow"><b>${esc(selectionText(e.name, e.title) || e.title)}</b>
      <div class="cl-small cl-muted">${esc(flavourText(e.flavour))} &middot; ${esc(fmtDate(e.issued))}</div></td>
    <td class="nowrap">${fmtSize(e.size)}</td>
    <td class="actions">${admin ? postButton('/library/download', csrf, 'Download', { fields: { id: e.id, back: '/' }, icon: 'download', cls: 'cl-btn cl-btn-small cl-btn-primary' }) : ''}</td>
  </tr>`).join('');
  return `<table class="cl-table lw-list"><thead><tr><th>Choice</th><th>Size</th><th></th></tr></thead><tbody>${rows}</tbody></table>
  <p class="cl-small cl-muted">Tip: &ldquo;No pictures&rdquo; is about a third the size of &ldquo;with pictures&rdquo; and still has every word.</p>`;
}

// Search results.
function searchPage({ csrf, q, book, books, results, total, start, perPage, error, downloading }) {
  const b = books.find((x) => x.name === book);
  const rows = (results || []).map((r) => `<li class="lw-result">
    <a class="lw-result-title" href="${esc(r.href)}">${esc(r.title)}</a>
    <div class="lw-snippet">${r.snippet}</div>
    <div class="cl-small cl-muted">${r.words ? `${fmtCount(r.words)} words` : ''}</div></li>`).join('');
  const pager = total > perPage ? `<div class="lw-pager">
    ${start > 0 ? `<a class="cl-btn cl-btn-small" href="/search?q=${encodeURIComponent(q)}&amp;book=${encodeURIComponent(book)}&amp;start=${Math.max(0, start - perPage)}">&lsaquo; Previous</a>` : ''}
    <span class="cl-small">${start + 1}\u2013${Math.min(total, start + perPage)} of ${fmtCount(total)}</span>
    ${start + perPage < total ? `<a class="cl-btn cl-btn-small" href="/search?q=${encodeURIComponent(q)}&amp;book=${encodeURIComponent(book)}&amp;start=${start + perPage}">Next &rsaquo;</a>` : ''}</div>` : '';
  let body;
  if (!books.length) body = '<div class="cl-box-body"><p>There are no books to search yet. <a href="/">Download Wikipedia</a> first.</p></div>';
  else if (!q) body = '<div class="cl-box-body"><p class="cl-muted">Type what you\u2019re looking for above.</p></div>';
  else if (error) body = `<div class="cl-box-body">${flash(error, 'error')}</div>`;
  else if (!rows) body = `<div class="cl-box-body"><p>No articles match \u201c${esc(q)}\u201d. Try fewer or different words.</p></div>`;
  else body = `<ol class="lw-results">${rows}</ol>${pager}`;
  return shell(q ? `${q} - Search` : 'Search', 'search', `
<div class="cl-box">
  <div class="cl-box-body">${searchForm({ q, book, books })}</div>
</div>
<div class="cl-box">
  <div class="cl-box-title">${q ? `Results for \u201c${esc(q)}\u201d${b ? ` in ${esc(b.title)}` : ''}${total ? ` <span class="cl-muted">&middot; ${fmtCount(total)}</span>` : ''}` : 'Search'}</div>
  ${body}
</div>`, csrf, { books, downloading });
}

// Reading an article: the toolbar has a search box; the article fills the rest.
function readPage({ csrf, book, src, books, downloading }) {
  const toolbar = `${tool('/', 'home', 'Home')}${tool(`/read/${book.name}`, 'book', 'Main page')}${tool(`/random?book=${book.name}`, 'refresh', 'Random')}
    <span class="cl-sep"></span>
    ${searchForm({ book: book.name, books: [book], id: 'rq' })}
    <span class="cl-spacer"></span>
    ${tool(src, 'globe', 'Open on its own', ' target="_blank" rel="noopener" data-open-alone')}`;
  return shell(book.title, `book-${book.name}`, `
<iframe class="lw-frame" src="${esc(src)}" title="${esc(book.title)}" data-reader data-book="${esc(book.name)}"></iframe>`, csrf, { toolbar, books, downloading, reading: true });
}

// The Kiwix online library: search it and download books.
function libraryPage({ csrf, q, lang, category, langs, cats, results, total, start, perPage, error, admin, have, queued, books, downloading, free }) {
  const opt = (v, label, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(label)}</option>`;
  const rows = (results || []).map((e) => {
    let action;
    if (have.has(e.file)) action = '<span class="cl-pill ok">In your library</span>';
    else if (queued.has(e.id)) action = '<a class="cl-pill wait" href="/downloads">Downloading</a>';
    else if (admin) action = postButton('/library/download', csrf, 'Download', { fields: { id: e.id, back: `/library?${new URLSearchParams({ q, lang, category, start: String(start) })}` }, icon: 'download', cls: 'cl-btn cl-btn-small cl-btn-primary' });
    else action = '';
    return `<tr>
      <td class="lw-icon-cell">${bookIcon(e)}</td>
      <td class="lw-grow"><b>${esc(e.title)}</b>${e.flavour ? ` <span class="cl-pill">${esc(e.flavour)}</span>` : ''}
        <div class="cl-small">${esc(e.summary)}</div>
        <div class="cl-small cl-muted">${[esc(flavourText(e.flavour)), esc(fmtDate(e.issued)), esc(e.language)].join(' &middot; ')}</div></td>
      <td class="nowrap">${fmtSize(e.size)}</td>
      <td class="actions">${action}</td></tr>`;
  }).join('');
  const qs = (s) => `/library?${new URLSearchParams({ q, lang, category, start: String(s) })}`;
  const pager = total > perPage ? `<div class="lw-pager">
    ${start > 0 ? `<a class="cl-btn cl-btn-small" href="${esc(qs(Math.max(0, start - perPage)))}">&lsaquo; Previous</a>` : ''}
    <span class="cl-small">${start + 1}\u2013${Math.min(total, start + perPage)} of ${fmtCount(total)}</span>
    ${start + perPage < total ? `<a class="cl-btn cl-btn-small" href="${esc(qs(start + perPage))}">Next &rsaquo;</a>` : ''}</div>` : '';
  return shell('Kiwix library', 'library', `
${flash(error, 'error')}
<div class="cl-box">
  <div class="cl-box-title">The Kiwix library</div>
  <div class="cl-box-body">
    <p>Every book the <a href="https://kiwix.org" target="_blank" rel="noopener noreferrer">Kiwix project</a> publishes for offline reading: Wikipedia in every language, Wiktionary, Project Gutenberg, Stack Exchange and more.${admin ? '' : ' Only the administrator can download.'}</p>
    <form method="get" action="/library" class="lw-row">
      <input class="cl-input" type="search" name="q" value="${esc(q)}" placeholder="Search the library (e.g. medicine, chemistry, cooking)">
      <select name="lang" class="cl-input lw-auto" aria-label="Language">${opt('', 'Every language', lang)}${(langs || []).map((l) => opt(l.code, `${l.title} (${l.count})`, lang)).join('')}</select>
      <select name="category" class="cl-input lw-auto" aria-label="Kind">${opt('', 'Every kind', category)}${(cats || []).map((c) => opt(c, categoryText(c), category)).join('')}</select>
      <button class="cl-btn cl-btn-primary" type="submit">${icons.svg('search')} Search</button>
    </form>
    ${Number.isFinite(free) ? `<p class="cl-small cl-muted">${fmtSize(free)} free on the server for books.</p>` : ''}
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">${fmtCount(total)} books</div>
  ${rows ? `<table class="cl-table lw-list"><tbody>${rows}</tbody></table>${pager}` : '<div class="cl-box-body"><p>Nothing matches. Try another word, or every language.</p></div>'}
</div>`, csrf, { books, downloading });
}

// Downloads: progress, pause, resume, cancel.
function downloadsPage({ csrf, list, admin, books, downloading, free }) {
  const rows = list.map((d) => {
    const pct = d.size ? Math.min(100, Math.floor((d.received / d.size) * 100)) : 0;
    const state = {
      queued: '<span class="cl-pill wait">Waiting</span>',
      downloading: `<div class="cl-progress blue"><i style="width:${pct}%"></i></div><span class="cl-small cl-muted" data-text>${pct}% &middot; ${fmtSize(d.received)} of ${fmtSize(d.size)}${d.speed ? ` &middot; ${fmtSize(d.speed)}/s` : ''}</span>`,
      checking: '<span class="cl-pill wait">Checking the file</span>',
      paused: `<span class="cl-pill">Paused at ${pct}%</span>`,
      done: '<span class="cl-pill ok">Done</span>',
      error: `<span class="cl-pill bad">Stopped</span><div class="cl-small lw-error">${esc(d.error)}</div>`,
    }[d.status] || '';
    const btns = !admin ? '' : [
      ['queued', 'downloading'].includes(d.status) ? postButton(`/downloads/${d.id}/pause`, csrf, 'Pause') : '',
      d.status === 'paused' ? postButton(`/downloads/${d.id}/resume`, csrf, 'Resume', { cls: 'cl-btn cl-btn-small cl-btn-primary' }) : '',
      d.status === 'error' ? postButton(`/downloads/${d.id}/resume`, csrf, 'Retry', { cls: 'cl-btn cl-btn-small cl-btn-primary' }) : '',
      d.status === 'done' ? postButton(`/downloads/${d.id}/cancel`, csrf, 'Clear') : '',
      d.status !== 'done' ? postButton(`/downloads/${d.id}/cancel`, csrf, 'Cancel', { cls: 'cl-btn cl-btn-small cl-btn-danger', confirm: `Stop downloading \u201c${d.title}\u201d and delete what has arrived so far?` }) : '',
    ].join(' ');
    return `<tr data-download="${esc(d.id)}" data-status="${esc(d.status)}">
      <td class="lw-grow"><b>${esc(d.title)}</b>${d.flavour ? ` <span class="cl-pill">${esc(d.flavour)}</span>` : ''}
        <div class="cl-small cl-muted">${esc(d.file)} &middot; ${fmtSize(d.size)} &middot; added ${esc(fmtTime(d.addedAt))}</div></td>
      <td class="lw-state" data-state>${state}</td>
      <td class="actions">${btns}</td></tr>`;
  }).join('');
  return shell('Downloads', 'downloads', `
<div class="cl-box">
  <div class="cl-box-title">Downloads</div>
  ${rows ? `<table class="cl-table lw-list"><tbody>${rows}</tbody></table>` : '<div class="cl-box-body"><p class="cl-muted">Nothing is downloading. Find a book in the <a href="/library">Kiwix library</a>.</p></div>'}
</div>
<p class="cl-small cl-muted">Big books take hours. Downloads carry on when this page is closed, and pick up where they left off after a restart. Each finished file is checked against the checksum Kiwix publishes.${Number.isFinite(free) ? ` ${fmtSize(free)} free.` : ''}</p>`, csrf, { books, downloading });
}

// My books, with Delete.
function booksPage({ csrf, books, files, admin, downloading, reader, flashMsg, flashKind }) {
  const rows = books.map((b) => `<tr>
    <td class="lw-icon-cell">${bookIcon(b)}</td>
    <td class="lw-grow"><a href="/read/${esc(b.name)}"><b>${esc(b.title)}</b></a>
      <div class="cl-small">${esc(b.summary)}</div>
      <div class="cl-small cl-muted">${[esc(flavourText(b.flavour)), esc(fmtDate(b.issued)), esc(b.file || '')].filter(Boolean).join(' &middot; ')}</div></td>
    <td class="nowrap">${fmtSize(b.size)}</td>
    <td class="actions">${admin && b.file ? postButton('/books/delete', csrf, 'Delete', { fields: { file: b.file }, cls: 'cl-btn cl-btn-small cl-btn-danger', confirm: `Delete \u201c${b.title}\u201d from the server? It would have to be downloaded again.` }) : ''}</td></tr>`).join('');
  const unread = files.filter((f) => !books.some((b) => b.file === f));
  return shell('My books', 'books', `
${flash(flashMsg, flashKind)}
${reader.error ? flash(reader.error, 'error') : ''}
<div class="cl-box">
  <div class="cl-box-title">My books <span class="cl-muted">&middot; ${books.length}</span></div>
  ${rows ? `<table class="cl-table lw-list"><tbody>${rows}</tbody></table>` : `<div class="cl-box-body"><p>No books yet. ${files.length ? 'The reader is still opening them; reload in a moment.' : '<a href="/">Download Wikipedia</a> or find something in the <a href="/library">Kiwix library</a>.'}</p></div>`}
</div>
${unread.length ? `<div class="cl-box"><div class="cl-box-title">Files the reader couldn\u2019t open</div><div class="cl-box-body"><ul>${unread.map((f) => `<li class="cl-code">${esc(f)}</li>`).join('')}</ul></div></div>` : ''}
<p class="cl-small cl-muted">Got a .zim file from somewhere else? Copy it into ${config.LIBRARY_HINT ? `<span class="cl-code">${esc(config.LIBRARY_HINT)}</span>` : 'the library folder'} on the server${admin ? `, then ${postButton('/books/rescan', csrf, 'Look for new files', { cls: 'cl-btn cl-btn-small' })}` : '; it appears within five minutes'}.</p>`, csrf, { books, downloading });
}

// Settings (changes are for the administrator) and the reader's status.
function settingsPage({ csrf, settings, admin, reader, langs, books, downloading, free, flashMsg, flashKind }) {
  const opt = (v, label, cur) => `<option value="${esc(v)}"${String(cur) === String(v) ? ' selected' : ''}>${esc(label)}</option>`;
  const dis = admin ? '' : ' disabled';
  return shell('Settings', 'settings', `
${flash(flashMsg, flashKind)}
<div class="cl-grid">
<div class="cl-box">
  <div class="cl-box-title">Reading</div>
  <div class="cl-box-body">
  <form method="post" action="/settings">
    <input type="hidden" name="csrf" value="${esc(csrf)}">
    <label class="cl-field"><span>The library starts with books in:</span><select name="language"${dis}>${opt('', 'Every language', settings.language)}${(langs || []).map((l) => opt(l.code, l.title, settings.language)).join('')}</select></label>
    <label class="lw-check"><input type="checkbox" name="scripts" value="1"${settings.scripts ? ' checked' : ''}${dis}> Let articles run their own scripts</label>
    <p class="cl-small cl-muted">Off is safer, and Wikipedia reads fine without. Turn it on for books that need it (some interactive science simulations do).</p>
    ${admin ? '<p><button class="cl-btn cl-btn-primary" type="submit">Save</button></p>' : '<p class="cl-small cl-muted">Only the administrator can change settings.</p>'}
  </form>
  </div>
</div>
<div class="cl-box">
  <div class="cl-box-title">The reader</div>
  <div class="cl-box-body">
    <p>${reader.running ? `${icons.svg('ok')} Running` : reader.installing ? `${icons.svg('download')} Installing\u2026` : `${icons.svg('bad')} Not running`}${reader.version ? ` &middot; kiwix-tools ${esc(reader.version)}` : ''}${reader.books.length ? ` &middot; ${reader.books.length} book${reader.books.length === 1 ? '' : 's'}` : ''}</p>
    ${reader.error ? flash(reader.error, 'error') : ''}
    <p class="cl-small cl-muted">Articles are read by kiwix-serve, the open-source reader from the Kiwix project, running inside ${esc(BRAND)}.${Number.isFinite(free) ? ` ${fmtSize(free)} free for books.` : ''}</p>
    ${admin ? postButton('/settings/restart', csrf, 'Restart the reader', { icon: 'refresh' }) : ''}
  </div>
</div>
<div class="cl-box cl-wide">
  <div class="cl-box-title">Reader messages</div>
  <div class="cl-box-body"><pre class="lw-log">${esc(reader.log.slice(-25).join('\n')) || 'None.'}</pre></div>
</div>
</div>`, csrf, { books, downloading });
}

// Activity log.
function activityPage({ csrf, log, books, downloading }) {
  const rows = log.map((l) => `<tr><td class="nowrap cl-muted">${fmtTime(l.at)}</td><td class="lw-grow">${esc(l.text)}</td></tr>`).join('');
  return shell('Activity', 'activity', `
<div class="cl-box">
  <div class="cl-box-title">Activity</div>
  ${log.length ? `<table class="cl-table"><tbody>${rows}</tbody></table>` : '<div class="cl-box-body"><p class="cl-muted">Nothing yet.</p></div>'}
</div>`, csrf, { books, downloading });
}

// A simple error page.
function errorPage({ csrf, title, message, books = [], downloading = 0 }) {
  return shell(title, '', `${flash(message, 'error')}<p><a href="/">Back to the home page</a></p>`, csrf, { books, downloading });
}

// The sign-in page design, used by lib/signin.js for its forms.
function signinPage(title, inner) {
  return page(title, `
<div class="cl-signin-page">
  <div class="cl-signin-brand">${brandHtml()}</div>
  <div class="cl-signin-card">
    <h1>${esc(title)}</h1>
    <div class="cl-box-body">${inner}</div>
  </div>
  <div class="cl-signin-foot">Wikipedia on your home server &middot; ${esc(BRAND)}</div>
</div>`);
}

module.exports = { signinPage, homePage, searchPage, readPage, libraryPage, downloadsPage, booksPage, settingsPage, activityPage, errorPage };
