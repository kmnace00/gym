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

/* N3 (v414; v415 fixup): a deploy goes live in the SW (skipWaiting + clients.claim) but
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

/* v415 critic-fixup pins (Cell AD-Fix): the v414 discharge wiring had two
   verified defects — apply()-entry discharge ate pending rest effects
   (a two-tap finish vanished into a reload, session never banked), and
   clean-making transitions outside apply()/visibility/finishEdit never
   discharged at all while the busy-Reload hide stranded the intent
   invisibly. These pin the fixed shape: discharge only at settled
   user-action ends, never mid-effect; the bar stays up while deferred. */
const bootCount = (page) => page.evaluate(() => Number(sessionStorage.getItem("gym-boot-n") || 0));
const bootBecomes = (page, n) =>
  page.waitForFunction((x) => Number(sessionStorage.getItem("gym-boot-n") || 0) === x, n, { timeout: 10000 });

test("N3 (v415): a deferred reload never eats a two-tap finish (BLOCKER 2)", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  // Seed: every Fri lift done except fri:7 (Assisted dip) at 2 of 3 sets.
  await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2") || "{}");
    p.state = p.state || {};
    p.cur = "fri";
    Gym.DAYS.fri.ex.forEach((e, i) => {
      if (i === 7) {
        p.state["fri:7"] = { done: 2, load: 45, reps: 6, rir: 2, sets: [{ load: 45, reps: 6, rir: 2 }, { load: 45, reps: 6, rir: 2 }] };
      } else {
        p.state["fri:" + i] = { done: 3, load: e.load || 100, reps: e.r, rir: e.rir, sets: [0, 1, 2].map(() => ({ load: 100, reps: 6, rir: 2 })) };
      }
    });
    p.active = { id: "ses_v415", date: Gym.dateKey(), day: "fri", startedAt: Date.now() - 600000, endedAt: null, accSec: 600, runningSince: null, status: "active" };
    localStorage.setItem("gym-tool-v2", JSON.stringify(p));
  });
  await page.reload();
  await expect(page.locator(".liftrow")).toHaveCount(8);
  const n0 = await bootCount(page);
  await page.locator('.liftrow[data-i="7"]').click();
  await page.locator("#doneBtn").click(); // logs set 3 → rest starts, finish pending
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  await page.locator("#updateBarReload").click(); // busy (rest live) → defers, bar stays up
  await page.waitForTimeout(200);
  expect(await bootCount(page), "busy Reload must not navigate mid-rest").toBe(n0);
  await page.locator("#skipRest").click(); // arm the two-tap finish
  await expect(page.locator("#skipRest")).toHaveText("Tap again to finish");
  await page.locator("#skipRest").click(); // the finish must complete — never eaten by the reload
  // pre-fix the page reloads here: the boot counter moves and neither the
  // summary nor the bank appears — poll for either shape, then assert.
  await page.waitForFunction(
    (n) => document.getElementById("summary") && !document.getElementById("summary").hidden
      || Number(sessionStorage.getItem("gym-boot-n") || 0) !== n,
    n0, { timeout: 10000 }
  );
  await expect(page.locator("#summary")).toBeVisible();
  expect(await bootCount(page), "no reload may preempt the finish").toBe(n0);
  const banked = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2") || "{}");
    return {
      hist: (p.liftHistory["fri:7"] || []).length,
      status: p.active && p.active.status,
    };
  });
  expect(banked.hist, "the last lift must be banked").toBeGreaterThan(0);
  expect(banked.status, "the session must be finalized").toBe("complete");
  await expect(page.locator("#updateBar")).toBeVisible(); // still up while deferred (never stranded hidden)
  await page.locator("#sumDone").click(); // summary close = clean → the deferred reload discharges
  await bootBecomes(page, n0 + 1);
  await expect(page.locator(".liftrow")).toHaveCount(8);
});

