/* ezWinner — service worker PWA.
 *
 * Règles (leçon NOETIQ) :
 * - Cache versionné : bumper CACHE_VERSION à CHAQUE publication qui
 *   change le code livré, sinon le correctif reste invisible sur le
 *   téléphone.
 * - Précache : fichiers critiques (./, index.html, manifeste) en
 *   tout-ou-rien — si l'un échoue, l'installation avorte et le cache
 *   incomplet est supprimé. Fichiers non critiques (icônes, fond)
 *   précachés un par un, échecs individuels tolérés : un 404 pendant
 *   une fenêtre de déploiement ne doit jamais empêcher le service
 *   worker (et donc l'installabilité PWA) de s'installer.
 * - Scores jamais périmés : docs.google.com (CSV PRONOAPP) et
 *   script.google.com (xG, historique) vont TOUJOURS au réseau,
 *   sans lecture ni écriture de cache.
 * - index.html en network-first (repli cache hors ligne) ; images
 *   statiques en cache-first.
 */
const CACHE_VERSION = "ezwinner-v30";
const APP_SHELL_CRITICAL = [
  "./",
  "index.html",
  "manifest.webmanifest"
];
const APP_SHELL_OPTIONAL = [
  "logo.png",
  "icon-192.png",
  "icon-512.png",
  "icon-maskable-512.png",
  "fond.webp"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    try {
      // addAll est atomique : un seul échec critique rejette le lot.
      await cache.addAll(APP_SHELL_CRITICAL);
    } catch (err) {
      // Ne pas laisser un shell incomplet actif.
      await caches.delete(CACHE_VERSION);
      throw err;
    }
    // Non critiques : un par un, échecs tolérés (404 transitoire OK).
    await Promise.allSettled(
      APP_SHELL_OPTIONAL.map((path) => cache.add(path))
    );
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

// ===== Web Push v24 (actif quand VAPID + Edge Function sont configurés) =====
self.addEventListener("push", (event) => {
  let data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) {
    data = { title: "ezWinner", body: event.data ? event.data.text() : "" };
  }
  const title = data.title || "ezWinner";
  event.waitUntil(self.registration.showNotification(title, {
    body: data.body || "",
    icon: "icon-192.png",
    badge: "icon-192.png",
    tag: data.tag || "ezwinner-ticket",
    data: { section: data.section || "montante", url: data.url || "./#montante" }
  }));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const section = (event.notification.data && event.notification.data.section) || "montante";
  const target = new URL("./#" + section, self.registration.scope).href;
  event.waitUntil((async () => {
    const clients = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (const client of clients) {
      if ("focus" in client) {
        try { await client.navigate(target); } catch (e) {}
        return client.focus();
      }
    }
    return self.clients.openWindow(target);
  })());
});
