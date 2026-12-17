const test = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const C = require("../tools/check-sw-cache.js");

/* Run the real service worker in a tiny sandbox so the fetch guard can be
   exercised without a browser. Only the globals the handler touches are stubbed. */
const swSource = fs.readFileSync(path.join(__dirname, "..", "sw.js"), "utf8");
const ORIGIN = "http://localhost:4173";

function fetchHandler(overrides) {
  const o = overrides || {};
  const listeners = {};
  const cache = {
    match: () => Promise.resolve(o.hit || null),
    put: o.put || (() => Promise.resolve()),
    addAll: o.addAll || (() => Promise.resolve())
  };
  const sandbox = {
    URL: URL,
    importScripts: () => {},
    GYM_VERSION: "gym-test",
    fetch: o.fetch || (() => Promise.resolve({ ok: true, clone: () => ({}) })),
    caches: {
      open: () => Promise.resolve(cache),
      keys: o.keys || (() => Promise.resolve([])),
      delete: o.delete || (() => Promise.resolve(true)),
      match: () => Promise.resolve(null)
    },
    self: {
      location: { origin: ORIGIN },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      skipWaiting: o.skipWaiting || (() => {}),
      clients: { claim: o.claim || (() => {}) }
    }
  };
  vm.runInNewContext(swSource, sandbox);
  const handler = listeners.fetch;
  handler.install = listeners.install;
  handler.activate = listeners.activate;
  return handler;
}

function dispatch(handler, url) {
  let handled = false;
  handler({
    request: { method: "GET", mode: "no-cors", url: url },
    respondWith: () => { handled = true; },
    waitUntil: () => {}
  });
  return handled;
}

/* P2: the push handler must end in exactly one showNotification — iOS
   revokes the subscription when a push shows nothing (worker/README.md).
   The declarative {"web_push":8030} body needs no SW on Safari 18.4+;
   this handler is the fallback for older iOS and the other browsers.  */
function pushListeners(overrides) {
  const o = overrides || {};
  const listeners = {};
  const shown = [];
  const sandbox = {
    URL: URL,
    importScripts: () => {},
    GYM_VERSION: "gym-test",
    fetch: () => Promise.resolve({ ok: true, clone: () => ({}) }),
    caches: {
      open: () => Promise.resolve({ match: () => Promise.resolve(null), put: () => Promise.resolve(), addAll: () => Promise.resolve() }),
      keys: () => Promise.resolve([]),
      delete: () => Promise.resolve(true),
      match: () => Promise.resolve(null)
    },
    self: {
      location: { origin: ORIGIN },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      skipWaiting: () => {},
      registration: { showNotification: (title, opts) => { shown.push({ title: title, opts: opts }); return Promise.resolve(); } },
      clients: {
        claim: () => {},
        matchAll: o.matchAll || (() => Promise.resolve([])),
        openWindow: o.openWindow || ((u) => { opened.push(u); return Promise.resolve(); })
      }
    }
  };
  const opened = [];
  vm.runInNewContext(swSource, sandbox);
  return { listeners: listeners, shown: shown, opened: opened };
}

test("the push handler shows the payload's notification exactly once", async () => {
  const p = pushListeners();
  let done;
  p.listeners.push({
    data: { json: () => ({ web_push: 8030, notification: { title: "Rest done — GO", body: "Up now — Squat", tag: "gym-rest" } }) },
    waitUntil: (pr) => { done = pr; }
  });
  await done;
  assert.equal(p.shown.length, 1, "exactly one banner — a no-show push kills the subscription");
  assert.equal(p.shown[0].title, "Rest done — GO");
  assert.equal(p.shown[0].opts.tag, "gym-rest");
});