test("N3 (v415): closing a direct value edit discharges a deferred reload (BLOCKER 1)", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  await page.locator(".liftrow").first().click();
  await page.locator("#loadVal").click(); // open the direct-edit input — busy
  await expect(page.locator("input.vin")).toBeVisible();
  await page.evaluate(() => window.__acFire());
  const n0 = await bootCount(page);
  // evaluate-click: a real pointer click would blur the input first, and the
  // blur-finish would make the page clean before the handler even runs.
  await page.evaluate(() => document.getElementById("updateBarReload").click()); // busy (editingValue) → defers
  await page.waitForTimeout(200);
  expect(await bootCount(page), "busy Reload must not navigate mid-edit").toBe(n0);
  await page.locator("input.vin").fill("62.5");
  await page.locator("input.vin").press("Enter"); // editValue.finish → clean → discharge, no visibility change
  await bootBecomes(page, n0 + 1);
  await expect(page.locator(".liftrow")).toHaveCount(8);
});

test("N3 (v415): closing the menu modal discharges a deferred reload (BLOCKER 1)", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  await page.setViewportSize({ width: 390, height: 844 }); // phone form factor: the sheet close settles
  await page.locator("#menuBtn").click();
  await expect(page.locator("#modal")).toBeVisible();
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  const n0 = await bootCount(page);
  // the modal overlay covers the bar — invoke the same handler directly
  await page.evaluate(() => document.getElementById("updateBarReload").click()); // busy (modal open) → defers
  await page.waitForTimeout(200);
  expect(await bootCount(page), "busy Reload must not navigate under the modal").toBe(n0);
  await page.locator("#modalClose").click(); // slide-out settle → sheetFinishClose → discharge
  await bootBecomes(page, n0 + 1);
  await expect(page.locator(".liftrow")).toHaveCount(8);
});

test("N3 (v415): closing the summary discharges a deferred reload (BLOCKER 1)", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2") || "{}");
    p.state = p.state || {};
    p.cur = "fri";
    Gym.DAYS.fri.ex.forEach((e, i) => {
      p.state["fri:" + i] = { done: 3, load: e.load || 100, reps: e.r, rir: e.rir, sets: [0, 1, 2].map(() => ({ load: 100, reps: 6, rir: 2 })) };
    });
    p.active = { id: "ses_v415s", date: Gym.dateKey(), day: "fri", startedAt: Date.now() - 600000, endedAt: null, accSec: 600, runningSince: null, status: "active" };
    localStorage.setItem("gym-tool-v2", JSON.stringify(p));
  });
  await page.reload();
  await expect(page.locator(".liftrow")).toHaveCount(8);
  await page.locator("#finishBtn").click();
  await expect(page.locator("#summary")).toBeVisible();
  await page.evaluate(() => window.__acFire());
  const n0 = await bootCount(page);
  // the summary overlay covers the bar — invoke the same handler directly
  await page.evaluate(() => document.getElementById("updateBarReload").click()); // busy (summary open) → defers
  await page.waitForTimeout(200);
  expect(await bootCount(page), "busy Reload must not navigate over the summary").toBe(n0);
  await page.locator("#sumDone").click(); // afterSummaryClose → clean → discharge
  await bootBecomes(page, n0 + 1);
  await expect(page.locator(".liftrow")).toHaveCount(8);
});

test("N3 (v415): Reload under a failed save explains itself in the bar (SHOULD-FIX 3)", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  const n0 = await bootCount(page);
  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    Storage.prototype.setItem = function (k, v) {
      if (k === "gym-tool-v2") throw new Error("quota");
      return orig.call(this, k, v);
    };
  });
  await page.locator(".liftrow").first().click(); // openLift commits → the write fails → saveFailed
  await expect(page.locator("#saveBar")).toBeVisible();
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  await page.locator("#updateBarReload").click(); // must say why, not dead-click silently
  await expect(page.locator("#updateBarText")).toHaveText("Can't reload yet — save failed; use the save bar above.");
  await expect(page.locator("#updateBar")).toBeVisible();
  expect(await bootCount(page), "a blocked Reload must not navigate").toBe(n0);
});

