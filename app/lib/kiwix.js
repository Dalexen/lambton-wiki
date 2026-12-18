'use strict';
// ============================================================================
// kiwix.js — the offline reader. Wiki doesn't read .zim files itself: it runs
// kiwix-serve, the Kiwix project's own server for them, as a helper program
// on a private port (KIWIX_PORT, only reachable from inside this app), and
// passes its pages through to signed-in people under /k/...
//
//   install()   downloads kiwix-tools (kiwix-serve and kiwix-manage, built by
//               Kiwix for Linux) on first start, checks its MD5 checksum and
//               unpacks it into /data/kiwix/<version>/.
//   refresh()   rebuilds Kiwix's book list (/data/library.xml) from the .zim
//               files in the library folder, then (re)starts kiwix-serve.
//   books()     the books kiwix-serve is showing, from its own catalogue.
//   proxy()     passes one request through to kiwix-serve.
//   get()       asks kiwix-serve something (search, suggestions, random).
// ============================================================================
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const config = require('./config');

const KIWIX_DIR = path.join(config.DATA_DIR, 'kiwix');           // installed tools, one folder per version
const LIBRARY_XML = path.join(config.DATA_DIR, 'library.xml');   // Kiwix's list of books
const ROOT = '/k';                                                 // kiwix-serve's pages live under /k/...

// What's going on, for the Status page.
const state = { version: '', installing: false, running: false, error: '', log: [], books: [], startedAt: '' };
function note(line) {
  state.log.push(`${new Date().toISOString().slice(0, 19).replace('T', ' ')}  ${line}`);
  if (state.log.length > 60) state.log.shift(); // keep the last 60 lines
  console.log(`reader: ${line}`);               // and in the container's log
}

// ---------- Installing kiwix-tools ----------

// Kiwix's name for this computer's processor.
const arch = () => (process.arch === 'arm64' ? 'aarch64' : 'x86_64');
// The folder a version is unpacked into.
const toolsDir = (v) => path.join(KIWIX_DIR, v);
const bin = (name) => path.join(toolsDir(config.KIWIX_VERSION), name);

// Run a program and collect what it prints. Rejects if it fails.
function run(file, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { timeout: opts.timeout || 120e3, maxBuffer: 8 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err) return reject(new Error((stderr || err.message).trim().split('\n').slice(-3).join(' ')));
      return resolve(String(stdout));
    });
  });
}

// True if the tools for the configured version are installed and start.
async function installed() {
  try { await run(bin('kiwix-serve'), ['--version'], { timeout: 15e3 }); return true; } catch { return false; }
}

// Download and unpack kiwix-tools (the "musl" build: one self-contained
// program per tool, which runs on Alpine Linux).
async function install() {
  if (state.installing) return;
  state.installing = true;
  state.error = '';
  try {
    if (await installed()) { state.version = config.KIWIX_VERSION; return; }
    const name = `kiwix-tools_linux-${arch()}-musl-${config.KIWIX_VERSION}`;
    const url = `${config.KIWIX_TOOLS}${name}.tar.gz`;
    note(`Downloading ${name}.tar.gz from Kiwix`);
    fs.mkdirSync(KIWIX_DIR, { recursive: true });
    const tgz = path.join(KIWIX_DIR, 'download.tar.gz');
    // The expected checksum, published beside the file ("<md5>  <name>").
    const sumRes = await fetch(url + '.md5', { headers: { 'User-Agent': config.USER_AGENT }, signal: AbortSignal.timeout(30e3) });
    if (!sumRes.ok) throw new Error(`Kiwix's server answered ${sumRes.status} for the checksum.`);
    const want = (await sumRes.text()).trim().split(/\s+/)[0].toLowerCase();
    // The tools themselves (about 20 MB).
    const res = await fetch(url, { headers: { 'User-Agent': config.USER_AGENT }, signal: AbortSignal.timeout(10 * 60e3) });
    if (!res.ok || !res.body) throw new Error(`Kiwix's server answered ${res.status}.`);
    await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tgz));
    const got = crypto.createHash('md5').update(fs.readFileSync(tgz)).digest('hex');
    if (!/^[0-9a-f]{32}$/.test(want) || got !== want) throw new Error('The download was damaged (its checksum didn\'t match). It will be tried again.');
    // Unpack into a fresh folder, then move the programs into place.
    const tmp = path.join(KIWIX_DIR, 'unpack');
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    await run('tar', ['-xzf', tgz, '-C', tmp]);
    const inner = fs.readdirSync(tmp).map((d) => path.join(tmp, d)).find((d) => fs.statSync(d).isDirectory()) || tmp;
    fs.rmSync(toolsDir(config.KIWIX_VERSION), { recursive: true, force: true });
    fs.renameSync(inner, toolsDir(config.KIWIX_VERSION));
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.rmSync(tgz, { force: true });
    for (const f of fs.readdirSync(toolsDir(config.KIWIX_VERSION))) fs.chmodSync(path.join(toolsDir(config.KIWIX_VERSION), f), 0o755);
    if (!(await installed())) throw new Error('kiwix-serve was installed but doesn\'t start on this server.');
    state.version = config.KIWIX_VERSION;
    note(`Installed kiwix-tools ${config.KIWIX_VERSION}`);
  } catch (e) {
    state.error = `Couldn't install the Kiwix reader: ${e.message}`;
    note(state.error);
    throw e;
  } finally {
    state.installing = false;
  }
}

