'use strict';
// ============================================================================
// catalog.js — the Kiwix online library (https://library.kiwix.org): the list
// of every book you can download, as an OPDS feed (Atom XML).
//
//   GET /catalog/v2/entries?lang=eng&category=wikipedia&q=football&start=0&count=20
//     → <feed><totalResults>…</totalResults><entry>…</entry>…</feed>
//   GET /catalog/v2/entry/<uuid>        one book
//   GET /catalog/v2/languages, /catalog/v2/categories   the filter lists
// Each entry's download link points at a ".meta4" file (a Metalink), which
// lists the file's size, SHA-256 checksum and the mirrors that have it.
// Answers are cached so browsing the list doesn't hammer Kiwix's server.
// ============================================================================
const config = require('./config');
const { unxml, tagText } = require('./kiwix');

const cache = new Map();             // url → { at, text }
const TTL = 60 * 60e3;               // keep answers for an hour

// GET a text document, with caching.
async function getText(url, ttl = TTL) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < ttl) return hit.text;
  const res = await fetch(url, { headers: { 'User-Agent': config.USER_AGENT }, signal: AbortSignal.timeout(30e3) });
  if (!res.ok) throw new Error(`The Kiwix library answered ${res.status}.`);
  const text = await res.text();
  cache.set(url, { at: Date.now(), text });
  if (cache.size > 300) cache.delete(cache.keys().next().value);
  return text;
}

// One <entry> of the feed as a plain object.
function parseEntry(e) {
  const zim = /<link[^>]*rel="http:\/\/opds-spec.org\/acquisition\/open-access"[^>]*>/.exec(e);
  const attr = (tag, name) => { const m = new RegExp(`${name}="([^"]*)"`).exec(tag || ''); return m ? unxml(m[1]) : ''; };
  const icon = /<link[^>]*rel="http:\/\/opds-spec.org\/image\/thumbnail"[^>]*href="([^"]+)"/.exec(e);
  const meta4 = zim ? attr(zim[0], 'href') : '';
  const tags = tagText(e, 'tags').split(';');
  return {
    id: tagText(e, 'id').replace(/^urn:uuid:/, ''),
    name: tagText(e, 'name'),                   // e.g. "wikipedia_en_all"
    flavour: tagText(e, 'flavour'),             // e.g. "maxi" (everything), "nopic" (no pictures), "mini" (introductions only)
    title: tagText(e, 'title'),
    summary: tagText(e, 'summary'),
    language: tagText(e, 'language'),
    category: tagText(e, 'category'),
    articleCount: Number(tagText(e, 'articleCount')) || 0,
    mediaCount: Number(tagText(e, 'mediaCount')) || 0,
    issued: tagText(e, 'dc:issued') || tagText(e, 'updated'),
    size: Number(attr(zim && zim[0], 'length')) || 0,
    pictures: tags.includes('_pictures:yes'),
    meta4,                                      // the Metalink address
    file: meta4 ? decodeURIComponent(meta4.split('/').pop().replace(/\.meta4$/, '')) : '', // e.g. "wikipedia_en_all_maxi_2026-08.zim"
    icon: icon ? config.CATALOG_BASE + unxml(icon[1]) : '',
  };
}

// Search the library. Returns { total, entries }.
async function search({ q = '', lang = '', category = '', name = '', start = 0, count = 20 } = {}) {
  const p = new URLSearchParams({ start: String(start), count: String(count) });
  if (q) p.set('q', q.slice(0, 100));
  if (lang) p.set('lang', lang);
  if (category) p.set('category', category);
  if (name) p.set('name', name);
  const xml = await getText(`${config.CATALOG_URL}?${p}`);
  const entries = [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => parseEntry(m[1]));
  return { total: Number(tagText(xml, 'totalResults')) || entries.length, entries };
}

// One book by its catalogue id (a UUID), or null.
async function entry(id) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) return null;
  try {
    const xml = await getText(`${config.CATALOG_BASE}/catalog/v2/entry/${id}`);
    const m = /<entry>([\s\S]*?)<\/entry>/.exec(xml) || [null, xml];
    const e = parseEntry(m[1]);
    return e.id ? e : null;
  } catch { return null; }
}

// The language and category lists for the filters: [{ code, title, count }].
async function languages() {
  const xml = await getText(`${config.CATALOG_BASE}/catalog/v2/languages`, 24 * 3600e3);
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => ({
    code: tagText(m[1], 'dc:language'), title: tagText(m[1], 'title'), count: Number(tagText(m[1], 'thr:count')) || 0,
  })).filter((l) => /^[a-z]{2,3}(,[a-z]{2,3})*$/.test(l.code)).sort((a, b) => a.title.localeCompare(b.title));
}
async function categories() {
  const xml = await getText(`${config.CATALOG_BASE}/catalog/v2/categories`, 24 * 3600e3);
  return [...xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)].map((m) => tagText(m[1], 'title')).filter((c) => /^[a-z0-9_-]+$/i.test(c)).sort();
}

// Read a book's Metalink: { size, sha256, urls: [mirror addresses, best first] }.
async function metalink(meta4) {
  if (!/^https:\/\//.test(meta4)) throw new Error('Not a download address.');
  const xml = await getText(meta4, 10 * 60e3);
  const sha = /<hash type="sha-256">([0-9a-f]{64})<\/hash>/i.exec(xml);
  // <url location="us" priority="1">https://…/file.zim</url> (the publisher's <url> is skipped: it isn't a .zim)
  const urls = [...xml.matchAll(/<url([^>]*)>([^<]+)<\/url>/g)]
    .map((m) => ({ p: Number((/priority="(\d+)"/.exec(m[1]) || [0, 999])[1]), u: unxml(m[2]).trim() }))
    .filter((x) => /^https:\/\/.+\.zim$/i.test(x.u))
    .sort((a, b) => a.p - b.p).map((x) => x.u);
  // The plain address (without ".meta4") also works: Kiwix sends it to a nearby mirror.
  urls.push(meta4.replace(/\.meta4$/, ''));
  return { size: Number(tagText(xml, 'size')) || 0, sha256: sha ? sha[1].toLowerCase() : '', urls: [...new Set(urls)] };
}

// The suggested Wikipedia downloads for the home page, smallest first: the
// top 100 articles, the most-read articles ("top"), the top million ("top1m")
// and all of it ("all"), each as "mini" (introductions only), "nopic" (no
// pictures) or "maxi" (everything).
async function wikipediaChoices(lang = 'eng') {
  const r = await search({ lang, category: 'wikipedia', count: 300 });
  const pick = r.entries.filter((e) => /^wikipedia_[a-z-]+_(100|top|top1m|all)$/.test(e.name));
  // The language's own Wikipedia first, smallest first; then variants such as
  // Simple English ("wikipedia_en-simple_..."), also smallest first.
  const variant = (e) => (/^wikipedia_[a-z]+-/.test(e.name) ? 1 : 0);
  return pick.sort((a, b) => variant(a) - variant(b) || a.size - b.size);
}

module.exports = { search, entry, languages, categories, metalink, wikipediaChoices };