test("N3 (v415): Reload on a clean page reloads immediately", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  const n0 = await bootCount(page);
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  await page.locator("#updateBarReload").click();
  await bootBecomes(page, n0 + 1);
  await expect(page.locator(".liftrow")).toHaveCount(8);
});

/* v416 critic-fixup pins (Cell AE-Fix): the v415 critic re-review BLOCKED
   v415 — clean-making settles that end in apply() (rest skip) or in a save
   (the 250ms coalesce, commit-settled ends) never EVALUATED discharge, so
   the deferred intent stranded with the bar up; and the settled-end hooks
   that discharged SYNCHRONOUSLY ate caller continuations (switchDay before
   startSessionTimer). Fix shape under test: discharge is SCHEDULED
   (setTimeout 0, fire-time predicate authoritative), never sync in-handler. */

test("N3 (v416): skipping rest to idle discharges a deferred reload (BLOCKER-1R a)", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click(); // logs set 1 → rest starts (busy)
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  const n0 = await bootCount(page);
  await page.locator("#updateBarReload").click(); // busy (rest live) → defers, bar stays up
  await page.waitForTimeout(200);
  expect(await bootCount(page), "busy Reload must not navigate mid-rest").toBe(n0);
  await page.locator("#skipRest").click(); // idle branch — clean-making settle, no commit after it
  await bootBecomes(page, n0 + 1); // pre-fix: never discharges — no post-apply evaluation exists
  await expect(page.locator(".liftrow")).toHaveCount(8);
});

test("N3 (v416): the 250ms save coalesce settling last discharges a deferred reload (BLOCKER-1R b)", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  await page.locator(".liftrow").first().click(); // lift view, steppers live
  await page.locator("#menuBtn").click(); // modal open — busy
  await expect(page.locator("#modal")).toBeVisible();
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  const n0 = await bootCount(page);
  await page.evaluate(() => document.getElementById("updateBarReload").click()); // busy (modal) → defers
  await page.waitForTimeout(150);
  expect(await bootCount(page), "busy Reload must not navigate under the modal").toBe(n0);
  // Arm the 250ms coalesce while the modal is still up, then close the modal:
  // sheetFinishClose evaluates against saveTimer (busy) and the coalesce
  // callback is the LAST term to clear — pre-fix nothing evaluates after it.
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
  await page.clock.pauseAt(new Date("2026-11-06T10:00:05")); // hold the 250ms coalesce until asserted
  await page.evaluate(() => document.getElementById("loadUp").click()); // scheduleSave arms
  await page.evaluate(() => document.getElementById("modalClose").click());
  await expect(page.locator("#modal")).toBeHidden();
  await page.clock.runFor(1); // lets the 0ms discharge check run while the coalesce is still armed
  expect(await bootCount(page), "the armed coalesce still makes the page busy").toBe(n0);
  await page.clock.resume(); // coalesce settles → the scheduled discharge fires, no further action
  await bootBecomes(page, n0 + 1);
  await expect(page.locator(".liftrow")).toHaveCount(8);
});

/* SHOULD-FIX 1 (mid-handler discharges eat caller continuations). Its
   black-box shape is timing-luck — location.reload() queues navigation, so
   the caller's stack usually finishes first anyway (verified live at v415:
   the pill DID tick pre-fix, probe416d). The discriminating observable is
   the HANDLER's own completion relative to the navigation: with a deferred
   reload pending, sessBtn runs switchDay (settles clean mid-stack) and then
   startSessionTimer. Pre-fix the sync discharge inside switchDay requests
   the reload IMMEDIATELY — the continuation's commit lands in a document
   already navigating away, and the reloaded page comes back with the OLD
   (pre-handler) session state. Post-fix the discharge is scheduled, so the
   continuation completes and PERSISTS first: the reloaded page shows the
   resumed, ticking pill and the new day. The pin asserts that persisted
   post-handler state survived the reload. */
