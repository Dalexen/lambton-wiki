'use strict';
// ============================================================================
// downloads.js — fetches books (.zim files) from Kiwix's mirrors, one at a
// time, into the library folder. Big books (all of English Wikipedia is over
// 100 GB) take hours, so downloads:
//   • resume where they stopped (after a restart, a pause or a dropped
//     connection), using HTTP Range requests on the "<file>.part" file;
//   • try the next mirror if one fails;
//   • check the finished file's SHA-256 against the one Kiwix publishes;
//   • only then rename "<file>.part" to "<file>.zim" and tell the reader.
// ============================================================================
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const config = require('./config');
const store = require('./store');
const catalog = require('./catalog');
const kiwix = require('./kiwix');

// Live progress (not saved): id → { speed, controller }
const live = new Map();
let running = null;               // the id being downloaded right now

const partFile = (d) => path.join(config.LIBRARY_DIR, '.' + d.file + '.part');
const finalFile = (d) => path.join(config.LIBRARY_DIR, d.file);
// A file name from the catalogue we're willing to write: "name_2026-08.zim".
const safeFile = (f) => /^[A-Za-z0-9][A-Za-z0-9_.-]{0,200}\.zim$/.test(f);

// Free space in the library folder, in bytes (null if unknown).
function freeSpace() {
  try { const s = fs.statfsSync(config.LIBRARY_DIR); return s.bavail * s.bsize; } catch { return null; }
}

// Add a book to the queue (by catalogue id). Returns the download record.
async function add(id) {
  const e = await catalog.entry(id);
  if (!e) throw new Error('That book isn\'t in the Kiwix library any more.');
  if (!safeFile(e.file) || !e.meta4) throw new Error('That book has no download.');
  const s = store.load();
  if (s.downloads[id] && s.downloads[id].status !== 'error') return s.downloads[id];
  if (fs.existsSync(path.join(config.LIBRARY_DIR, e.file))) throw new Error('That book is already in the library.');
  const free = freeSpace();
  if (free !== null && e.size && free < e.size + 1e9) {
    throw new Error(`Not enough free space: the book needs ${(e.size / 1e9).toFixed(1)} GB and the library folder has ${(free / 1e9).toFixed(1)} GB free.`);
  }
  store.update((st) => {
    st.downloads[id] = {
      id, name: e.name, flavour: e.flavour, title: e.title, language: e.language, file: e.file, size: e.size,
      meta4: e.meta4, received: 0, status: 'queued', error: '', addedAt: new Date().toISOString(), finishedAt: '',
    };
  });
  store.event(`Queued "${e.title}" (${e.flavour || 'standard'})`);
  kick();
  return store.load().downloads[id];
}

// Pause (keep the part file), resume, or cancel (delete the part file).
function pause(id) {
  const d = store.load().downloads[id];
  if (!d || !['queued', 'downloading'].includes(d.status)) return;
  store.update(() => { d.status = 'paused'; });
  const l = live.get(id);
  if (l && l.controller) l.controller.abort();
}
function resume(id) {
  const d = store.load().downloads[id];
  if (!d || !['paused', 'error'].includes(d.status)) return;
  store.update(() => { d.status = 'queued'; d.error = ''; });
  kick();
}
function cancel(id) {
  const d = store.load().downloads[id];
  if (!d) return;
  const wasDone = d.status === 'done';
  d.status = 'cancelled';                       // tells a running download to stop trying mirrors
  const l = live.get(id);
  if (l && l.controller) l.controller.abort();
  // The part file is deleted once the running download has let go of it.
  if (!wasDone) setTimeout(() => fs.rmSync(partFile(d), { force: true }), l ? 1500 : 0);
  store.update((st) => { delete st.downloads[id]; });
  store.event(`Removed "${d.title}" from the downloads list`);
}

// Start the next queued download if none is running.
function kick() {
  if (running) return;
  const next = Object.values(store.load().downloads).filter((d) => d.status === 'queued')
    .sort((a, b) => a.addedAt.localeCompare(b.addedAt))[0];
  if (!next) return;
  running = next.id;
  fetchBook(next).catch(() => {}).finally(() => { running = null; live.delete(next.id); setImmediate(kick); });
}

