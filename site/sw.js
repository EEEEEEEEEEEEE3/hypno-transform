/* As'ken Hypnosis — offline service worker */
const CACHE = "asken-v8";

const PRECACHE = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./art-manifest.json",
  "./community-presets.json",
  "./icon.svg",
  "./icon-192.png",
  "./icon-512.png",
  "./apple-touch-icon.png",
  "./favicon-32.png",
  "./assets/asken-bg-1.jpg",
  "./assets/asken-bg-2.jpg",
  "./assets/asken-bg-3.jpg",
  "./css/tokens.css",
  "./css/layout.css",
  "./css/components.css",
  "./css/community.css",
  "./css/vr.css",
  "./css/a11y.css",
  "./js/audio.js",
  "./js/fx.js",
  "./js/pwa.js",
  "./js/presets.js",
  "./js/tabs.js",
  "./js/vault.js",
  "./js/compat.js",
  "./js/community.js",
  "./js/vr.js",
  "./js/a11y.js",
  "./js/vendor/noble-pq.min.js"
];

// Owner-editable JSON should not stay stale until the next cache bump.
const NETWORK_FIRST = ["/community-presets.json", "/art-manifest.json"];

self.addEventListener("install", (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    // cache what we can; a missing optional file must not break install
    await Promise.allSettled(PRECACHE.map(async (url) => {
      try {
        const res = await fetch(new Request(url, { cache: "reload" }));
        if (res && res.ok) await cache.put(url, res);
      } catch (err) {}
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener("activate", (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  let url;
  try { url = new URL(req.url); } catch (err) { return; }
  if (url.origin !== self.location.origin) return;

  // Page loads: fresh page first, cached page when offline
  if (req.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const fresh = await fetch(req);
        if (fresh && fresh.ok) {
          const cache = await caches.open(CACHE);
          cache.put("./index.html", fresh.clone()).catch(() => {});
          return fresh;
        }
      } catch (err) {}
      const cache = await caches.open(CACHE);
      const cached = (await cache.match("./index.html")) || (await cache.match("./"));
      return cached || Response.error();
    })());
    return;
  }

  // Other same-origin files: cache first, then network (ignore query strings for the cache key)
  const key = url.pathname;
  event.respondWith((async () => {
    const cache = await caches.open(CACHE);
    const isNetworkFirst = NETWORK_FIRST.some((p) => key === p || key.endsWith(p));

    if (isNetworkFirst) {
      try {
        const res = await fetch(req);
        if (res && res.ok && res.type === "basic") {
          cache.put(key, res.clone()).catch(() => {});
        }
        return res;
      } catch (err) {
        const hit = await cache.match(key);
        return hit || Response.error();
      }
    }

    const hit = await cache.match(key);
    if (hit) return hit;
    try {
      const res = await fetch(req);
      if (res && res.ok && res.type === "basic") {
        cache.put(key, res.clone()).catch(() => {});
      }
      return res;
    } catch (err) {
      // Never answer a missing script/style/JSON with index.html.
      return Response.error();
    }
  })());
});
