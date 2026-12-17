const CACHE = "house-world-v48";
const shell = [
  "/",
  "/styles.css?v=32",
  "/app.js?v=34",
  "/vendor/three.min.js",
  "/vendor/vanta.net.min.js",
  "/vendor/gsap.min.js",
  "/vendor/globe.gl.min.js",
  "/vendor/topojson-client.min.js",
  "/vendor/countries-110m.json",
  "/fonts/dm-mono-400.ttf",
  "/fonts/dm-mono-500.ttf",
  "/fonts/space-grotesk-400.ttf",
  "/fonts/space-grotesk-500.ttf",
  "/fonts/space-grotesk-600.ttf",
  "/fonts/space-grotesk-700.ttf",
  "/legal.css?v=1",
  "/privacy.html",
  "/legal.html",
  "/icon-192.png",
  "/icon-512.png",
  "/icon.svg",
  "/manifest.webmanifest",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(shell))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("fetch", (event) => {
  if (event.request.method !== "GET" || event.request.url.includes("/api/")) return;

  event.respondWith(
    fetch(event.request)
      .then((response) => {
        const copy = response.clone();
        caches.open(CACHE).then((cache) => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request)),
  );
});