test("N3 (v416): a deferred reload never eats the session-clock start (SHOULD-FIX 1)", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2") || "{}");
    p.state = p.state || {};
    p.cur = "fri";
    p.state["fri:0"] = { done: 1, load: 60, reps: 6, rir: 2, sets: [{ load: 60, reps: 6, rir: 2 }] };
    p.active = { id: "ses_v416", date: Gym.dateKey(), day: "sat", startedAt: Date.now() - 600000, endedAt: null, accSec: 600, runningSince: null, status: "active" };
    localStorage.setItem("gym-tool-v2", JSON.stringify(p));
  });
  await page.reload();
  await expect(page.locator(".liftrow")).toHaveCount(8);
  await page.locator('.liftrow[data-i="0"]').click();
  await page.locator('.setrow[data-set="0"]').click(); // startEdit — the busy term
  await expect(page.locator(".setrow.editing")).toBeVisible();
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  const n0 = await bootCount(page);
  await page.locator("#updateBarReload").click(); // busy (editSet) → defers
  await page.waitForTimeout(200);
  expect(await bootCount(page), "busy Reload must not navigate mid-edit").toBe(n0);
  // sessBtn with another day's session paused (accSec 600, no sInt): switchDay
  // home settles clean MID-STACK, then startSessionTimer resumes the clock.
  await page.locator("#sessBtn").click();
  await bootBecomes(page, n0 + 1); // the deferred reload still fires — after the handler stack unwinds
  await expect(page.locator(".liftrow")).toHaveCount(8);
  // the continuation completed and persisted BEFORE the discharge: the
  // reloaded page shows sat's session RUNNING (ticking pill, runningSince set)
  const seen = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2") || "{}");
    return { running: !!(p.active && p.active.day === "sat" && p.active.runningSince) };
  });
  expect(seen.running, "startSessionTimer must complete and persist before the discharge fires").toBe(true);
  expect(await page.locator("#sessBtn").getAttribute("class"), "the resumed pill is ticking").toContain("on");
});

test("N3 (v416): Reload under a stale save explains itself in the bar (SHOULD-FIX 3)", async ({ browser }) => {
  const ctx = await browser.newContext();
  const B = await ctx.newPage(); // the stale-to-be tab
  await bootWithFakeSw(B, { controller: true });
  await B.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2") || "{}");
    p.state = p.state || {};
    p.cur = "fri";
    p.state["fri:0"] = { done: 0, load: 60, reps: 6, rir: 2, sets: [] };
    p.active = { id: "ses_v416s", date: Gym.dateKey(), day: "fri", startedAt: Date.now() - 600000, endedAt: null, accSec: 0, runningSince: null, status: "active" };
    localStorage.setItem("gym-tool-v2", JSON.stringify(p));
  });
  await B.reload();
  await expect(B.locator(".liftrow")).toHaveCount(8);
  await B.locator('.liftrow[data-i="0"]').click();
  await B.locator("#doneBtn").click(); // rest starts — B is busy; its commit stamps B
  await B.waitForTimeout(80);
  const A = await ctx.newPage(); // the fresher tab (the v389 refused-write shape)
  await bootWithFakeSw(A, { controller: true });
  await A.locator('.liftrow[data-i="1"]').click();
  await A.locator("#doneBtn").click(); // logs on fri:1, commits a newer stamp
  await A.waitForTimeout(80);
  await A.evaluate(() => window.dispatchEvent(new Event("pagehide"))); // flush A's write
  await B.waitForTimeout(200); // the storage event lands while B rests (busy) — ignored
  await B.locator("#skipRest").click(); // B idles
  await B.waitForTimeout(150);
  await B.locator("#loadUp").click(); // the coalesced save meets the refused-write guard
  await B.waitForTimeout(500);
  await expect(B.locator("#saveBar")).toBeVisible();
  await expect(B.locator("#saveBarText")).toContainText("Another tab saved newer data");
  await B.evaluate(() => window.__acFire());
  await expect(B.locator("#updateBar")).toBeVisible();
  const n0 = await bootCount(B);
  await B.locator("#updateBarReload").click(); // staleSaved → block copy, never navigate
  await expect(B.locator("#updateBarText")).toHaveText("Can't reload yet — another tab saved newer data; reload from the save bar above.");
  await expect(B.locator("#updateBar")).toBeVisible();
  expect(await bootCount(B), "a stale-blocked Reload must not navigate").toBe(n0);
  await B.locator("#saveBarAction").click(); // the v389 Reload — adopt A's data, clear the stale flag
  await B.waitForTimeout(300);
  await B.evaluate(() => window.__acFire()); // a fresh surfacing resets the blocked copy (NIT-1)
  await expect(B.locator("#updateBarText")).toHaveText("App updated — reload to use the new version.");
  await B.locator("#updateBarReload").click(); // clean now → the update reload works
  await bootBecomes(B, n0 + 1);
  await expect(B.locator(".liftrow")).toHaveCount(8);
  await ctx.close();
});