// ---------- The book list and kiwix-serve ----------

// Every .zim file in the library folder (finished downloads only).
function zimFiles() {
  try {
    return fs.readdirSync(config.LIBRARY_DIR).filter((f) => /\.zim$/i.test(f) && !f.startsWith('.'))
      .map((f) => path.join(config.LIBRARY_DIR, f))
      .filter((f) => fs.statSync(f).isFile());
  } catch { return []; }
}

let child = null;          // the running kiwix-serve
let stopping = false;      // true while we stop it on purpose
let restartTimer = null;

// Stop kiwix-serve (if running) and wait for it to exit.
function stop() {
  return new Promise((resolve) => {
    clearTimeout(restartTimer);
    if (!child) return resolve();
    stopping = true;
    const c = child;
    c.once('exit', () => resolve());
    c.kill('SIGTERM');
    setTimeout(() => { try { c.kill('SIGKILL'); } catch { /* already gone */ } }, 5000).unref();
  });
}

// Start kiwix-serve for the current book list. If it stops by itself, it's
// started again after a few seconds.
function start() {
  if (child) return;
  const args = ['--library', '--address', '127.0.0.1', '--port', String(config.KIWIX_PORT), '--urlRootLocation', ROOT, '--skipInvalid', LIBRARY_XML];
  child = spawn(bin('kiwix-serve'), args, { stdio: ['ignore', 'pipe', 'pipe'] });
  state.running = true;
  state.startedAt = new Date().toISOString();
  stopping = false;
  note('Reader started');
  const onLine = (buf) => { for (const line of String(buf).split('\n')) if (line.trim()) note(line.trim().slice(0, 300)); };
  child.stdout.on('data', onLine);
  child.stderr.on('data', onLine);
  child.on('exit', (code, signal) => {
    child = null;
    state.running = false;
    if (stopping) return;
    note(`Reader stopped (${signal || 'code ' + code}); starting it again in 5 seconds`);
    restartTimer = setTimeout(() => { if (zimFiles().length) start(); }, 5000);
  });
}

// Rebuild library.xml from the .zim files with kiwix-manage, then restart
// kiwix-serve so it shows exactly those books. Calls are queued, never overlap.
let refreshing = Promise.resolve();
function refresh() {
  refreshing = refreshing.then(doRefresh, doRefresh);
  return refreshing;
}
async function doRefresh() {
  if (!(await installed())) { try { await install(); } catch { return; } }
  const files = zimFiles();
  await stop();
  fs.rmSync(LIBRARY_XML, { force: true });
  state.books = [];
  if (!files.length) { note('No books yet: the reader starts when the first one is downloaded'); return; }
  // Add each file on its own, so one damaged file doesn't stop the others.
  for (const f of files) {
    try { await run(bin('kiwix-manage'), [LIBRARY_XML, 'add', f]); } catch (e) { note(`Skipped ${path.basename(f)}: ${e.message}`); }
  }
  if (!fs.existsSync(LIBRARY_XML)) { state.error = 'None of the .zim files could be opened.'; return; }
  state.error = '';
  start();
  // Wait (up to 20 s) until it answers, then read its book list.
  for (let i = 0; i < 40; i++) {
    try { state.books = await loadBooks(); return; } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
  note('The reader didn\'t answer within 20 seconds');
}

// ---------- Talking to kiwix-serve ----------

// GET a path from kiwix-serve (e.g. "/k/suggest?..."). Resolves { status, headers, body }.
function get(p, { timeout = 20e3 } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.get({ host: '127.0.0.1', port: config.KIWIX_PORT, path: p, timeout }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
      res.on('error', reject);
    });
    req.on('timeout', () => req.destroy(new Error('The reader took too long to answer.')));
    req.on('error', reject);
  });
}

