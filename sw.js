// İvme'nin kapısı: uygulamanın dosyaları sunucuda şifreli durur, yalnız parolası girilmiş telefonda burada açılır.
// kilit.json her açılışta internetten sorulur; değişmediyse her şey telefondaki kopyadan gelir. İnternet yoksa son kopya kullanılır.
const KAPI = 'ivme-kapi-1', VERI = 'ivme-veri-1';
const HERKESE = ['ivme-192.png', 'ivme-512.png', 'ivme-maskable.png', 'manifest.webmanifest'];
const kok = new URL('./', self.registration.scope).pathname;
const coz64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), yazi = (s) => new TextEncoder().encode(s);

/* ---------- anahtar: IndexedDB, dışarı verilemeyen CryptoKey ---------- */
const depo = (tur, is) => new Promise((tamam, hata) => {
  const a = indexedDB.open('ivme-kapi', 1);
  a.onupgradeneeded = () => a.result.createObjectStore('a');
  a.onerror = () => hata(a.error);
  a.onsuccess = () => { const db = a.result, t = db.transaction('a', tur), r = is(t.objectStore('a')); t.oncomplete = () => { db.close(); tamam(r && r.result); }; t.onabort = t.onerror = () => { db.close(); hata(t.error); }; };
});
async function temizle() { B = null; sonBak = 0; await depo('readwrite', (s) => s.delete('kek')); await caches.delete(VERI); }

/* ---------- açma ---------- */
async function ac(anahtar, bayt, yol) {
  const z = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: bayt.slice(0, 12), additionalData: yazi('ivme:' + yol) }, anahtar, bayt.slice(12));
  return new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
const sureli = (u, ms) => { const k = new AbortController(), t = setTimeout(() => k.abort(), ms); return fetch(u, { cache: 'no-store', signal: k.signal }).finally(() => clearTimeout(t)); };
async function parca(ad) { // içeriğe göre adlandırıldığı için bir kez inen parça hiç eskimez
  const c = await caches.open(VERI), v = await c.match(kok + 'd/' + ad); if (v) return new Uint8Array(await v.arrayBuffer());
  const r = await fetch(kok + 'd/' + ad); if (!r.ok) throw new Error('parça ' + r.status);
  const b = await r.arrayBuffer(); await c.put(kok + 'd/' + ad, new Response(b)); return new Uint8Array(b);
}
async function kilidiAc(K) { // → { id, ana, d } ; parolanın yuvası yoksa null
  const kek = await depo('readonly', (s) => s.get('kek')); if (!kek) return null;
  for (const y of K.yuva) {
    const b = coz64(y); let ham;
    try { ham = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.slice(0, 12), additionalData: yazi('ivme:yuva') }, kek, b.slice(12)); } catch (e) { continue; }
    const ana = await crypto.subtle.importKey('raw', ham, 'AES-GCM', false, ['decrypt']);
    return { id: K.id, ana, d: JSON.parse(new TextDecoder().decode(await ac(ana, await parca(K.liste), 'liste'))).d, liste: K.liste };
  }
  return null;
}
let B = null, sonBak = 0, bekleyen = null;
function bak(enCok) { // açık listeyi verir; enCok ms'den eskiyse önce kilit.json'a bakar. Kilitliyse null
  if (B && Date.now() - sonBak < enCok) return Promise.resolve(B);
  if (!bekleyen) bekleyen = yenile().finally(() => { bekleyen = null; });
  return bekleyen;
}
async function yenile() {
  if (!await depo('readonly', (s) => s.get('kek'))) return (B = null);
  const c = await caches.open(VERI); let K = null;
  try { const r = await sureli(kok + 'kilit.json?ts=' + Date.now(), 6000); if (r.ok) K = await r.json(); } catch (e) { /* çevrimdışı */ }
  if (K && K.yuva) {
    if (B && B.id === K.id) { sonBak = Date.now(); return B; }
    try {
      const Y = await kilidiAc(K);
      if (!Y) { await temizle(); return null; } // bu telefonun parolası listeden çıkarılmış
      await c.put(kok + 'kilit.json', new Response(JSON.stringify(K))); B = Y; sonBak = Date.now(); return B;
    } catch (e) { if (B) { sonBak = Date.now(); return B; } } // yeni liste henüz inmedi: eldekiyle sür
  }
  if (B) { sonBak = Date.now(); return B; }
  const e = await c.match(kok + 'kilit.json'); if (!e) throw new Error('internet yok');
  B = await kilidiAc(await e.json()); sonBak = Date.now(); return B;
}
async function dosya(yol, enCok) {
  for (let tur = 0; ; tur++) {
    const L = await bak(tur ? 0 : enCok); if (!L) return new Response('', { status: 403 });
    const e = L.d[yol]; if (!e) return new Response('', { status: 404 });
    try { return new Response(await ac(L.ana, await parca(e[0]), yol), { headers: { 'Content-Type': e[1], 'Cache-Control': 'no-store' } }); }
    catch (h) { if (tur) return new Response('', { status: 504 }); } // yayın tam o sırada yenilenmiş olabilir: listeyi tazeleyip bir kez daha dene
  }
}
async function onceden() { // çevrimdışı açılış için gereken parçaları indirir, listede kalmayanları siler
  const L = await bak(6e4).catch(() => null); if (!L) return;
  const c = await caches.open(VERI), gerek = new Set([L.liste, ...Object.values(L.d).map((e) => e[0])]);
  await Promise.all((await c.keys()).map((r) => { const m = new URL(r.url).pathname.split('/d/')[1]; return m && !gerek.has(m) ? c.delete(r) : null; }));
  const S = Object.values(L.d).filter((e) => e[2]).map((e) => e[0]), al = async () => { while (S.length) await parca(S.pop()).catch(() => {}); };
  await Promise.all([al(), al(), al(), al()]);
}
const acikDosya = (yol) => fetch(kok + yol, { cache: 'no-cache' }).then(async (r) => { if (r.ok) (await caches.open(KAPI)).put(kok + yol, r.clone()); return r; }).catch(async () => (await caches.match(kok + yol)) || Response.error());