test("N3 (v416): Later cancels the deferred reload; visibility return re-offers it (NIT-2)", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click(); // rest starts — busy
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  const n0 = await bootCount(page);
  await page.locator("#updateBarReload").click(); // busy → defers
  await page.locator("#updateBarLater").click(); // "not now" — cancels the intent, hides the bar
  await expect(page.locator("#updateBar")).toBeHidden();
  await page.locator("#skipRest").click(); // settle to idle — must NOT reload a Later-dismisser
  await page.waitForTimeout(400);
  expect(await bootCount(page), "Later must cancel the pending reload").toBe(n0);
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // return: re-offer, never reload unasked
  await expect(page.locator("#updateBar")).toBeVisible();
  expect(await bootCount(page), "visibility return re-offers the update without navigating").toBe(n0);
  await page.locator("#updateBarReload").click(); // clean → the fresh Reload tap works
  await bootBecomes(page, n0 + 1);
  await expect(page.locator(".liftrow")).toHaveCount(8);
});

/* v422 pins (Cell AG, survey round 11 T1-1 + T1-2): reloadFromStorage adopts
   storage truth but (pre-fix) never clears saveDirty/saveTimer — a refused
   stale write strands them, pageIsClean() stays false, and a deferred reload
   can never discharge; and the blocked update-bar copy never resets at the
   visibility-return / busy-defer re-surfacing sites the v416 fixes missed. */

test("N3 (v422 T1-1): save-bar Reload adoption un-strands a deferred reload", async ({ browser }) => {
  const ctx = await browser.newContext();
  const B = await ctx.newPage(); // the tab that arms the deferred reload, then strands
  await bootWithFakeSw(B, { controller: true });
  await B.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2") || "{}");
    p.state = p.state || {};
    p.cur = "fri";
    p.state["fri:0"] = { done: 0, load: 60, reps: 6, rir: 2, sets: [] };
    p.active = { id: "ses_v422", date: Gym.dateKey(), day: "fri", startedAt: Date.now() - 600000, endedAt: null, accSec: 0, runningSince: null, status: "active" };
    localStorage.setItem("gym-tool-v2", JSON.stringify(p));
  });
  await B.reload();
  await expect(B.locator(".liftrow")).toHaveCount(8);
  await B.locator('.liftrow[data-i="0"]').click();
  await B.locator("#doneBtn").click(); // rest starts — B busy; its commit stamps B
  await expect(B.locator("#timerBar")).toHaveClass(/active/);
  await B.evaluate(() => window.__acFire());
  await expect(B.locator("#updateBar")).toBeVisible();
  const n0 = await bootCount(B);
  await B.locator("#updateBarReload").click(); // busy (rest live) → defers, pendingReload armed
  await B.waitForTimeout(150);
  expect(await bootCount(B), "busy Reload must not navigate mid-rest").toBe(n0);
  const A = await ctx.newPage(); // the fresher tab (the v389 refused-write shape)
  await bootWithFakeSw(A, { controller: true });
  await A.locator('.liftrow[data-i="1"]').click();
  await A.locator("#doneBtn").click(); // logs on fri:1, commits a newer stamp
  await A.waitForTimeout(80);
  await A.evaluate(() => window.dispatchEvent(new Event("pagehide"))); // flush A's write
  await B.waitForTimeout(200); // the storage event lands while B rests (busy) — ignored
  await B.evaluate(() => document.querySelector('.daytab[data-day="sat"]').click()); // switchDay commit → refused stale (persistNow path keeps saveDirty)
  await expect(B.locator("#saveBar")).toBeVisible();
  await expect(B.locator("#saveBarText")).toContainText("Another tab saved newer data");
  await B.locator("#skipRest").click(); // B idles — but the stranded saveDirty keeps the page "unclean"
  await B.waitForTimeout(400);
  expect(await bootCount(B), "the stranded dirty flag must block discharge until adoption").toBe(n0);
  await B.locator("#saveBarAction").click(); // the v389 Reload — adopt A's data; T1-1 clears saveDirty/saveTimer
  await bootBecomes(B, n0 + 1); // pre-fix: the stranded flag never discharges — times out here
  await expect(B.locator(".liftrow")).toHaveCount(8);
  await ctx.close();
});

