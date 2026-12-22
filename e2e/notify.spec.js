/* N9 (Tier A): rest-done notifications must go through the service worker
   registration — iOS throws on the Notification constructor, so the old
   code silently never fired on an iPhone. Served over HTTP (file:// has no
   SW); the registration is stubbed so the test captures exactly what the
   app asks it to show, when it must stay silent, and when it auto-closes.
   Nov 20: a silent heads-up now precedes the GO banner (10 s). */
const { test, expect } = require("@playwright/test");
const http = require("http");
const fs = require("fs");
const path = require("path");

const ROOT = path.resolve(__dirname, "..");
const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".json": "application/json", ".webmanifest": "application/manifest+json", ".png": "image/png" };

let server = null;
let base = "";

test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
    const file = path.join(ROOT, rel);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { "Content-Type": MIME[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port + "/";
});

test.afterAll(async () => { if (server) await new Promise((r) => server.close(r)); });

async function armedPage(page, opts) {
  var o = opts || {};
  await page.addInitScript(({ seed, floor }) => {
    window.__shown = [];
    window.__closed = [];
    window.__live = [];
    const live = window.__live;
    const mk = (t, opt) => {
      const n = { title: t, options: opt, shownAt: Date.now() };
      n.close = () => {
        /* WebKit 309940: iOS ignores close() on a notification under 30 s. */
        if (floor && Date.now() - n.shownAt < floor) return;
        const i = live.indexOf(n);
        if (i >= 0) live.splice(i, 1);
        window.__closed.push(t);
      };
      return n;
    };
    if (seed) live.push(mk(seed, { tag: "gym-rest" }));
    const reg = {
      showNotification: (t, opt) => {
        /* Same tag replaces the old banner, as a real SW registration does. */
        const prior = live.findIndex((n) => n.options.tag === opt.tag);
        if (prior >= 0) live.splice(prior, 1);
        const n = mk(t, opt);
        live.push(n);
        window.__shown.push([t, opt]);
        return Promise.resolve();
      },
      getNotifications: (query) => Promise.resolve(live.filter((n) => !query || !query.tag || n.options.tag === query.tag))
    };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve(reg), register: () => Promise.resolve(reg), controller: null, addEventListener: () => {} }
    });
    window.Notification = { permission: "granted", requestPermission: () => Promise.resolve("granted") };
    Object.defineProperty(document, "hidden", { configurable: true, get: () => true });
  }, { seed: o.seed || null, floor: o.minCloseMs || 0 });
  await page.clock.install({ time: new Date("2026-11-13T10:00:00") });
  await page.goto(base);
  await page.evaluate(() => localStorage.setItem("gym-notify", "1"));
}

async function startRest(page) {
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click(); // set 1 -> rest (3:00)
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
}

test("a 10 s heads-up precedes GO; both name the exercise and route through the SW registration", async ({ page }) => {
  await armedPage(page);
  await startRest(page);
  await page.clock.runFor(169000); // 11 s left — still quiet
  expect(await page.evaluate(() => window.__shown.length)).toBe(0);

  await page.clock.runFor(1000); // 10 s left -> silent heads-up
  let shown = await page.evaluate(() => window.__shown);
  expect(shown.length).toBe(1);
  expect(shown[0][0]).toBe("Rest almost done — get ready");
  expect(shown[0][1].tag).toBe("gym-rest");
  expect(shown[0][1].body).toContain("Up next —");
  expect(shown[0][1].body).toContain("Smith squat");

  await page.clock.runFor(9000); // 1 s left — no repeat on 200 ms ticks, GO not yet
  expect(await page.evaluate(() => window.__shown.length)).toBe(1);

  await page.clock.runFor(1000); // rest expires 10 s after the heads-up -> GO banner
  shown = await page.evaluate(() => window.__shown);
  expect(shown.length).toBe(2);
  expect(shown[1][0]).toBe("Rest done — GO");
  expect(shown[1][1].tag).toBe("gym-rest");
  expect(shown[1][1].body).toContain("Up now —");
  expect(shown[1][1].body).toContain("Smith squat");
});

