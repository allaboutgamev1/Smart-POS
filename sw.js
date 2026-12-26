// SmartPOS offline: เก็บไฟล์หน้าแอปไว้ในเครื่อง (ไม่แตะข้อมูลร้าน)
const CACHE = 'smartpos-v1';
const HOSTS = ['cdn.tailwindcss.com', 'cdnjs.cloudflare.com', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const allowed = u => u.origin === location.origin || HOSTS.includes(u.hostname);
const good = r => r && (r.ok || r.type === 'opaque');

async function save(url, cache) {
  let res;
  try { res = await fetch(url, { mode: 'cors', cache: 'no-cache' }); }
  catch (e) { res = await fetch(url, { mode: 'no-cors' }); }
  if (!good(res)) throw new Error(url);
  const css = res.type !== 'opaque' && (res.headers.get('content-type') || '').includes('text/css') ? await res.clone().text() : '';
  await cache.put(url, res);
  // ฟอนต์และไอคอนที่อ้างใน CSS
  const fonts = [...css.matchAll(/url\(\s*["']?([^"')]+\.woff2)["']?\s*\)/g)].map(m => new URL(m[1], url).href);
  await Promise.all(fonts.map(f => save(f, cache)));
}

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k.startsWith('smartpos-') && k !== CACHE) await caches.delete(k);
  await self.clients.claim();
})()));

self.addEventListener('message', e => e.waitUntil((async () => {
  const cache = await caches.open(CACHE);
  const urls = [...new Set(e.data.urls)].filter(u => allowed(new URL(u)));
  const results = await Promise.allSettled(urls.map(u => save(u, cache)));
  e.ports[0].postMessage({ failed: urls.filter((u, i) => results[i].status === 'rejected') });
})()));

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET' || !allowed(url)) return;
  e.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const hit = await cache.match(req, { ignoreVary: true, ignoreSearch: req.mode === 'navigate' });
    const network = fetch(req).then(async res => { if (good(res)) await cache.put(req, res.clone()).catch(() => {}); return res; });
    if (req.mode === 'navigate') {
      // ออนไลน์ใช้ของใหม่ก่อน ถ้าช้าเกิน 4 วินาทีหรือไม่มีเน็ตใช้ของในเครื่อง
      if (!hit) return network;
      return Promise.race([network.then(r => r.ok ? r : hit), new Promise(ok => setTimeout(() => ok(hit), 4000))]).catch(() => hit);
    }
    if (hit) { e.waitUntil(network.catch(() => {})); return hit; }
    return network;
  })());
});
