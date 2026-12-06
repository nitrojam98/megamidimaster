// MegaMidiMaster – Service Worker: offline use and receiving files via Android "Teilen"
const CACHE = 'mmm-v3';
const SHELL = ['./', './index.html', './manifest.json', './icon-192.png', './icon-512.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method === 'POST' && url.origin === location.origin && url.pathname.endsWith('/share')) { e.respondWith(handleShare(req)); return; }
  if (req.method !== 'GET') return;
  if (url.origin === location.origin) {
    // own files: always try the network first so updates arrive, fall back to the cache offline
    e.respondWith(fetch(req).then(r => { if (r.ok) { const c = r.clone(); caches.open(CACHE).then(ca => ca.put(req, c)); } return r; })
      .catch(() => caches.match(req, { ignoreSearch: true }).then(r => r || caches.match('./index.html'))));
    return;
  }
  if (/(^|\.)cdn\.jsdelivr\.net$|^fonts\.(googleapis|gstatic)\.com$/.test(url.hostname)) {
    // libraries and fonts: pinned versions, so the cache can serve them
    e.respondWith(caches.match(req).then(hit => hit || fetch(req).then(r => { const c = r.clone(); caches.open(CACHE).then(ca => ca.put(req, c)); return r; })));
  }
});

function openDb() {
  return new Promise((res, rej) => {
    const r = indexedDB.open('megamidimaster', 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('songs')) r.result.createObjectStore('songs', { keyPath: 'id' }); };
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  });
}

async function handleShare(req) {
  let n = 0;
  try {
    const form = await req.formData();
    const files = [];
    for (const f of form.getAll('file')) {
      if (!f || !f.size) continue;
      const copy = new Blob([await f.arrayBuffer()], { type: f.type || 'application/octet-stream' });
      const h = new Uint8Array(await f.slice(0, 4).arrayBuffer()), sig = String.fromCharCode(...h);
      if (sig === 'MThd') files.push({ f, copy, kind: 'midi' });
      else if (sig.startsWith('PK')) files.push({ f, copy, kind: 'mxl' });
      else if (sig !== '%PDF') files.push({ f, copy, kind: 'xml' });
    }
    if (files.length) {
      const db = await openDb();
      await new Promise((res, rej) => {
        const t = db.transaction('songs', 'readwrite'), st = t.objectStore('songs');
        for (const { f, copy, kind } of files) {
          st.put({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7), title: f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' '),
            file: f.name, kind, data: copy, added: Date.now(), played: 0, best: null, fav: false });
          n++;
        }
        t.oncomplete = res; t.onerror = () => rej(t.error);
      });
    }
  } catch (e) { n = 0; }
  return Response.redirect(new URL('./?shared=' + n, self.registration.scope).href, 303);
}
