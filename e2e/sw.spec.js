/* Service-worker behaviour over real HTTP. Every other e2e spec loads the app
   from file://, where service workers cannot register — so install, the
   offline shell, stale-while-revalidate and the update check were never
   exercised. This spec starts its own tiny static server (no
   playwright.config.js change) and covers the offline promise the app makes:
   registration, the offline shell, a failed asset revalidation, a failed
   navigation never poisoning it, and the visibility-triggered deploy check. */
const { test, expect } = require("@playwright/test");
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json",
  ".webmanifest": "application/manifest+json",
  ".png": "image/png"
};

let server = null;
let base = "";
let failAppJs = false;
let failNav = false;
let swHits = 0;

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
    if (failNav) {
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("navigation failed");
      return;
    }
    if (failAppJs && rel === "app.js") {
      res.writeHead(500, { "Content-Type": "text/plain" });
      res.end("app.js failed");
      return;
    }
    if (rel === "sw.js") swHits++;
    const file = path.resolve(ROOT, rel);
    if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file)] || "application/octet-stream",
      "Cache-Control": "no-store"
    });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = "http://127.0.0.1:" + server.address().port + "/";
});

test.afterAll(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
});

/** Load the app over HTTP and wait until the SW is installed and controlling. */
async function bootWithSw(page) {
  await page.goto(base);
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.waitForFunction(() => navigator.serviceWorker.controller !== null);
  await expect(page.locator(".liftrow")).toHaveCount(8);
}

test("the service worker registers and serves the offline shell from cache", async ({ page, context }) => {
  await bootWithSw(page);

  const registered = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    return !!(reg && reg.active);
  });
  expect(registered).toBe(true);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".liftrow")).toHaveCount(8);
  await context.setOffline(false);
});

test("a 500 on app.js or a navigation still serves the cached app", async ({ page, context }) => {
  await bootWithSw(page);

  // (a) asset revalidation fails after boot → the cached app.js must still run
  failAppJs = true;
  await page.reload();
  await expect(page.locator(".liftrow")).toHaveCount(8);
  failAppJs = false;

  // (b) a failed navigation must never replace the cached shell
  failNav = true;
  await page.goto(base);
  failNav = false;
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator(".liftrow")).toHaveCount(8);
  await context.setOffline(false);
});

/* B3-23 — an app that never reloads never revalidates the deploy. Coming back
   to the tab must ask the service worker for a newer sw.js (throttled), so the
   next navigation serves the new build. */
