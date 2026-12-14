// Guarda la página de GitHub en el teléfono para que la app abra sin señal.
var CACHE = 'gym-2026-12-11-1330';
var ARCHIVOS = ['./', 'index.html', 'app.html', 'manifest.json', 'icon-192.png', 'icon-512.png', 'icon-maskable-512.png'];

self.addEventListener('install', function (e) {
  e.waitUntil(caches.open(CACHE).then(function (c) {
    // Uno por uno: si falta un ícono, lo demás se guarda igual.
    return Promise.all(ARCHIVOS.map(function (a) { return c.add(a).catch(function () {}); }));
  }).then(function () { return self.skipWaiting(); }));
});

self.addEventListener('activate', function (e) {
  e.waitUntil(caches.keys().then(function (ks) {
    return Promise.all(ks.filter(function (k) { return k.indexOf('gym-') === 0 && k !== CACHE; }).map(function (k) { return caches.delete(k); }));
  }).then(function () { return self.clients.claim(); }));
});

function conTiempo(p, ms) {
  return new Promise(function (ok, mal) {
    var t = setTimeout(function () { mal(new Error('lento')); }, ms);
    p.then(function (r) { clearTimeout(t); ok(r); }, function (er) { clearTimeout(t); mal(er); });
  });
}

self.addEventListener('fetch', function (e) {
  var req = e.request;
  if (req.method !== 'GET') return;
  var url = new URL(req.url);
  // Letras de Google Fonts: primero lo guardado.
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    e.respondWith(caches.open(CACHE).then(function (c) {
      return c.match(req).then(function (r) {
        return r || fetch(req).then(function (res) { if (res && (res.ok || res.type === 'opaque')) c.put(req, res.clone()); return res; });
      });
    }));
    return;
  }
  if (url.origin !== self.location.origin) return;
  // Archivos de este sitio: primero la red (para tener lo último) y, si no hay señal, lo guardado.
  e.respondWith(caches.open(CACHE).then(function (c) {
    return conTiempo(fetch(req), 4000).then(function (res) {
      if (res && res.ok) c.put(req, res.clone());
      return res;
    }).catch(function () {
      return c.match(req, { ignoreSearch: true }).then(function (r) { return r || Response.error(); });
    });
  }));
});
