/* Gym service worker:
   - navigation requests: network-first, offline falls back to the app shell
   - static assets: stale-while-revalidate (instant from cache, refreshed behind)
   A failed script request must never return index.html — that surfaced as a
   parse error in the gym basement. Only navigations get the shell.          */
/* B3-31: CACHE and CACHE-HASH move together — tools/check-sw-cache.js hashes
   the ASSETS contents and fails when the recorded hash no longer matches, so a
   changed asset can't ship without a version bump.                         */
importScripts("./version.js");          // single source for the deploy tag (B3-33)
const CACHE = GYM_VERSION; // CACHE-HASH: 57db58376b1f0376
const ASSETS = [
  "./", "./index.html", "./version.js", "./style.css",
  "./program.js", "./store.js", "./timer.js", "./machine.js", "./stats.js", "./rest.js", "./restctl.js", "./app.js",
  "./manifest.webmanifest", "./icon-192.png", "./icon-512.png"
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

/* P2: rest banners when the phone is locked. The Worker (worker/README.md)
   sends one JSON body shaped for both delivery paths: Safari 18.4+ reads the
   declarative {"web_push":8030, notification} form and shows it without
   waking this worker at all; iOS 16.4–18.3 and the other browsers fall back
   to this handler. The handler must always end in exactly one
   showNotification — a push that shows nothing gets the subscription
   revoked on iOS. (On Safari 18.4+ this handler never runs: the
   declarative body is shown by the browser itself.) Same tag as the
   in-app banners, so the paths replace each other instead of stacking.  */
self.addEventListener("push", (e) => {
  e.waitUntil((async () => {
    let n = null;
    try {
      const d = e.data ? e.data.json() : null;
      /* a notification without a title would throw in showNotification —
         the one crash shape that ends in a no-show (and a revocation)    */
      if (d && d.notification && typeof d.notification.title === "string" && d.notification.title) n = d.notification;
    } catch (err) { /* corrupt body — still show something, never no-show */ }
    if (!n) n = { title: "Gym", body: "Rest update" };
    await self.registration.showNotification(n.title, n);
  })());
});

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  e.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((cs) => {
      for (let i = 0; i < cs.length; i++) {
        if (cs[i].url.indexOf(self.location.origin) === 0 && cs[i].focus) return cs[i].focus();
      }
      return self.clients.openWindow("./");
    })
  );
});

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET" || new URL(req.url).origin !== self.location.origin) return;

  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((res) => {
          /* a transient 500/404 must never replace the offline shell */
          if (res.ok) {
            const copy = res.clone();
            e.waitUntil(caches.open(CACHE).then((c) => c.put("./index.html", copy)).catch(() => {}));
          }
          return res;
        })
        .catch(() => caches.match("./index.html"))
    );
    return;
  }

  e.respondWith(
    caches.open(CACHE).then((cache) =>
      cache.match(req).then((hit) => {
        if (!hit) {
          return fetch(req).then((res) => {
            if (res && res.ok) e.waitUntil(cache.put(req, res.clone()).catch(() => {}));
            return res;
          });
        }
        /* stale-while-revalidate, but conditionally: an unchanged asset costs a
           304 header instead of re-downloading ~315 KB of JS/CSS on every load. */
        const cond = {};
        const etag = hit.headers.get("etag");
        if (etag) cond["If-None-Match"] = etag;
        else {
          const lm = hit.headers.get("last-modified");
          if (lm) cond["If-Modified-Since"] = lm;
        }
        return fetch(req, { headers: cond })
          .then((res) => {
            if (res.status === 304) return hit;
            /* a non-ok revalidation must not replace or be served over the
               good cached copy — the gym basement still gets the app */
            if (res.ok) {
              e.waitUntil(cache.put(req, res.clone()).catch(() => {}));
              return res;
            }
            return hit;
          })
          .catch(() => hit);
      })
    )
  );
});