test("coming back to the app checks for a service worker update (B3-23)", async ({ page }) => {
  await bootWithSw(page);

  const wired = await page.evaluate(async () => {
    const reg = await navigator.serviceWorker.getRegistration();
    if (!reg || typeof reg.update !== "function") return false;
    const real = reg.update.bind(reg);
    window.__updateCalls = 0;
    window.__fetched = false;
    reg.update = function () {
      window.__updateCalls++;
      return real().then((r) => { window.__fetched = true; return r; });
    };
    return true;
  });
  expect(wired).toBe(true);

  swHits = 0;

  // hidden: no check while the tab is out of view
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { get: () => "hidden", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  expect(await page.evaluate(() => window.__updateCalls)).toBe(0);

  // visible: the check runs, and the real update resolves after fetching ./sw.js
  await page.evaluate(() => {
    Object.defineProperty(document, "visibilityState", { get: () => "visible", configurable: true });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await page.waitForFunction(() => window.__fetched, { timeout: 10000 });
  expect(swHits, "registration.update() must actually fetch ./sw.js").toBeGreaterThan(0);

  // throttled: a second visibilitychange inside the window does not re-check
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  expect(await page.evaluate(() => window.__updateCalls)).toBe(1);
});

/* N3 (v414): a deploy goes live in the SW (skipWaiting + clients.claim) but
   the running page keeps the old build until reload — surface a passive bar
   instead of silently stranding the user on it. The app registers only
   under http(s) (app.js gate); this spec already serves HTTP, so the fake
   below satisfies the gate by replacing navigator.serviceWorker before any
   app script runs (the notify.spec.js precedent): a boot controller, a
   capturable controllerchange listener, a registration whose update()
   resolves. Reload proof: an init script counts boots in sessionStorage,
   which survives location.reload() — +1 means the page really reloaded. */
async function bootWithFakeSw(page, opts) {
  await page.addInitScript((o) => {
    try { sessionStorage.setItem("gym-boot-n", String(Number(sessionStorage.getItem("gym-boot-n") || 0) + 1)); } catch (e) {}
    const listeners = {};
    const reg = {
      waiting: o.waiting ? { state: "installed", postMessage: () => {} } : null,
      installing: null, active: { state: "activated" },
      update: () => Promise.resolve(reg),
      showNotification: () => Promise.resolve(),
      getNotifications: () => Promise.resolve([]),
      addEventListener: () => {}, removeEventListener: () => {}
    };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: {
        controller: o.controller ? { scriptURL: location.href + "sw.js", state: "activated" } : null,
        ready: Promise.resolve(reg),
        register: () => Promise.resolve(reg),
        getRegistration: () => Promise.resolve(reg),
        addEventListener: (t, fn) => { (listeners[t] = listeners[t] || []).push(fn); },
        removeEventListener: () => {}
      }
    });
    window.__acFire = () => { (listeners.controllerchange || []).forEach((fn) => fn({ type: "controllerchange" })); };
  }, opts);
  await page.goto(base);
  await expect(page.locator(".liftrow")).toHaveCount(8);
}

test("N3 (v414): a controller swap with a boot controller surfaces the update bar", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  await expect(page.locator("#updateBar")).toBeHidden();
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  await expect(page.locator("#updateBarText")).toHaveText("App updated — reload to use the new version.");
  expect(await page.locator("#updateBar").getAttribute("role")).toBe("status");
});

test("N3: Later hides the bar; returning to the tab re-shows it", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  await page.locator("#updateBarLater").click();
  await expect(page.locator("#updateBar")).toBeHidden();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await expect(page.locator("#updateBar")).toBeVisible();
});

test("N3: a waiting worker at boot (with a prior controller) surfaces the bar", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true, waiting: true });
  await expect(page.locator("#updateBar")).toBeVisible();
});

test("N3: first install stays silent — no boot controller, no bar", async ({ page }) => {
  await bootWithFakeSw(page, { controller: false });
  await expect(page.locator("#updateBar")).toHaveCount(1);
  await page.evaluate(() => window.__acFire());
  await page.waitForTimeout(150);
  await expect(page.locator("#updateBar")).toBeHidden();
});

test("N3: the bar never steals focus from the control in use", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").focus();
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  expect(await page.evaluate(() => document.activeElement.id)).toBe("doneBtn");
});

test("N3: Reload while editing defers; closing the edit discharges the reload", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2") || "{}");
    p.state = p.state || {};
    p.state[p.cur + ":0"] = { done: 1, load: 60, reps: 6, rir: 2, sets: [{ load: 60, reps: 6, rir: 2 }] };
    localStorage.setItem("gym-tool-v2", JSON.stringify(p));
  });
  await page.reload();
  await expect(page.locator(".liftrow")).toHaveCount(8);
  const n0 = await page.evaluate(() => sessionStorage.getItem("gym-boot-n"));
  await page.locator(".liftrow").first().click();
  await page.locator('.setrow[data-set="0"]').click(); // startEdit(0) — busy
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  await page.locator("#updateBarReload").click();
  await page.waitForTimeout(200);
  expect(await page.evaluate(() => sessionStorage.getItem("gym-boot-n")), "busy Reload must not navigate").toBe(n0);
  await expect(page.locator(".setrow.editing")).toBeVisible(); // the edit survived, untouched
  await page.locator("#doneBtn").click(); // finishEdit() → clean → discharge
  await page.waitForFunction((n) => sessionStorage.getItem("gym-boot-n") === String(Number(n) + 1), n0, { timeout: 10000 });
  await expect(page.locator(".liftrow")).toHaveCount(8); // the new build booted
});