test("GO notification body says Up now, matching the in-app rest line (U137)", async ({ page }) => {
  await armedPage(page);
  await startRest(page);
  await expect(page.locator("#restNext")).toContainText("Up next —");
  await expect(page.locator("#restNext")).toContainText("Smith squat");
  await page.clock.runFor(181000); // heads-up at 170 s, GO at 180 s
  await expect(page.locator("#restNext")).toContainText("Up now —"); // in-app already right
  const shown = await page.evaluate(() => window.__shown);
  expect(shown[1][0]).toBe("Rest done — GO");
  expect(shown[0][1].body).toContain("Up next —"); // prep banner
  expect(shown[0][1].body).toContain("Smith squat");
  expect(shown[1][1].body).toContain("Up now —"); // stale pre-fix ("Up next — …")
  expect(shown[1][1].body).toContain("Smith squat");
  expect(shown[1][1].body).not.toContain("Up next —");
});

test("each banner auto-closes 32 s after it appears (GO replaces the heads-up timer)", async ({ page }) => {
  await armedPage(page, { minCloseMs: 30000 });
  await startRest(page);
  await page.clock.runFor(181000); // heads-up at 170 s, GO at 180 s
  expect(await page.evaluate(() => window.__shown.length)).toBe(2);
  expect(await page.evaluate(() => window.__live.length)).toBe(1);

  await page.clock.runFor(30000); // 31 s after GO: timer not due yet
  expect(await page.evaluate(() => window.__closed.length)).toBe(0);

  await page.clock.runFor(1000); // 32 s after GO — past iOS's 30 s close floor
  expect(await page.evaluate(() => window.__closed)).toEqual(["Rest done — GO"]);
  expect(await page.evaluate(() => window.__live.length)).toBe(0);
});

test("returning to the app clears a lingering rest banner at once", async ({ page }) => {
  await armedPage(page);
  await startRest(page);
  await page.clock.runFor(171000); // heads-up shown at 170 s
  expect(await page.evaluate(() => window.__live.length)).toBe(1);
  await setHidden(page, false); // back in the app
  await expect.poll(() => page.evaluate(() => window.__live.length)).toBe(0);
  expect(await page.evaluate(() => window.__closed)).toEqual(["Rest almost done — get ready"]);
});

test("a banner too young to close is cleared by the follow-up pass after 32 s", async ({ page }) => {
  await armedPage(page, { minCloseMs: 30000 });
  await startRest(page);
  await page.clock.runFor(181000); // GO shown at 180 s
  await setHidden(page, false); // return 1 s after GO: close() is ignored
  await page.clock.runFor(2000);
  expect(await page.evaluate(() => window.__live.length)).toBe(1);
  expect(await page.evaluate(() => window.__closed.length)).toBe(0);
  await page.clock.runFor(32000); // past the 30 s floor: the follow-up clears it
  expect(await page.evaluate(() => window.__live.length)).toBe(0);
  expect(await page.evaluate(() => window.__closed)).toEqual(["Rest done — GO"]);
});

test("pausing a rest clears its stale heads-up banner", async ({ page }) => {
  await armedPage(page);
  await startRest(page);
  await page.clock.runFor(171000); // heads-up shown at 170 s
  expect(await page.evaluate(() => window.__live.length)).toBe(1);
  await page.locator("#pauseRest").click();
  await expect.poll(() => page.evaluate(() => window.__live.length)).toBe(0);
  expect(await page.evaluate(() => window.__closed)).toEqual(["Rest almost done — get ready"]);
});

test("boot clears a rest banner left from a previous session", async ({ page }) => {
  await armedPage(page, { seed: "Rest done — GO" });
  await expect.poll(() => page.evaluate(() => window.__live.length)).toBe(0);
  expect(await page.evaluate(() => window.__closed)).toEqual(["Rest done — GO"]);
});

