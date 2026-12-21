/* ezWinner — service worker PWA.
 *
 * Règles (leçon NOETIQ) :
 * - Cache versionné : bumper CACHE_VERSION à CHAQUE publication qui
 *   change le code livré, sinon le correctif reste invisible sur le
 *   téléphone.
 * - Précache tout-ou-rien : si un fichier de l'app shell échoue,
 *   l'installation avorte et le cache incomplet est supprimé — jamais
 *   de shell mélangé entre deux versions.
 * - Scores jamais périmés : docs.google.com (CSV PRONOAPP) et
 *   script.google.com (votes, xG, historique) vont TOUJOURS au réseau,
 *   sans lecture ni écriture de cache.
 * - index.html en network-first (repli cache hors ligne) ; images
 *   statiques en cache-first.
 */
const CACHE_VERSION = "ezwinner-v2";
const APP_SHELL = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "logo.png",
  "icon-maskable-512.png",
  "fond.webp"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    try {
      // addAll est atomique : un seul échec rejette tout le lot.
      await cache.addAll(APP_SHELL);
    } catch (err) {
      // Ne pas laisser un shell incomplet actif.
      await caches.delete(CACHE_VERSION);
      throw err;
    }
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const names = await caches.keys();
    await Promise.all(
      names.filter((name) => name !== CACHE_VERSION)
           .map((name) => caches.delete(name))
    );
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Données vivantes : réseau uniquement, jamais de cache.
  if (url.hostname === "docs.google.com" ||
      url.hostname === "script.google.com" ||
      url.hostname.endsWith(".googleusercontent.com")) {
    return; // comportement navigateur par défaut
  }

  // Hors même origine : laisser passer sans intercepter.
  if (url.origin !== self.location.origin) return;

  const isNavigation = request.mode === "navigate";
  const isHtml = isNavigation || url.pathname.endsWith("/") ||
                 url.pathname.endsWith(".html");

  if (isHtml) {
    // Network-first : la page fraîche d'abord, cache seulement hors ligne.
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

  // Statique même origine (images, manifeste) : cache-first,
  // puis réseau avec mise en cache opportuniste.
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