test("a rejected showNotification falls back to a minimal banner (never a no-show)", async () => {
  const shown = [];
  let done;
  const listeners = {};
  const sandbox = {
    URL: URL,
    importScripts: () => {},
    GYM_VERSION: "gym-test",
    fetch: () => Promise.resolve({ ok: true, clone: () => ({}) }),
    caches: {
      open: () => Promise.resolve({ match: () => Promise.resolve(null), put: () => Promise.resolve(), addAll: () => Promise.resolve() }),
      keys: () => Promise.resolve([]), delete: () => Promise.resolve(true), match: () => Promise.resolve(null)
    },
    self: {
      location: { origin: ORIGIN },
      addEventListener: (type, fn) => { listeners[type] = fn; },
      skipWaiting: () => {},
      registration: { showNotification: (title, opts) => {
        shown.push({ title: title, opts: opts });
        if (opts && opts.body && opts.body.indexOf("Up now") >= 0) return Promise.reject(new Error("bad options"));
        return Promise.resolve();
      } },
      clients: { claim: () => {}, matchAll: () => Promise.resolve([]), openWindow: () => Promise.resolve() }
    }
  };
  vm.runInNewContext(swSource, sandbox);
  listeners.push({
    data: { json: () => ({ web_push: 8030, notification: { title: "Rest done — GO", body: "Up now — Squat", tag: "gym-rest" } }) },
    waitUntil: (pr) => { done = pr; }
  });
  await done;
  assert.equal(shown.length, 2, "the rejected payload banner is retried minimal");
  assert.equal(shown[1].title, "Gym");
  assert.equal(shown[1].opts.tag, "gym-rest");
});

test("a corrupt push body still shows a fallback banner, never silence", async () => {
  const p = pushListeners();
  let done;
  p.listeners.push({
    data: { json: () => { throw new Error("bad json"); } },
    waitUntil: (pr) => { done = pr; }
  });
  await done;
  assert.equal(p.shown.length, 1);
  assert.ok(p.shown[0].title, "a fallback title is shown");
  const p2 = pushListeners();
  let done2;
  p2.listeners.push({ data: null, waitUntil: (pr) => { done2 = pr; } });
  await done2;
  assert.equal(p2.shown.length, 1, "a bodyless push shows the fallback too");
  /* a notification object without a title would throw in showNotification —
     the one crash shape that ends in a no-show (and a revocation)          */
  const p3 = pushListeners();
  let done3;
  p3.listeners.push({
    data: { json: () => ({ web_push: 8030, notification: { body: "no title here" } }) },
    waitUntil: (pr) => { done3 = pr; }
  });
  await done3;
  assert.equal(p3.shown.length, 1);
  assert.equal(p3.shown[0].title, "Gym", "a titleless notification falls back instead of throwing");
});

test("notificationclick focuses a same-origin window, else opens the app", async () => {
  const focused = [];
  const p = pushListeners({
    matchAll: () => Promise.resolve([{ url: "https://evil.example/", focus: () => Promise.resolve("evil") }, { url: ORIGIN + "/index.html", focus: () => { focused.push(1); return Promise.resolve("app"); } }]),
    openWindow: (u) => { p.opened.push(u); return Promise.resolve(); }
  });
  let done;
  p.listeners.notificationclick({ notification: { close: () => {} }, waitUntil: (pr) => { done = pr; } });
  await done;
  assert.equal(focused.length, 1, "the same-origin window is focused");
  assert.equal(p.opened.length, 0, "no new window when one exists");
  const p2 = pushListeners();
  let done2;
  p2.listeners.notificationclick({ notification: { close: () => {} }, waitUntil: (pr) => { done2 = pr; } });
  await done2;
  assert.deepEqual(p2.opened, ["./"], "no window open: the app shell opens");
});

test("SW ignores a different origin that merely starts with its origin", () => {
  const handler = fetchHandler();
  assert.equal(
    dispatch(handler, "http://localhost:41730/evil"),
    false,
    "http://localhost:41730 is a different origin and must not be handled as local"
  );
});

test("SW still handles a genuine same-origin asset request", () => {
  const handler = fetchHandler();
  assert.equal(dispatch(handler, ORIGIN + "/app.js"), true);
});