test("a thawed tick far past the rest's end stays silent (no stale banner)", async ({ page }) => {
  await armedPage(page);
  await startRest(page);
  await page.clock.runFor(5000); // a few live ticks anchor the scheduled end
  await page.clock.setSystemTime(new Date("2026-11-13T10:10:00")); // "locked phone": wall clock jumps, timers frozen
  await page.clock.runFor(1000); // the thawed tick flips to GO, minutes late
  const shown = await page.evaluate(() => window.__shown);
  expect(shown.length).toBe(0);
});

test("opted out means no notification even at GO", async ({ page }) => {
  await armedPage(page);
  await page.evaluate(() => localStorage.setItem("gym-notify", "0"));
  await startRest(page);
  await page.clock.runFor(181000);
  const shown = await page.evaluate(() => window.__shown);
  expect(shown.length).toBe(0);
});

/* ── P2: away pushes ride the Worker. PUSH_API/PUSH_VAPID come from
   localStorage overrides (the wrangler-dev seam), the subscription is
   stubbed on the fake registration, and every /api/* POST is captured —
   the tests assert what the client asks the Worker to do, when it
   cancels, and that the dormant path (no Worker URL) asks nothing.    */

const PUSH_KEY = "B" + "A".repeat(86); // 87 b64url chars → exactly 65 decoded bytes (an uncompressed P-256 point)
const CAP_ID = "11111111-2222-4333-8444-555555555555";
const T0 = Date.parse("2026-11-13T10:00:00");
const F0 = T0 + 60000; // the frozen instant every push test runs at (pauseAt fast-forwards here)

async function captureWorker(page, failPlan) {
  /* failPlan (optional): { path: [status, ...] } — each status is returned
     once for that path, then 200; lets a test stage a 404/5xx reply       */
  const posts = [];
  await page.route("https://push.test/api/**", (route) => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    posts.push({ path: path, body: req.postDataJSON() });
    const plan = failPlan && failPlan[path];
    const status = plan && plan.length ? plan.shift() : 200;
    route.fulfill({ status: status, contentType: "application/json", body: JSON.stringify({ id: CAP_ID }) });
  });
  return posts;
}

async function pushArmedPage(page, opts) {
  const o = opts || {};
  await page.addInitScript(({ key, id, seq, hidden, notify, permission, revoked, subFail, subErr }) => {
    if (key) localStorage.setItem("gym-push-vapid", key);
    localStorage.setItem("gym-push-api", "https://push.test");
    localStorage.setItem("gym-notify", notify ? "1" : "0"); // the tap must grant, then subscribe
    if (id) localStorage.setItem("gym-push", JSON.stringify({ id: id, seq: seq || 0 }));
    window.__subs = [];
    window.__unsubs = 0;
    window.__shown = [];
    window.__live = [];
    const reg = {
      showNotification: (t, opt) => { window.__shown.push([t, opt]); return Promise.resolve(); },
      getNotifications: () => Promise.resolve([]),
      pushManager: {
        subscribe: (so) => {
          window.__subs.push(so);
          /* subFail/subErr: browser subscribe() rejections */
          if (subErr) return Promise.reject(Object.assign(new Error(subErr.message), { name: subErr.name }));
          if (subFail) return Promise.reject(Object.assign(new Error("Subscribe failed"), { name: "NotAllowedError" }));
          return Promise.resolve({ toJSON: () => ({ endpoint: "https://fcm.googleapis.com/fcm/send/e2e", keys: { p256dh: "k", auth: "a" } }) });
        },
        /* revoked: iOS silently dropped the subscription (getSubscription null) */
        getSubscription: () => Promise.resolve(revoked ? null : { unsubscribe: () => { window.__unsubs++; return Promise.resolve(true); } })
      }
    };
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { ready: Promise.resolve(reg), register: () => Promise.resolve(reg), controller: null, addEventListener: () => {} }
    });
    window.Notification = { permission: permission, requestPermission: () => Promise.resolve(permission) };
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
  }, { key: o.key === undefined ? PUSH_KEY : o.key, id: o.id, seq: o.seq, hidden: !!o.hidden, notify: !!o.notify, permission: o.permission || "granted", revoked: !!o.revoked, subFail: !!o.subFail, subErr: o.subErr || null });
  await page.clock.install({ time: new Date(T0) });
  await page.goto(base);
  /* install ticks in real time; freeze at F0 so goAt/prepAt assertions are exact */
  await page.clock.pauseAt(new Date(F0));
}

