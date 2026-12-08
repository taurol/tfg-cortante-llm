const VERSION = '__VERSION__';
const VERSION_DIFERIDOS = '__VERSION_DIFERIDOS__';
const PRECARGA = '__PRECARGA__';
const DIFERIDOS = '__DIFERIDOS__';
const CACHE = `cortante-${VERSION}`;
const CACHE_DIFERIDOS = `cortante-biblioteca-${VERSION_DIFERIDOS}`;
const base = new URL('./', self.location.href);
const ruta = (url) => { const p = decodeURIComponent(new URL(url).pathname.slice(base.pathname.length)); return p === '' ? 'index.html' : p; };

self.addEventListener('install', (e) => {
  e.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(PRECARGA.map((p) => new Request(new URL(p, base), { cache: 'reload' })));

    if (!self.registration.active) await self.skipWaiting();
  })());
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const nombre of await caches.keys()) {
      if (nombre.startsWith('cortante-') && nombre !== CACHE && nombre !== CACHE_DIFERIDOS) await caches.delete(nombre);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('message', (e) => { if (e.data === 'activar') self.skipWaiting(); });

function aislada(respuesta) {
  if (!respuesta || respuesta.status === 0 || respuesta.type === 'opaque') return respuesta;
  const cabeceras = new Headers(respuesta.headers);
  cabeceras.set('Cross-Origin-Opener-Policy', 'same-origin');
  cabeceras.set('Cross-Origin-Embedder-Policy', 'require-corp');
  cabeceras.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(respuesta.body, { status: respuesta.status, statusText: respuesta.statusText, headers: cabeceras });
}

self.addEventListener('fetch', (e) => {
  const pedido = e.request;
  if (pedido.method !== 'GET') return;
  const url = new URL(pedido.url);
  if (url.origin !== self.location.origin || !url.pathname.startsWith(base.pathname)) return;
  e.respondWith((async () => {
    const p = ruta(pedido.url);
    const diferido = DIFERIDOS.includes(p);
    const cache = await caches.open(diferido ? CACHE_DIFERIDOS : CACHE);
    const guardada = await cache.match(new URL(p, base), { ignoreSearch: true });
    if (guardada) return aislada(guardada);
    try {
      const fresca = await fetch(pedido);

      if (fresca.status === 200 && (diferido || PRECARGA.includes(p))) {
        e.waitUntil(cache.put(new URL(p, base), fresca.clone()).catch(() => {  }));
      }
      return aislada(fresca);
    } catch (error) {
      if (pedido.mode === 'navigate') { const inicio = await (await caches.open(CACHE)).match(new URL('index.html', base)); if (inicio) return aislada(inicio); }
      throw error;
    }
  })());
});
