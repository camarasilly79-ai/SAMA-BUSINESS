
const CACHE = "sama-business-shell-v2";

const ASSETS = [
  "./",
  "./index.html",
  "./styles.css",
  "./app.js",
  "./features.js",
  "./manifest.webmanifest",
  "./assets/icon.svg"
];

// Installation : mise en cache des fichiers essentiels
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      for (const asset of ASSETS) {
        try {
          await cache.add(asset);
        } catch (error) {
          console.warn("Fichier non mis en cache :", asset, error);
        }
      }
    })
  );

  self.skipWaiting();
});

// Activation : suppression des anciens caches de l'application
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then(async (keys) => {
      await Promise.all(
        keys
          .filter((key) =>
            key.startsWith("sama-business-shell-") &&
            key !== CACHE
          )
          .map((key) => caches.delete(key))
      );
    }).then(() => self.clients.claim())
  );
});

// Réseau prioritaire pour les fichiers de l'application
self.addEventListener("fetch", (event) => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);

  // Ne pas intercepter Supabase, les API ou les autres domaines
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((cache) => {
            cache.put(request, copy);
          });
        }

        return response;
      })
      .catch(async () => {
        const cached = await caches.match(request);

        if (cached) return cached;

        if (request.mode === "navigate") {
          return (
            await caches.match("./index.html")
          ) || Response.error();
        }

        return Response.error();
      })
  );
});