function setHidden(page, hidden) {
  return page.evaluate((h) => {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => h });
    document.dispatchEvent(new Event("visibilitychange"));
  }, hidden);
}

test("enabling notifications subscribes and registers the capability id", async ({ page }) => {
  const posts = await captureWorker(page);
  await pushArmedPage(page);
  await page.locator("#menuBtn").click();
  await page.locator("#notifyToggle").click();
  await expect.poll(() => page.evaluate(() => window.__subs.length)).toBe(1);
  const sub = await page.evaluate(() => window.__subs[0]);
  expect(sub.userVisibleOnly).toBe(true);
  /* the key arrives as decoded bytes, never a base64 string (65 = P-256 point) */
  expect(sub.applicationServerKey.length).toBe(65);
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].path).toBe("/api/subscribe");
  expect(posts[0].body.subscription.endpoint).toBe("https://fcm.googleapis.com/fcm/send/e2e");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gym-push"))).not.toBeNull();
  const rec = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-push")));
  expect(rec.id).toBe(CAP_ID);
  expect(rec.seq).toBe(0);
});

test("a rest schedules the away push with a sanitized lift line; GO cancels it", async ({ page }) => {
  const posts = await captureWorker(page);
  await pushArmedPage(page, { id: CAP_ID, seq: 0, hidden: true });
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].path, "boot cancels any rows a dead page left behind").toBe("/api/cancel");
  await startRest(page);
  await expect.poll(() => posts.length).toBe(2);
  /* hidden page: GO fires at rest end (on time); the 10 s heads-up is armed alongside */
  expect(posts[1].path).toBe("/api/schedule");
  expect(posts[1].body.goAt).toBe(F0 + 180000);
  expect(posts[1].body.prepAt).toBe(F0 + 170000);
  expect(posts[1].body.goAt - posts[1].body.prepAt, "the early push is a full 10 s before GO").toBe(10000);
  expect(posts[1].body.lift, "the exercise name leads the capped lift line").toBe("Smith squat · 2/3");
  expect(posts[1].body.id).toBe(CAP_ID);
  expect(posts[1].body.seq).toBe(2);

  await page.clock.runFor(181000); // GO — the live page cancels its own push
  await expect.poll(() => posts.length).toBe(3);
  expect(posts[2].path).toBe("/api/cancel");
  expect(posts[2].body.seq).toBe(3);
});

test("pause cancels the push and resume re-arms it from the resume moment", async ({ page }) => {
  const posts = await captureWorker(page);
  await pushArmedPage(page, { id: CAP_ID, seq: 0, hidden: true });
  await expect.poll(() => posts.length).toBe(1); // boot cancel
  await startRest(page);
  await expect.poll(() => posts.length).toBe(2);

  await page.clock.runFor(120000); // the rest runs down to 60 s left
  await page.locator("#pauseRest").click();
  await expect.poll(() => posts.length).toBe(3);
  expect(posts[2].path, "a paused rest has no GO moment to push").toBe("/api/cancel");

  await page.clock.runFor(120000); // a long pause — the resumed GO must move
  await page.locator("#pauseRest").click(); // Resume
  await expect.poll(() => posts.length).toBe(4);
  expect(posts[3].path).toBe("/api/schedule");
  expect(posts[3].body.goAt, "resume at F0+240 s: 60 s rest ends at F0+300 s").toBe(F0 + 300000);
  expect(posts[3].body.prepAt).toBe(F0 + 290000, "prep rides the machine's end (F0+300 s) minus 10 s");
});

