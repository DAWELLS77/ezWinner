/* ezWinner v31 — Montante, Funtikets, Basket-ball. */
const CACHE_VERSION = "ezwinner-v31";
const CRITICAL = ["./", "index.html", "manifest.webmanifest"];
const OPTIONAL = ["logo.png", "icon-192.png", "icon-512.png", "icon-maskable-512.png", "fond.webp"];

self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    try {
      await cache.addAll(CRITICAL);
    } catch (err) {
      await caches.delete(CACHE_VERSION);
      throw err;
    }
    await Promise.allSettled(OPTIONAL.map(path => cache.add(path)));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(names.filter(name => name !== CACHE_VERSION).map(name => caches.delete(name)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);

  /* Tickets et résultats : toujours frais, jamais depuis le cache. */
  if (url.hostname === "docs.google.com" || url.hostname.endsWith(".googleusercontent.com")) return;
  if (url.origin !== self.location.origin) return;

  const isHtml = request.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith(".html");
  if (isHtml) {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(request);
        if (fresh && fresh.ok) {
          const cache = await caches.open(CACHE_VERSION);
          cache.put("index.html", fresh.clone());
        }
        return fresh;
      } catch (err) {
        const cached = await caches.match("index.html", { ignoreSearch: true });
        if (cached) return cached;
        throw err;
      }
    })());
    return;
  }

  event.respondWith((async () => {
    const cached = await caches.match(request, { ignoreSearch: true });
    if (cached) return cached;
    const fresh = await fetch(request);
    if (fresh && fresh.ok) {
      const cache = await caches.open(CACHE_VERSION);
      cache.put(request, fresh.clone());
    }
    return fresh;
  })());
});