test("N3 (v422 T1-2): blocked copy resets on visibility return after recovery", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  const n0 = await bootCount(page);
  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    window.__origSetItem = orig;
    Storage.prototype.setItem = function (k, v) {
      if (k === "gym-tool-v2") throw new Error("quota");
      return orig.call(this, k, v);
    };
  });
  await page.locator(".liftrow").first().click(); // openLift commits → the write fails → saveFailed
  await expect(page.locator("#saveBar")).toBeVisible();
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  await page.locator("#updateBarReload").click(); // blocked copy
  await expect(page.locator("#updateBarText")).toHaveText("Can't reload yet — save failed; use the save bar above.");
  // recover: unstub + a successful commit clears saveFailed
  await page.evaluate(() => { Storage.prototype.setItem = window.__origSetItem; });
  await page.locator("#backBtn").click(); // showDay → commit succeeds → saveFailed false
  await expect(page.locator("#saveBar")).toBeHidden();
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // return: re-surface
  await expect(page.locator("#updateBar")).toBeVisible();
  await expect(page.locator("#updateBarText")).toHaveText("App updated — reload to use the new version."); // pre-fix: stale blocked copy
  expect(await bootCount(page), "visibility return re-offers without navigating").toBe(n0);
});

test("N3 (v422 T1-2): blocked copy resets on the busy-defer re-surface after recovery", async ({ page }) => {
  await bootWithFakeSw(page, { controller: true });
  const n0 = await bootCount(page);
  await page.evaluate(() => {
    const orig = Storage.prototype.setItem;
    window.__origSetItem = orig;
    Storage.prototype.setItem = function (k, v) {
      if (k === "gym-tool-v2") throw new Error("quota");
      return orig.call(this, k, v);
    };
  });
  await page.locator(".liftrow").first().click(); // openLift commits → the write fails → saveFailed
  await expect(page.locator("#saveBar")).toBeVisible();
  await page.evaluate(() => window.__acFire());
  await expect(page.locator("#updateBar")).toBeVisible();
  await page.locator("#updateBarReload").click(); // blocked copy
  await expect(page.locator("#updateBarText")).toHaveText("Can't reload yet — save failed; use the save bar above.");
  // recover: unstub + a successful commit clears saveFailed
  await page.evaluate(() => { Storage.prototype.setItem = window.__origSetItem; });
  await page.locator("#backBtn").click(); // showDay → commit succeeds → saveFailed false
  await expect(page.locator("#saveBar")).toBeHidden();
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click(); // rest starts — busy
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  await page.locator("#updateBarReload").click(); // busy → defers; the bar re-surfaces armed
  await expect(page.locator("#updateBar")).toBeVisible();
  await expect(page.locator("#updateBarText")).toHaveText("App updated — reload to use the new version."); // pre-fix: stale blocked copy
  expect(await bootCount(page), "a deferred Reload must not navigate mid-rest").toBe(n0);
});