test("restarting a lift mid-rest cancels the away push (v399)", async ({ page }) => {
  const posts = await captureWorker(page);
  await pushArmedPage(page, { id: CAP_ID, seq: 0, hidden: true });
  await expect.poll(() => posts.length).toBe(1); // boot cancel
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click(); // set 1 -> active rest, away push scheduled
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1].path).toBe("/api/schedule");

  await page.locator("#detailsBtn").click(); // ‹ Back opens the full workout list
  await page.locator(".liftrow").first().click(); // open the current lift under the rest strip
  await page.locator("#setLog .setrow").first().click(); // editing a set lifts the quiet; Restart reachable
  await page.locator("#resetLiftBtn").click();
  await page.locator("#resetLiftBtn").click(); // two taps
  await expect.poll(() => posts.length).toBe(3);
  expect(posts[2].path, "restarting a lift mid-rest must cancel its away push").toBe("/api/cancel");
  await expect(page.locator("#timerBar")).not.toHaveClass(/active|go/);
});

test("hiding the page mid-rest arms the heads-up push; returning cancels it", async ({ page }) => {
  const posts = await captureWorker(page);
  await pushArmedPage(page, { id: CAP_ID, seq: 0, hidden: false });
  await expect.poll(() => posts.length).toBe(1); // boot cancel
  await startRest(page); // visible: only the GO push is armed
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1].body.prepAt, "an on-app rest arms no heads-up push").toBe(0);
  expect(posts[1].body.goAt, "visible GO keeps the 4 s cancel margin").toBe(F0 + 184000);

  await setHidden(page, true);
  await expect.poll(() => posts.length).toBe(3);
  expect(posts[2].path).toBe("/api/schedule");
  expect(posts[2].body.goAt, "hidden GO fires at rest end").toBe(F0 + 180000);
  expect(posts[2].body.prepAt, "the heads-up joins when the page hides").toBe(F0 + 170000);

  await setHidden(page, false);
  await expect.poll(() => posts.length).toBe(4);
  expect(posts[3].path, "returning to the app cancels the away pushes").toBe("/api/cancel");
});

test("a late hide still arms the heads-up and schedules GO at rest end (GYM-4)", async ({ page }) => {
  const posts = await captureWorker(page);
  await pushArmedPage(page, { id: CAP_ID, seq: 0, hidden: false });
  await expect.poll(() => posts.length).toBe(1); // boot cancel
  await startRest(page);
  await expect.poll(() => posts.length).toBe(2);
  await page.clock.runFor(171000); // 1 s past the heads-up moment (170 s)
  await setHidden(page, true);
  await expect.poll(() => posts.length).toBe(3);
  expect(posts[2].path).toBe("/api/schedule");
  expect(posts[2].body.goAt, "hidden GO fires at rest end (F0+180 s)").toBe(F0 + 180000);
  expect(posts[2].body.prepAt, "a late heads-up is still posted so the Worker fires it now").toBe(F0 + 170000);
});

test("hiding near GO schedules GO at rest end instead of dropping the schedule (GYM-4)", async ({ page }) => {
  const posts = await captureWorker(page);
  await pushArmedPage(page, { id: CAP_ID, seq: 0, hidden: false });
  await expect.poll(() => posts.length).toBe(1);
  await startRest(page);
  await expect.poll(() => posts.length).toBe(2);
  await page.clock.runFor(179000); // 1 s before rest end
  await setHidden(page, true);
  await expect.poll(() => posts.length).toBe(3);
  expect(posts[2].path).toBe("/api/schedule");
  expect(posts[2].body.goAt, "hidden GO fires at rest end (F0+180 s), 1 s ahead").toBe(F0 + 179000 + 1000);
  expect(posts[2].body.prepAt, "the heads-up moment is already past; Worker fires it now").toBe(F0 + 170000);
});