/* A warm cache takes the stale-while-revalidate branch: revalidate with the
   cached validators, and keep serving the cached body if nothing changed. */
function respondedWith(handler, url, waits) {
  let promise;
  handler({
    request: { method: "GET", mode: "no-cors", url: url },
    respondWith: (p) => { promise = p; },
    waitUntil: waits ? (p) => { waits.push(p); } : () => {}
  });
  return promise;
}

test("a cached asset is revalidated by ETag and a 304 keeps the cached body", async () => {
  const cached = { headers: { get: (k) => (k === "etag" ? '"abc"' : null) } };
  let revalidateInit;
  const handler = fetchHandler({
    hit: cached,
    fetch: (req, init) => { revalidateInit = init; return Promise.resolve({ status: 304, ok: false }); }
  });
  const result = await respondedWith(handler, ORIGIN + "/app.js");
  assert.deepEqual(revalidateInit, { headers: { "If-None-Match": '"abc"' } });
  assert.equal(result, cached, "a 304 must serve the cached body, not the bodyless 304");
});

test("a cached asset without an ETag revalidates by Last-Modified", async () => {
  const cached = { headers: { get: (k) => (k === "last-modified" ? "Mon, 01 Jan 2026" : null) } };
  let revalidateInit;
  const handler = fetchHandler({
    hit: cached,
    fetch: (req, init) => { revalidateInit = init; return Promise.resolve({ status: 200, ok: true, clone: () => ({}) }); }
  });
  await respondedWith(handler, ORIGIN + "/style.css");
  assert.deepEqual(revalidateInit, { headers: { "If-Modified-Since": "Mon, 01 Jan 2026" } });
});

test("a failed revalidation keeps serving the good cached copy", async () => {
  const cached = { headers: { get: () => null } };
  const handler = fetchHandler({
    hit: cached,
    fetch: () => Promise.reject(new Error("offline"))
  });
  const result = await respondedWith(handler, ORIGIN + "/app.js");
  assert.equal(result, cached, "the cached copy survives a network failure");
});

/* An asset write must keep the worker alive and must never reject the event
   when storage is full — the same contract as the navigation shell. */
async function assertWriteKeepsWorkerAlive(waits, release) {
  assert.equal(waits.length, 1, "the cache write is registered with the fetch event");
  let settled = false;
  waits[0].then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false, "the event stays alive while the write is in flight");
  release();
  await waits[0];
  assert.equal(settled, true);
}

test("a first-time asset keeps the worker alive until it is cached", async () => {
  let releasePut;
  const handler = fetchHandler({
    put: () => new Promise((resolve) => { releasePut = resolve; }),
    fetch: () => Promise.resolve({ ok: true, clone: () => ({}) })
  });
  const waits = [];
  await respondedWith(handler, ORIGIN + "/app.js", waits);
  await assertWriteKeepsWorkerAlive(waits, () => releasePut());
});

test("a refreshed asset keeps the worker alive until the new body is cached", async () => {
  const cached = { headers: { get: () => null } };
  let releasePut;
  const handler = fetchHandler({
    hit: cached,
    put: () => new Promise((resolve) => { releasePut = resolve; }),
    fetch: () => Promise.resolve({ status: 200, ok: true, clone: () => ({}) })
  });
  const waits = [];
  await respondedWith(handler, ORIGIN + "/app.js", waits);
  await assertWriteKeepsWorkerAlive(waits, () => releasePut());
});

test("a full storage quota on the first save does not reject the event", async () => {
  const handler = fetchHandler({
    put: () => Promise.reject(new Error("quota")),
    fetch: () => Promise.resolve({ ok: true, clone: () => ({}) })
  });
  const waits = [];
  await respondedWith(handler, ORIGIN + "/app.js", waits);
  assert.equal(waits.length, 1, "the failed write is still registered with the event");
  await waits[0];
});