// Decode the five XML entities (and numeric ones) in a piece of text.
function unxml(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
    if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)));
    return { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }[e.toLowerCase()];
  });
}
// The text of the first <tag>…</tag> in `xml`.
const tagText = (xml, tag) => { const m = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`).exec(xml); return m ? unxml(m[1]).trim() : ''; };

// The books kiwix-serve shows, from its own catalogue:
// [{ id, name (used in addresses), title, summary, language, articleCount, mediaCount, size, icon }]
async function loadBooks() {
  const r = await get(`${ROOT}/catalog/v2/entries?count=-1`);
  if (r.status !== 200) throw new Error(`Reader answered ${r.status}`);
  const out = [];
  for (const m of r.body.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const e = m[1];
    const content = /<link[^>]*type="text\/html"[^>]*href="([^"]+)"/.exec(e);
    const icon = /<link[^>]*rel="http:\/\/opds-spec.org\/image\/thumbnail"[^>]*href="([^"]+)"/.exec(e);
    const zim = /<link[^>]*type="application\/x-zim"[^>]*length="(\d+)"/.exec(e);
    out.push({
      id: tagText(e, 'id').replace(/^urn:uuid:/, ''),
      name: content ? decodeURIComponent(unxml(content[1]).split('/').pop()) : tagText(e, 'name'),
      catalogName: tagText(e, 'name'),            // e.g. "wikipedia_en_all" (same in the online library)
      flavour: tagText(e, 'flavour'),             // e.g. "maxi", "nopic", "mini"
      title: tagText(e, 'title'),
      summary: tagText(e, 'summary'),
      language: tagText(e, 'language'),
      articleCount: Number(tagText(e, 'articleCount')) || 0,
      mediaCount: Number(tagText(e, 'mediaCount')) || 0,
      issued: tagText(e, 'dc:issued') || tagText(e, 'updated'),
      size: zim ? Number(zim[1]) : 0,
      icon: icon ? unxml(icon[1]) : '',
    });
  }
  return out.sort((a, b) => a.title.localeCompare(b.title));
}

// Pass one browser request through to kiwix-serve. Only GET and HEAD, and
// none of the browser's cookies are passed on. `scripts` = whether articles
// may run their own scripts (see the Settings page).
function proxy(req, res, { scripts = false } = {}) {
  if (!child) {
    res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end('<p style="font:14px sans-serif">The reader isn\'t running yet. Download a book first, or try again in a moment.</p>');
  }
  const headers = { ...req.headers };
  delete headers.cookie;
  delete headers.authorization;
  const up = http.request({ host: '127.0.0.1', port: config.KIWIX_PORT, method: req.method, path: req.url, headers }, (r) => {
    const h = { ...r.headers };
    // Articles are shown inside this app only, and (unless allowed) can't run scripts.
    h['x-frame-options'] = 'SAMEORIGIN';
    h['x-content-type-options'] = 'nosniff';
    h['content-security-policy'] = `sandbox allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms${scripts ? ' allow-scripts' : ''}; frame-ancestors 'self'`;
    res.writeHead(r.statusCode, h);
    r.pipe(res);
  });
  up.on('error', () => { if (!res.headersSent) { res.writeHead(502, { 'Content-Type': 'text/plain' }); } res.end('The reader didn\'t answer.\n'); });
  // If the browser goes away (closed tab, skipped video), stop asking kiwix-serve.
  res.on('close', () => { if (!res.writableEnded) up.destroy(); });
  return up.end();
}

module.exports = { install, refresh, stop, get, proxy, unxml, tagText, zimFiles, state, ROOT, books: () => state.books };
