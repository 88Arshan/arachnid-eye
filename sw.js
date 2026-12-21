/* Arachnid Eye service worker: the app works offline once opened.
   The shell (page, scripts, styles, fonts, images) is saved at install; the version changes whenever the shell
   does, and old copies are dropped. Data (the encrypted notes and news, and lock.json) is fetched fresh when online
   and the last copy is used when offline; it is kept encrypted, as published. Other sites are never touched. */
var VERSION = "798a6766f12d";
var SHELL = ["./", "app.css", "app.js", "fonts/inter-latin-400-normal.woff2", "fonts/inter-latin-500-normal.woff2", "fonts/inter-latin-600-normal.woff2", "fonts/inter-latin-700-normal.woff2", "fonts/inter-latin-ext-400-normal.woff2", "fonts/inter-latin-ext-500-normal.woff2", "fonts/inter-latin-ext-600-normal.woff2", "fonts/inter-latin-ext-700-normal.woff2", "fonts/source-serif-4-latin-600-normal.woff2", "fonts/source-serif-4-latin-ext-600-normal.woff2", "img/emblem.png", "img/favicon-32.png", "img/favicon-64.png", "img/icon-192.png", "img/web-pc.webp", "img/web-phone.webp", "index.html", "manifest.webmanifest", "notes_app.css", "notes_app.js", "subjects_app.css", "subjects_app.js"];
var CACHE = "arachnid-eye-shell-" + VERSION;
var DATA = "arachnid-eye-data";

self.addEventListener("install", function (e) {
  /* Every shell file straight from the site (cache "reload"), never the browser's own copy: GitHub Pages lets a
     browser keep a file 10 minutes, and that old index.html / app.js would be saved as the new version and stay
     until the next one (found by the update test, 21 Dec 2026). */
  e.waitUntil(caches.open(CACHE).then(function (c) {
    return c.addAll(SHELL.map(function (u) { return new Request(u, { cache: "reload" }); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener("activate", function (e) {
  e.waitUntil(caches.keys().then(function (keys) {
    return Promise.all(keys.filter(function (k) { return k.indexOf("arachnid-eye-") === 0 && k !== CACHE && k !== DATA; })
                           .map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function fresh(req) {                               /* network first; the last good copy when offline */
  return fetch(req, { cache: "no-cache" }).then(function (r) {
    if (r && r.ok) {
      var copy = r.clone();
      caches.open(DATA).then(function (c) {
        return c.delete(req, { ignoreSearch: true }).then(function () { return c.put(req, copy); });
      });
    }
    return r;
  }).catch(function () {
    return caches.open(DATA).then(function (c) { return c.match(req, { ignoreSearch: true }); }).then(function (hit) {
      return hit || new Response(JSON.stringify({ offline: true }), { status: 503, headers: { "Content-Type": "application/json" } });
    });
  });
}

function saved(req) {                               /* the shell: the saved copy, else the network (and save it) */
  return caches.match(req, { ignoreSearch: true }).then(function (hit) {
    return hit || fetch(req).then(function (r) {
      if (r && r.ok && r.type === "basic") {
        var copy = r.clone();
        caches.open(CACHE).then(function (c) { c.put(req, copy); });
      }
      return r;
    });
  });
}

self.addEventListener("fetch", function (e) {
  var req = e.request;
  if (req.method !== "GET") return;
  var url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.indexOf("/data/") >= 0) { e.respondWith(fresh(req)); return; }
  if (req.mode === "navigate") {
    e.respondWith(caches.match("./").then(function (hit) { return hit || fetch(req); }).catch(function () { return fetch(req); }));
    return;
  }
  e.respondWith(saved(req));
});