test("a full storage quota on a refresh does not reject the event", async () => {
  const cached = { headers: { get: () => null } };
  const handler = fetchHandler({
    hit: cached,
    put: () => Promise.reject(new Error("quota")),
    fetch: () => Promise.resolve({ status: 200, ok: true, clone: () => ({}) })
  });
  const waits = [];
  await respondedWith(handler, ORIGIN + "/app.js", waits);
  assert.equal(waits.length, 1, "the failed refresh write is still registered with the event");
  await waits[0];
});

/* Install precaches the app; activate must evict older versions so a phone
   doesn't accumulate a fresh ~300 KB copy on every update. */
function lifecycleDone(handler, type) {
  let done;
  handler[type]({ waitUntil: (p) => { done = p; } });
  return done;
}

test("install precaches the asset list and skips waiting", async () => {
  const added = [];
  let skipped = false;
  const handler = fetchHandler({
    addAll: (names) => { added.push(...names); return Promise.resolve(); },
    skipWaiting: () => { skipped = true; }
  });
  await lifecycleDone(handler, "install");
  const precached = added.map((a) => a.replace(/^\.\//, "")).filter(Boolean);
  assert.deepEqual(precached, C.parseAssets(swSource), "the whole asset list is precached");
  assert.equal(skipped, true, "a new worker takes over without a manual reload");
});

/* A navigation refreshes the cached app shell. That write must be registered
   with the worker event, or the worker can be terminated before it completes. */
function navigateEvent(handler, url, waits) {
  let respond;
  handler({
    request: { method: "GET", mode: "navigate", url: url },
    respondWith: (p) => { respond = p; },
    waitUntil: (p) => { waits.push(p); }
  });
  return respond;
}

test("a successful navigation keeps the worker alive until the shell is saved", async () => {
  let releasePut;
  const put = () => new Promise((resolve) => { releasePut = resolve; });
  const handler = fetchHandler({
    put: put,
    fetch: () => Promise.resolve({ ok: true, clone: () => ({}) })
  });
  const waits = [];
  await navigateEvent(handler, ORIGIN + "/", waits);
  assert.equal(waits.length, 1, "the shell write is registered with the navigation event");
  let settled = false;
  waits[0].then(() => { settled = true; });
  await Promise.resolve();
  assert.equal(settled, false, "the event stays alive while the write is still in flight");
  releasePut();
  await waits[0];
  assert.equal(settled, true);
});

test("a failed shell write does not reject the navigation event", async () => {
  const handler = fetchHandler({
    put: () => Promise.reject(new Error("quota")),
    fetch: () => Promise.resolve({ ok: true, clone: () => ({}) })
  });
  const waits = [];
  await navigateEvent(handler, ORIGIN + "/", waits);
  assert.equal(waits.length, 1, "the failed write is still registered with the event");
  await waits[0];
});

test("activate deletes stale caches, keeps the current one, then claims clients", async () => {
  const deleted = [];
  let claimed = false;
  const handler = fetchHandler({
    keys: () => Promise.resolve(["gym-v208", "gym-test", "gym-v209"]),
    delete: (key) => { deleted.push(key); return Promise.resolve(true); },
    claim: () => { claimed = true; }
  });
  await lifecycleDone(handler, "activate");
  assert.deepEqual(deleted, ["gym-v208", "gym-v209"], "only older versions are evicted");
  assert.equal(claimed, true, "the new worker takes control of the page");
});

test("asset navigation never overwrites the offline shell (round 12)", async () => {
  const puts = [];
  const h = fetchHandler({ put: (k) => { puts.push(k); return Promise.resolve(); },
    fetch: () => Promise.resolve({ ok: true, clone: () => ({}) }) });
  async function nav(url) {
    let p, w;
    h({ request: { method: "GET", mode: "navigate", url: url },
      respondWith: (x) => { p = x; }, waitUntil: (x) => { w = x; } });
    await p; if (w) await w;
  }
  await nav(ORIGIN + "/gym/version.js");
  assert.deepEqual(puts, []);
  await nav(ORIGIN + "/gym/");
  assert.deepEqual(puts, ["./index.html"]);
});