test("enabling notifications mid-rest arms the heads-up for a later hide (GYM-4)", async ({ page }) => {
  const posts = await captureWorker(page);
  await pushArmedPage(page, { id: null, seq: 0, hidden: false });
  await startRest(page);
  expect(posts.length).toBe(0); // no push record yet: nothing posted
  await page.locator("#detailsBtn").click(); // peek opens the header/menu during rest
  await page.locator("#menuBtn").click();
  await page.locator("#notifyToggle").click(); // enable mid-rest
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[0].path).toBe("/api/subscribe");
  expect(posts[1].path).toBe("/api/schedule");
  expect(posts[1].body.goAt, "visible GO keeps the 4 s cancel margin").toBe(F0 + 184000);
  expect(posts[1].body.prepAt, "an on-app enable arms no heads-up push").toBe(0);

  await setHidden(page, true);
  await expect.poll(() => posts.length).toBe(3);
  expect(posts[2].path).toBe("/api/schedule");
  expect(posts[2].body.goAt, "hidden GO fires at rest end").toBe(F0 + 180000);
  expect(posts[2].body.prepAt, "the heads-up joins when the page hides").toBe(F0 + 170000);
});

test("a reload mid-rest cancels the Worker's rows on boot (no phantom banner)", async ({ page }) => {
  const posts = await captureWorker(page);
  await pushArmedPage(page, { id: CAP_ID, seq: 5 });
  await expect.poll(() => posts.length).toBe(1);
  expect(posts[0].path).toBe("/api/cancel");
  expect(posts[0].body.seq, "the boot cancel rides the same seq chain").toBe(6);
});

test("toggle off cancels the push and unsubscribes, even without a Worker reply", async ({ page }) => {
  const posts = await captureWorker(page);
  await pushArmedPage(page, { id: CAP_ID, seq: 0, hidden: true, notify: true });
  await expect.poll(() => posts.length).toBe(1); // boot cancel
  await page.locator("#menuBtn").click();
  await page.locator("#notifyToggle").click(); // on -> off
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1].path, "the off-tap cancels any armed rows first").toBe("/api/cancel");
  await expect.poll(() => page.evaluate(() => window.__unsubs)).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem("gym-push"))).toBeNull();
});

test("lost permission tears down the push record instead of leaving it armed (v370)", async ({ page }) => {
  const posts = await captureWorker(page);
  /* permission revoked after opt-in: gym-notify flips to Off, and the push
     record must be torn down too — pre-fix it stayed armed and un-disarmable
     (the Off toggle only ever takes the enable branch once notify is "0") */
  await pushArmedPage(page, { id: CAP_ID, seq: 0, hidden: true, notify: true, permission: "denied" });
  await expect.poll(() => posts.length).toBe(2); // boot cancel + teardown cancel
  expect(posts[0].path).toBe("/api/cancel");
  expect(posts[1].path, "the permission-loss downgrade cancels the Worker's rows").toBe("/api/cancel");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gym-push"))).toBeNull();
  expect(await page.evaluate(() => localStorage.getItem("gym-notify"))).toBe("0");
  await expect.poll(() => page.evaluate(() => window.__unsubs)).toBe(1);
  await page.locator("#menuBtn").click();
  await expect(page.locator("#notifyToggle")).toHaveText("Rest notifications: Off");
});

