'use strict';
// ============================================================================
// store.js — Wiki's own small memory: settings, downloads and recent
// activity, in /data/wiki.json. The books themselves are the .zim files in
// the library folder; this file only remembers where they came from.
// Written safely (temp file, then rename) and at most every couple of seconds.
// ============================================================================
const fs = require('fs');
const path = require('path');
const config = require('./config');

const FILE = path.join(config.DATA_DIR, 'wiki.json');
let state = null;

// A brand-new store.
function defaults() {
  return {
    settings: {
      scripts: false,          // let articles run their own scripts (off: safer; Wikipedia reads fine without)
      language: 'eng',         // the language the Library page starts with
    },
    // Downloads by catalogue id: { id, name, flavour, title, file, size, sha256, urls, received,
    //   status: queued | downloading | checking | paused | done | error, error, addedAt, finishedAt }
    downloads: {},
    log: [],                   // [{ at, text }], newest first
  };
}

// Load once, merging in settings added by newer versions.
function load() {
  if (state) return state;
  const d = defaults();
  try {
    const saved = JSON.parse(fs.readFileSync(FILE, 'utf8'));
    state = { ...d, ...saved, settings: { ...d.settings, ...(saved.settings || {}) } };
  } catch {
    state = d;
  }
  return state;
}
// Write now.
function save() {
  load();
  fs.mkdirSync(config.DATA_DIR, { recursive: true });
  fs.writeFileSync(FILE + '.tmp', JSON.stringify(state, null, 1));
  fs.renameSync(FILE + '.tmp', FILE);
}
// Write soon (progress updates become one write every two seconds).
let timer = null;
function saveSoon() {
  if (timer) return;
  timer = setTimeout(() => { timer = null; save(); }, 2000);
}
// Change and save: store.update(s => { ... }).
function update(fn) {
  load();
  fn(state);
  saveSoon();
  return state;
}
// Add a line to the activity list (the newest 200 are kept).
function event(text) {
  update((s) => { s.log.unshift({ at: new Date().toISOString(), text }); s.log.length = Math.min(s.log.length, 200); });
}

module.exports = { load, save, update, event };
