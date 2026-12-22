/* Gym service worker: navigations network-first (offline → app shell);
   static assets stale-while-revalidate. A failed script request must never
   return index.html (parse error in the gym basement) — only navigations
   get the shell. B3-31: CACHE/CACHE-HASH move together (check-sw-cache.js). */
importScripts("./version.js");          // single source for the deploy tag (B3-33)
const CACHE = GYM_VERSION; // CACHE-HASH: 144a3831f70f9c36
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

/* Rest banners share one tag. iOS ignores close() on a notification younger
   than 30 s (WebKit 309940), so auto-clear runs at 32 s. A newer push resets
   the timer; a push event that showed an imperative banner holds itself open
   until the clear so the worker lives long enough on Chrome/Android.        */
const NOTIFY_TAG = "gym-rest";
const CLEAR_AFTER_MS = 32000;
let clearT = null, clearWaiters = [];
function closeRestBanners() {
  const reg = self.registration;
  if (!reg || !reg.getNotifications) return Promise.resolve();
  return reg.getNotifications({ tag: NOTIFY_TAG }).then((list) => {
    for (let i = 0; i < list.length; i++) { try { list[i].close(); } catch (e) {} }
  }).catch(() => {});
}
function scheduleClear() {
  if (clearT) clearTimeout(clearT);
  clearT = setTimeout(() => {
    clearT = null;
    const ws = clearWaiters; clearWaiters = [];
    closeRestBanners().then(() => { for (let i = 0; i < ws.length; i++) ws[i](); });
  }, CLEAR_AFTER_MS);
}
function holdForClear() { return new Promise((resolve) => { clearWaiters.push(resolve); }); }

/* P2: rest banners when locked. One JSON body serves both paths: Safari
   18.4+ shows the declarative {"web_push":8030, mutable:true} form and wakes
   this worker with the built notification; iOS 16.4–18.3 and other browsers
   fall back here. The imperative path must end in exactly one showNotification
   — a no-show gets the iOS subscription revoked.                           */
self.addEventListener("push", (e) => {
  /* Safari declarative-mutable: the platform already built the banner
     (e.notification) and shows it once this event settles. Showing another
     would duplicate it; holding the event open would delay it.            */
  if (e.notification) { scheduleClear(); return; }
  e.waitUntil((async () => {
    let n = null;
    try {
      const d = e.data ? e.data.json() : null;
      /* a notification without a title would throw in showNotification —
         the one crash shape that ends in a no-show (and a revocation)    */
      if (d && d.notification && typeof d.notification.title === "string" && d.notification.title) n = d.notification;
    } catch (err) { /* corrupt body — still show something, never no-show */ }
    if (!n) n = { title: "Gym", body: "Rest update" };
    try {
      await self.registration.showNotification(n.title, n);
    } catch (err) {
      /* a rejected showNotification is still a no-show on iOS — minimal
         fallback so the push always lands                              */
      await self.registration.showNotification("Gym", { body: "Rest update", tag: n.tag || NOTIFY_TAG });
    }
    scheduleClear();
    await holdForClear();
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
          /* a transient 500/404, or an asset URL, must never replace the shell */
          if (res.ok && /(\/|\/index\.html)$/.test(new URL(req.url).pathname)) {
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
           304 header instead of re-downloading ~291 KB of JS/CSS on every load. */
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