test("a 404 from the Worker clears the record, stops posting, and says so (page visible)", async ({ page }) => {
  const posts = await captureWorker(page, { "/api/schedule": [404] });
  await pushArmedPage(page, { id: CAP_ID, seq: 0, hidden: false, notify: true });
  await expect.poll(() => posts.length).toBe(1); // boot cancel
  await startRest(page); // the schedule POST draws the 404
  await expect.poll(() => posts.length).toBe(2);
  expect(posts[1].path).toBe("/api/schedule");
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gym-push"))).toBeNull();
  /* the one honest sentence, instead of a toggle that silently lies */
  expect(await page.evaluate(() => document.getElementById("modalMsg").textContent))
    .toContain("Away pushes ended");
  await page.clock.runFor(181000); // GO — nothing further: the dead record is gone
  expect(posts.length, "no posts ride a cleared record").toBe(2);
  /* the toggle must tell the truth too, or the one-tap re-arm the copy
     promises takes two taps: the first turns the lying "On" off */
  expect(await page.evaluate(() => localStorage.getItem("gym-notify")), "404 downgrades the opt-in").toBe("0");
  /* at GO the header/menu is hidden — start the next set, then open the menu */
  await page.locator("#skipRest").click();
  await page.locator("#menuBtn").click();
  await expect(page.locator("#notifyToggle")).toHaveText("Rest notifications: Off");
  const subsBefore = await page.evaluate(() => window.__subs.length);
  await page.locator("#notifyToggle").click(); // one tap re-arms
  await expect.poll(() => page.evaluate(() => window.__subs.length)).toBe(subsBefore + 1);
  await expect.poll(() => posts.filter((p) => p.path === "/api/subscribe").length).toBe(1);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("gym-push") || "null")?.id)).toBe(CAP_ID);
  await expect(page.locator("#notifyToggle")).toHaveText("Rest notifications: On");
});

test("a failed subscribe rolls the opt-in back to Off instead of showing On (v391)", async ({ page }) => {
  const posts = await captureWorker(page);
  /* the tap sets gym-notify="1" and renders "On" before pushOn() runs;
     a rejected subscribe (iOS: not an installed Home Screen app) must
     roll the opt-in back, mirroring the off path, or the toggle shows
     "On" with no subscription behind it */
  await pushArmedPage(page, { subFail: true });
  await page.locator("#menuBtn").click();
  await page.locator("#notifyToggle").click();
  await expect.poll(() => page.evaluate(() => window.__subs.length)).toBe(1);
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gym-notify"))).toBe("0");
  await expect(page.locator("#notifyToggle")).toHaveText("Rest notifications: Off");
  expect(await page.evaluate(() => document.getElementById("modalMsg").textContent))
    .toContain("Away pushes need the app installed on the Home Screen");
  expect(posts.filter((p) => p.path === "/api/subscribe").length).toBe(0);
});

test("a Worker 507 subscribe error rolls back to Off and shows HTTP status and error (GYM-8)", async ({ page }) => {
  await page.route("https://push.test/api/subscribe", (route) => {
    route.fulfill({ status: 507, contentType: "application/json", body: JSON.stringify({ error: "full" }) });
  });
  await pushArmedPage(page);
  await page.locator("#menuBtn").click();
  await page.locator("#notifyToggle").click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gym-notify"))).toBe("0");
  await expect(page.locator("#notifyToggle")).toHaveText("Rest notifications: Off");
  await expect(page.locator("#modalMsg")).toHaveText("Away pushes failed (HTTP 507: full)");
});

test("a Worker 400 error containing notallowed is not misread as Home Screen install (GYM-8)", async ({ page }) => {
  await page.route("https://push.test/api/subscribe", (route) => {
    route.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "notallowed" }) });
  });
  await pushArmedPage(page);
  await page.locator("#menuBtn").click();
  await page.locator("#notifyToggle").click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gym-notify"))).toBe("0");
  await expect(page.locator("#modalMsg")).toHaveText("Away pushes failed (HTTP 400: notallowed)");
});

test("an empty non-2xx subscribe reply still surfaces the HTTP status (GYM-8)", async ({ page }) => {
  await page.route("https://push.test/api/subscribe", (route) => {
    route.fulfill({ status: 502, contentType: "text/plain", body: "" });
  });
  await pushArmedPage(page);
  await page.locator("#menuBtn").click();
  await page.locator("#notifyToggle").click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gym-notify"))).toBe("0");
  await expect(page.locator("#modalMsg")).toHaveText("Away pushes failed (HTTP 502)");
});

