const C = 'compras-11', BASE = ['/', '/app.js', '/regras.js', '/icone-192.png'];
self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(C).then(c => c.addAll(BASE))); });
self.addEventListener('activate', e => e.waitUntil((async () => {
  for (const k of await caches.keys()) if (k !== C) await caches.delete(k);
  await self.clients.claim();
})()));
// Rede primeiro; sem sinal no mercado, abre o que está guardado.
self.addEventListener('fetch', e => {
  const u = new URL(e.request.url);
  if (e.request.method !== 'GET' || u.origin !== location.origin || u.pathname.startsWith('/api/') || u.pathname.endsWith('.webmanifest')) return;
  const nav = e.request.mode === 'navigate', chave = nav ? '/' : u.pathname;
  if (!nav && !BASE.includes(chave)) return;
  e.respondWith((async () => {
    const c = await caches.open(C);
    const rede = fetch(e.request).then(r => { if (r.ok && !r.redirected) c.put(chave, r.clone()); return r; });
    const guardado = await c.match(chave);
    if (!guardado) return rede;
    rede.catch(() => { });
    return Promise.race([rede.catch(() => guardado), new Promise(f => setTimeout(() => f(guardado), 3000))]);
  })());
});
self.addEventListener('push', e => {
  let d = {}; try { d = e.data.json(); } catch { }
  e.waitUntil(self.registration.showNotification(d.t || 'Nosso Carrinho', { body: d.b || 'A lista mudou.', tag: d.tag, icon: '/icone-192.png', lang: 'pt-BR', data: { u: d.u || '/' } }));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const u = new URL(e.notification.data?.u || '/', location.origin).href;
  e.waitUntil((async () => {
    const w = (await self.clients.matchAll({ type: 'window', includeUncontrolled: true })).find(x => new URL(x.url).pathname === new URL(u).pathname);
    if (!w) return self.clients.openWindow(u);
    w.postMessage({ aba: new URL(u).hash === '#planejados' ? 'planos' : 'mes' });
    return w.focus();
  })());
});
