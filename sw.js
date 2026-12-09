
const CACHE = "sama-business-shell-v37";

const BASE = self.registration.scope;

const CORE_FILES = [
  "./",
  "./index.html",
  "./styles.css?v=20261209business-settings1",
  "./features.js?v=20261209consultreadonly3",
  "./app.js?v=20261209business-settings2",
  "./manifest.webmanifest",
  "./assets/icon.svg",
  "./assets/sama-business-logo.svg"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then(async (cache) => {
      for (const file of CORE_FILES) {
        try {
          await cache.add(new Request(new URL(file, BASE), {
            cache: "reload"
          }));
        } catch (error) {
          console.warn("Cache ignoré :", file, error);
        }
      }
      await self.skipWaiting();
    })
  );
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

  if (url.origin !== self.location.origin) return;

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