test("a 200 subscribe reply without an id surfaces no id (GYM-8)", async ({ page }) => {
  await page.route("https://push.test/api/subscribe", (route) => {
    route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({}) });
  });
  await pushArmedPage(page);
  await page.locator("#menuBtn").click();
  await page.locator("#notifyToggle").click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gym-notify"))).toBe("0");
  await expect(page.locator("#modalMsg")).toHaveText("Away pushes failed (no id)");
});

test("a non-NotAllowedError subscribe exception surfaces its name and message (GYM-8)", async ({ page }) => {
  await pushArmedPage(page, { subErr: { name: "InvalidStateError", message: "Subscription failed" } });
  await page.locator("#menuBtn").click();
  await page.locator("#notifyToggle").click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gym-notify"))).toBe("0");
  await expect(page.locator("#modalMsg")).toHaveText("Away pushes failed (InvalidStateError: Subscription failed)");
});

test("a network failure on subscribe surfaces TypeError (GYM-8)", async ({ page }) => {
  await page.route("https://push.test/api/subscribe", (route) => route.abort("failed"));
  await pushArmedPage(page);
  await page.locator("#menuBtn").click();
  await page.locator("#notifyToggle").click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("gym-notify"))).toBe("0");
  await expect(page.locator("#modalMsg")).toContainText(/^Away pushes failed \(TypeError/);
});

test("a 5xx on the schedule gets exactly one retry at the same seq", async ({ page }) => {
  const posts = await captureWorker(page, { "/api/schedule": [500] });
  await pushArmedPage(page, { id: CAP_ID, seq: 0, hidden: true });
  await expect.poll(() => posts.length).toBe(1); // boot cancel
  await startRest(page);
  await expect.poll(() => posts.length).toBe(3); // schedule + its one retry
  expect(posts[1].path).toBe("/api/schedule");
  expect(posts[2].path, "one immediate retry — a lost schedule costs one banner").toBe("/api/schedule");
  expect(posts[2].body.seq, "same seq: a double-apply is stale-dropped by the DO").toBe(posts[1].body.seq);
});

test("a revoked iOS subscription is healed at launch without a toggle tap", async ({ page }) => {
  const posts = await captureWorker(page);
  /* opt-in on, permission granted, a stored record — but iOS silently dropped
     the real subscription (getSubscription null). Pre-fix nothing re-subscribed,
     so away pushes could never arrive again while the toggle read "On". */
  await pushArmedPage(page, { id: CAP_ID, seq: 5, hidden: true, notify: true, revoked: true });
  await expect.poll(() => page.evaluate(() => window.__subs.length)).toBe(1);
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("gym-push") || "null")?.id)).toBe(CAP_ID);
  await expect.poll(() => posts.filter((p) => p.path === "/api/subscribe").length).toBe(1);
});

test("a live subscription is left alone at launch (no resubscribe)", async ({ page }) => {
  const posts = await captureWorker(page);
  await pushArmedPage(page, { id: CAP_ID, seq: 5, hidden: true, notify: true });
  await page.waitForTimeout(150);
  expect(await page.evaluate(() => window.__subs.length)).toBe(0);
  expect(posts.filter((p) => p.path === "/api/subscribe").length).toBe(0);
});

test("without a Worker URL nothing is ever sent (dormant path)", async ({ page }) => {
  const posts = await captureWorker(page);
  await pushArmedPage(page, { key: "", hidden: true });
  await startRest(page);
  await page.clock.runFor(181000);
  expect(posts.length, "PUSH_API empty: no /api/* request at any transition").toBe(0);
  expect(await page.evaluate(() => localStorage.getItem("gym-push"))).toBeNull();
});