// Download one book, trying each mirror in turn.
async function fetchBook(d) {
  fs.mkdirSync(config.LIBRARY_DIR, { recursive: true });
  store.update(() => { d.status = 'downloading'; d.error = ''; });
  let meta;
  try {
    meta = await catalog.metalink(d.meta4);
  } catch (e) {
    return fail(d, `Couldn't read the list of mirrors: ${e.message}`);
  }
  if (meta.size) d.size = meta.size;
  let lastError = '';
  for (const url of meta.urls) {
    if (d.status !== 'downloading') return undefined;                // paused or cancelled
    try {
      await fetchFrom(d, url);
      lastError = '';
      break;
    } catch (e) {
      if (d.status !== 'downloading') return undefined;
      lastError = `${new URL(url).host}: ${e.message}`;
    }
  }
  if (lastError) return fail(d, lastError);
  // Check the whole file, then put it in place.
  store.update(() => { d.status = 'checking'; });
  if (meta.sha256) {
    const got = await sha256(partFile(d));
    if (got !== meta.sha256) {
      fs.rmSync(partFile(d), { force: true });
      store.update(() => { d.received = 0; });
      return fail(d, 'The finished file was damaged (its checksum didn\'t match), so it was deleted. Press Retry to download it again.');
    }
  }
  fs.renameSync(partFile(d), finalFile(d));
  store.update(() => { d.status = 'done'; d.finishedAt = new Date().toISOString(); d.received = d.size; });
  store.event(`Downloaded "${d.title}"`);
  await kiwix.refresh();
  return undefined;
}

// Fetch (the rest of) the file from one mirror into the part file.
async function fetchFrom(d, url) {
  const part = partFile(d);
  const have = fs.existsSync(part) ? fs.statSync(part).size : 0;
  if (d.size && have >= d.size) return;                                // already complete
  const controller = new AbortController();
  live.set(d.id, { controller, speed: 0 });
  const headers = { 'User-Agent': config.USER_AGENT };
  if (have) headers.Range = `bytes=${have}-`;
  const res = await fetch(url, { headers, signal: controller.signal, redirect: 'follow' });
  if (!(res.status === 206 || (res.status === 200 && !have))) {
    // 200 to a Range request means the mirror ignores ranges: start again.
    if (res.status === 200 && have) { try { await res.body?.cancel(); } catch { /* ignore */ } fs.rmSync(part, { force: true }); return fetchFrom(d, url); }
    try { await res.body?.cancel(); } catch { /* ignore */ }
    throw new Error(`answered ${res.status}`);
  }
  const out = fs.createWriteStream(part, { flags: have ? 'a' : 'w' });
  let received = have;
  let windowStart = Date.now();
  let windowBytes = 0;
  // No data for 2 minutes = a stuck connection: give up on this attempt.
  let idle = setTimeout(() => controller.abort(), 120e3);
  try {
    for await (const chunk of res.body) {
      clearTimeout(idle);
      idle = setTimeout(() => controller.abort(), 120e3);
      if (!out.write(chunk)) await new Promise((r) => out.once('drain', r));
      received += chunk.length;
      windowBytes += chunk.length;
      const now = Date.now();
      if (now - windowStart >= 2000) {
        const l = live.get(d.id);
        if (l) l.speed = Math.round(windowBytes / ((now - windowStart) / 1000));
        windowStart = now;
        windowBytes = 0;
        d.received = received;
        store.update(() => {});
      }
    }
  } finally {
    clearTimeout(idle);
    await new Promise((r) => out.end(r));
    d.received = fs.existsSync(part) ? fs.statSync(part).size : 0;
    store.update(() => {});
  }
  if (d.size && d.received < d.size) throw new Error('the connection ended early');
  return undefined;
}

function fail(d, message) {
  store.update(() => { d.status = 'error'; d.error = message; });
  store.event(`Download of "${d.title}" stopped: ${message}`);
}

// SHA-256 of a (possibly huge) file, read in pieces.
function sha256(file) {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash('sha256');
    fs.createReadStream(file, { highWaterMark: 4 * 1024 * 1024 }).on('data', (c) => h.update(c)).on('end', () => resolve(h.digest('hex'))).on('error', reject);
  });
}

// Everything for the Downloads page, newest first, with live speed.
function list() {
  return Object.values(store.load().downloads).sort((a, b) => b.addedAt.localeCompare(a.addedAt))
    .map((d) => ({ ...d, speed: (live.get(d.id) || {}).speed || 0 }));
}

// Delete a finished book's file (and forget its download).
async function removeBook(file) {
  if (!safeFile(file)) throw new Error('Not a book file.');
  const p = path.join(config.LIBRARY_DIR, file);
  if (!fs.existsSync(p)) throw new Error('That file isn\'t in the library.');
  fs.rmSync(p);
  store.update((st) => { for (const [id, d] of Object.entries(st.downloads)) if (d.file === file) delete st.downloads[id]; });
  store.event(`Deleted ${file}`);
  await kiwix.refresh();
}

// At start-up: anything that was mid-download goes back in the queue.
function startup() {
  store.update((st) => { for (const d of Object.values(st.downloads)) if (['downloading', 'checking'].includes(d.status)) d.status = 'queued'; });
  kick();
}

module.exports = { add, pause, resume, cancel, list, removeBook, startup, freeSpace, safeFile };
