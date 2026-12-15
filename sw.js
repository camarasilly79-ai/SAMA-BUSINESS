const CACHE = "sama-business-shell-mobile-v111.4.1";

const BASE = self.registration.scope;
const SUPABASE_SDK_URL = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js";

const CORE_FILES = [
  "./",
  "./index.html",
  "./help.html",
  "./guide.html",
  "./pilot.js?v=release88",
  "./terms.html",
  "./privacy.html",
  "./install.js?v=75",
  "./styles.css?v=release88",
  "./features.js?v=109.4-i18n",
  "./app.js?v=111.3.1",
  "./commerce.js?v=111.4.1",
  "./compact-nav.js?v=111.3.2",
  "./compact-nav.css?v=111.3.2",
  "./quick-sale.js?v=111.4",
  "./quick-sale.css?v=110.2",
  "./mobile-tools.css?v=111.3.1",
  "./mobile-tools.js?v=111.3.1",
  "./sale-receipt.js?v=111.3.1",
  "./performance.js?v=109.7-i18n",
  "./performance.css?v=97",
  "./network-team.js?v=95",
  "./network-team.css?v=95",
  "./support.css?v=7",
  "./support.js?v=7",
  "./announcements.css?v=8",
  "./announcements.js?v=8",
  "./contact.js?v=8",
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
        console.error("Installation annulée : fichier essentiel indisponible :", file, error);
        throw error;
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

      const cachedSdk = await cache.match(SUPABASE_SDK_URL);
      if (!cachedSdk) {
        throw new Error("Le SDK Supabase n'est pas présent dans le cache.");
      }
    } catch (error) {
      console.error("Installation annulée : SDK Supabase non disponible hors connexion.", error);
      // Ne pas activer une version qui ne peut pas démarrer sans réseau.
      // Le navigateur conservera le service worker précédent et réessaiera
      // l'installation lors d'une prochaine visite en ligne.
      throw error;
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

