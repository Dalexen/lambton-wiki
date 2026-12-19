'use strict';
// ============================================================================
// config.js — every setting Wiki (codename Lambton) reads from its
// environment. All are optional; the defaults suit the Docker install.
// ============================================================================

// An environment variable, trimmed, or a default.
function env(name, fallback = '') {
  const v = process.env[name];
  return v === undefined || v.trim() === '' ? fallback : v.trim();
}
// Make sure a base address ends with exactly one "/".
const slash = (u) => u.replace(/\/+$/, '') + '/';

module.exports = {
  APP_NAME: env('APP_NAME', 'Wiki'),                       // name in the header
  WEB_PORT: Number(env('WEB_PORT', '8090')),               // the pages you use
  DATA_DIR: env('DATA_DIR', '/data'),                      // settings, the reader program, its book list
  LIBRARY_DIR: env('LIBRARY_DIR', '/library'),             // the downloaded .zim files (often many GB)
  LIBRARY_HINT: env('LIBRARY_HINT', ''),                   // where that folder is on the server, shown on the pages (e.g. /DATA/Wiki)
  ALLOW_PUBLIC: env('ALLOW_PUBLIC', 'false') === 'true',   // false: only home-network and VPN addresses may connect
  // WebMail's address, for signing in with WebMail accounts (e.g.
  // http://192.168.12.147:8085). Empty = Wiki has its own admin password.
  WEBMAIL_URL: env('WEBMAIL_URL', ''),
  ACCOUNTS_URL: env('ACCOUNTS_URL', ''),                    // the Accounts app's address, for signing in with home accounts (checked before WEBMAIL_URL)

  // Kiwix: the open-source offline reader for .zim files. kiwix-serve runs
  // inside this app on a private port; the pages pass articles through.
  KIWIX_PORT: Number(env('KIWIX_PORT', '8091')),           // kiwix-serve's port (only this app talks to it)
  KIWIX_VERSION: env('KIWIX_VERSION', '3.8.2'),            // which kiwix-tools release to install
  KIWIX_TOOLS: slash(env('KIWIX_TOOLS', 'https://download.kiwix.org/release/kiwix-tools/')), // where it's downloaded from
  // The Kiwix online library: the list of every downloadable .zim file.
  CATALOG_URL: env('CATALOG_URL', 'https://library.kiwix.org/catalog/v2/entries'),
  CATALOG_BASE: env('CATALOG_BASE', 'https://library.kiwix.org'),

  USER_AGENT: 'LambtonWiki/1.0 (+https://github.com/Dalexen/lambton-wiki)', // identifies us politely to Kiwix's servers
};