/* ---------- olaylar ---------- */
self.addEventListener('install', (e) => e.waitUntil(caches.open(KAPI).then((c) => c.addAll(['', ...HERKESE].map((y) => new Request(kok + y, { cache: 'reload' })))).then(() => self.skipWaiting())));
self.addEventListener('activate', (e) => e.waitUntil(caches.keys().then((L) => Promise.all(L.filter((k) => k.startsWith('ivme-') && k !== KAPI && k !== VERI).map((k) => caches.delete(k)))).then(() => self.clients.claim())));
self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url); if (e.request.method !== 'GET' || u.origin !== location.origin || !u.pathname.startsWith(kok)) return;
  const yol = decodeURIComponent(u.pathname.slice(kok.length));
  if (yol.startsWith('d/') || yol === 'kilit.json' || yol === 'sw.js') return;
  if (e.request.mode === 'navigate') {
    e.respondWith(bak(0).then((L) => (L ? dosya('index.html', 6e4) : acikDosya(''))).then((r) => (r.ok ? r : acikDosya(''))).catch(() => acikDosya('')));
    e.waitUntil(onceden()); return;
  }
  e.respondWith(HERKESE.includes(yol) ? acikDosya(yol) : dosya(yol, u.search ? 3e3 : 6e4)); // ?ts= ile istenen veri: en güncel listeye bakılır
});
self.addEventListener('message', (e) => { if (e.data === 'kilitle') e.waitUntil(temizle()); });

/* ---------- bildirimler (Firebase) ---------- */
self.addEventListener('push', (e) => {
  let p = {};
  try { p = e.data ? e.data.json() : {}; } catch (er) { p = { body: e.data ? e.data.text() : '' }; }
  const d = Object.assign({}, p.data || {}, p.notification || {}, p.title ? p : {});
  e.waitUntil(self.registration.showNotification(d.title || 'İvme', { body: d.body || '', tag: d.tag || 'bm', renotify: true, icon: 'ivme-192.png', badge: 'ivme-192.png', data: { url: d.url || './#bugun' } }));
});
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const hedef = new URL((e.notification.data && e.notification.data.url) || './#bugun', self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((ws) => {
    for (const w of ws) if (w.url.startsWith(self.registration.scope)) { w.navigate(hedef); return w.focus(); }
    return self.clients.openWindow(hedef);
  }));
});
