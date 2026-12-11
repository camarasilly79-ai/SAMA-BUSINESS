const CACHE = "sama-business-shell-v45";

const BASE = self.registration.scope;
const SUPABASE_SDK_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js";

const CORE_FILES = [
  "./",
  "./index.html",
  "./styles.css?v=20261211brand1",
  "./features.js?v=20261211pdfwolof1",
  "./app.js?v=20261211englishsettings1",
  "./manifest.webmanifest",
  "./assets/icon.svg",
  "./assets/sama-business-logo.svg",
  "./assets/clean_modern_app_icon_style_logo_on_a_white_backgr.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);

    for (const file of CORE_FILES) {
      try {
        await cache.add(new Request(new URL(file, BASE), {
          cache: "reload"
        }));
      } catch (error) {
        console.warn("Fichier essentiel non mis en cache :", file, error);
      }
    }

    // Le SDK Supabase est nécessaire au démarrage, même si le réseau
    // disparaît après l'installation. On le conserve dans le cache local.
    try {
      await cache.add(new Request(SUPABASE_SDK_URL, {
        mode: "cors",
        credentials: "omit",
        cache: "reload"
      }));
    } catch (error) {
      console.warn("SDK Supabase non mis en cache :", error);
    }

    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) =>
              key.startsWith("sama-business-shell-") &&
              key !== CACHE
            )
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;

  if (request.method !== "GET") return;

  const url = new URL(request.url);
  const isSupabaseSdk = url.href === SUPABASE_SDK_URL;

  // Les autres ressources externes ne sont pas interceptées.
  if (url.origin !== self.location.origin && !isSupabaseSdk) return;

  if (isSupabaseSdk) {
    // Cache-first pour le SDK : il doit rester disponible hors connexion.
    event.respondWith((async () => {
      const cached = await caches.match(request);
      if (cached) return cached;

      try {
        const response = await fetch(request);
        if (response && response.ok) {
          const cache = await caches.open(CACHE);
          await cache.put(request, response.clone());
        }
        return response;
      } catch (error) {
        return Response.error();
      }
    })());
    return;
  }

  event.respondWith(
    fetch(request)
      .then((response) => {
        if (response && response.ok) {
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
            await caches.match(new URL("./index.html", BASE).href)
          ) || Response.error();
        }

        return Response.error();
      })
  );
});
