/* Progress dashboard, merge-on-import, and the no-scroll invariant. */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");

async function seed(page, obj) {
  await page.goto(url);
  await page.evaluate((o) => localStorage.setItem("gym-tool-v2", JSON.stringify(o)), obj);
  await page.reload();
}

test("progress view opens, shows stats, and Back returns to the day", async ({ page }) => {
  await seed(page, {
    v: 2, cur: "fri", idx: 0,
    state: { "fri:0": { done: 3 } },
    liftHistory: {
      "fri:0": [
        { date: "2026-10-01", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3 },
        { date: "2026-11-01", load: 55, reps: 6, rir: 2, hitTop: true, setsDone: 3 }
      ],
      "sat:0": [{ date: "2026-11-01", load: 90, reps: 7, rir: 2, hitTop: false, setsDone: 3 }]
    }
  });
  await page.locator("#progressBtn").click();
  await expect(page.locator("#progressView")).toBeVisible();
  await expect(page.locator("#pSessions")).toHaveText("2"); // two workout dates
  await expect(page.locator("#pSets")).toHaveText("9");
  await expect(page.locator("#pDays")).toHaveText(/\d\/3/);
  await expect(page.locator("#pMovers .pmover")).toHaveCount(1); // only fri:0 has two entries
  await page.locator("#backBtn").click();
  await expect(page.locator("#dayView")).toBeVisible();
});

test("a zero-volume day's bar is dimmed so it does not read as filled (v200)", async ({ page }) => {
  await seed(page, {
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:0": [{ date: "2026-11-13", load: 60, reps: 6, rir: 2, hitTop: true, setsDone: 3 }] }
  });
  await page.locator("#progressBtn").click();
  const bars = page.locator("#pDayBars .pdbar");
  await expect(bars).toHaveCount(3);
  await expect(bars.nth(0)).not.toHaveClass(/zero/);
  await expect(bars.nth(1)).toHaveClass(/zero/);
  await expect(bars.nth(2)).toHaveClass(/zero/);
});

test("a plain lift logged at 0 load shows its PR in reps, not pounds (v202)", async ({ page }) => {
  // Leg extension (fri:5) is a plain load:null lift. Logging 0 is allowed, and
  // progressMetric falls back to the rep count for a load-less plain lift — so
  // the PR card must say "12 reps", not the nonsense "12 lb".
  await seed(page, {
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:5": [{ date: "2026-11-13", load: 0, reps: 12, rir: 1, hitTop: false, setsDone: 3 }] }
  });
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pPr")).toHaveText("PR Leg extension · 12 reps");
});

test("an assisted lift at 0 help still shows its PR in pounds (v202)", async ({ page }) => {
  // Assisted dip (fri:7) valued at 0 help is still a full-bodyweight 1RM in lb,
  // so the reps branch must not swallow it (guards the v202 formatter).
  await seed(page, {
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:7": [{ date: "2026-11-13", load: 0, reps: 6, rir: 2, hitTop: false, setsDone: 3 }] }
  });
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pPr")).toHaveText(/^PR Assisted dip · \d+ lb$/);
});

test("progress view fits the screen with no vertical scroll", async ({ page }) => {
  await seed(page, { v: 2, cur: "fri", idx: 0, state: {}, liftHistory: {} });
  await page.locator("#progressBtn").click();
  await expect(page.locator("#progressView")).toBeVisible();
  const ok = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
  expect(ok, "progress view must not scroll").toBe(true);
  await expect(page.locator("#pMovers")).toBeVisible();
});

test("a 6 MB backup is rejected before it is ever read (B3-17)", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(url);
  await page.locator("#menuBtn").click();

  const huge = Buffer.from("x".repeat(6000000));
  await page.setInputFiles("#importFile", { name: "huge.json", mimeType: "application/json", buffer: huge });
  await expect(page.locator("#modalMsg")).toContainText("File too large");

  // the restore path guards the same way
  await page.setInputFiles("#replaceFile", { name: "huge.json", mimeType: "application/json", buffer: huge });
  await expect(page.locator("#modalMsg")).toContainText("File too large");

  // the store still works: a normal import succeeds afterwards
  /* v411: a bodyweight signal makes this a backup at all (foreign-shape
     guard) — the B3-17 too-large pin above is unchanged. */
  const backup = JSON.stringify({ v: 2, cur: "fri", idx: 0, bodyweight: 75, state: {}, liftHistory: {}, sessionLog: [] });
  await page.setInputFiles("#importFile", { name: "b.json", mimeType: "application/json", buffer: Buffer.from(backup) });
  await expect(page.locator("#modalMsg")).toContainText("Merged:");

  expect(errors).toEqual([]);
});

test("the undo button names the snapshot it will restore (B3-20)", async ({ page }) => {
  await page.goto(url);
  await page.locator("#menuBtn").click();
  // note: CSS (.modalbtn display:flex) overrides the `hidden` attribute, so the
  // button is on screen even with no snapshot — with no snapshot it keeps the
  // generic label.
  await expect(page.locator("#restoreSnapshot")).toHaveText("Undo last reset / restore");

  await page.locator("#resetDay").click(); // two-tap confirm snapshots "pre-reset-day"
  await page.locator("#resetDay").click();
  await expect(page.locator("#restoreSnapshot")).toContainText("Undo Reset day");

  // a lift restart renames the snapshot to what it actually is
  await page.locator("#modalClose").click();
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").click();
  await page.locator("#resetLiftBtn").click();
  await page.locator("#resetLiftBtn").click();
  await page.locator("#menuBtn").click();
  await expect(page.locator("#restoreSnapshot")).toContainText("Undo Restart lift");
});

test("import reports how many sessions merged and how many collisions resolved (B3-19)", async ({ page }) => {
  await seed(page, {
    v: 4, cur: "fri", idx: 0, state: {}, sessionLog: [],
    liftHistory: { "fri:0": [{ date: "2026-10-01", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3 }] }
  });
  const backup = JSON.stringify({
    v: 4, cur: "fri", idx: 0, state: {}, sessionLog: [],
    liftHistory: {
      "fri:0": [
        { date: "2026-11-01", load: 55, reps: 6, rir: 2, hitTop: true, setsDone: 3 },
        { date: "2026-11-08", load: 60, reps: 6, rir: 2, hitTop: true, setsDone: 3 },
        { date: "2026-10-01", load: 52, reps: 6, rir: 1, hitTop: false, setsDone: 4 }
      ]
    }
  });
  await page.locator("#menuBtn").click();
  await page.setInputFiles("#importFile", { name: "b.json", mimeType: "application/json", buffer: Buffer.from(backup) });
  await expect(page.locator("#modalMsg")).toContainText("+2 new sessions");
  await expect(page.locator("#modalMsg")).toContainText("1 same-date kept the fuller copy");
});

test("import merges history instead of replacing it", async ({ page }) => {
  await seed(page, {
    v: 2, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:0": [{ date: "2026-10-01", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3 }] }
  });
  const backup = JSON.stringify({
    v: 2, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 55, reps: 6, rir: 2, hitTop: true, setsDone: 3 }] }
  });
  await page.locator("#menuBtn").click();
  await page.setInputFiles("#importFile", { name: "b.json", mimeType: "application/json", buffer: Buffer.from(backup) });
  await expect(page.locator("#modalMsg")).toContainText("Merged:");
  await page.locator("#modalClose").click();
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pSessions")).toHaveText("2"); // both sessions kept
});

test("import-merge keeps the device's day/lift cursor", async ({ page }) => {
  await seed(page, {
    v: 4, cur: "fri", idx: 2, bodyweight: 165, state: {}, liftHistory: {}, sessionLog: []
  });
  const backup = JSON.stringify({
    v: 4, cur: "sun", idx: 5, bodyweight: 165, state: {}, liftHistory: {}, sessionLog: []
  });
  await page.locator("#menuBtn").click();
  await page.setInputFiles("#importFile", { name: "b.json", mimeType: "application/json", buffer: Buffer.from(backup) });
  await expect(page.locator("#modalMsg")).toContainText("Merged:");
  await page.locator("#modalClose").click();

  const saved = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    return { cur: p.cur, idx: p.idx };
  });
  expect(saved).toEqual({ cur: "fri", idx: 2 });

  await expect(page.locator("#dayTitle")).toContainText("Friday");
  await page.locator(".liftrow").nth(2).click();
  await expect(page.locator("#liftMeta")).toContainText("Lift 3 of 8");
});

test("a payload with absurd counts renders bounded sets, not a hang", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await seed(page, {
    v: 3, cur: "fri", idx: 0,
    state: {
      "fri:0": {
        done: 1e9, topHits: 1e9, load: 50, reps: 6, rir: 2,
        sets: new Array(4000).fill({ load: 50, reps: 6, rir: 2 })
      }
    },
    liftHistory: { "fri:0": [{ date: "2026-10-01", load: 50, reps: 6, rir: 2, setsDone: 1e9 }] },
    sessionLog: [{ id: "ses_x", date: "2026-11-01", day: "fri", status: "complete",
      accSec: 1e9, durationSec: 1e9, lifts: { "fri:0": { done: 1e9, sets: [] } } }],
    bodyweight: 1e9
  });

  await page.locator(".liftrow").first().click();
  await expect(page.locator("#setCount")).toContainText("All 3 sets done");
  const rows = await page.locator("#setLog .setrow").count();
  expect(rows, "the set log is bounded by DONE_MAX, not the imported count").toBeLessThanOrEqual(12);
  const ok = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
  expect(ok, "a hostile payload must not break the no-scroll invariant").toBe(true);

  await page.locator("#backBtn").click();
  await page.locator("#progressBtn").click();
  const stats = await page.evaluate(() => Array.from(document.querySelectorAll(".pv")).map((e) => e.textContent));
  expect(stats.some((v) => /Infinity|NaN/.test(v)), "no Infinity/NaN in the progress stats").toBe(false);

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

test("the This-week counter uses the Fri–Sun block, not a rolling 7 days", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.clock.install({ time: new Date("2026-11-06T10:00:00") }); // a Friday
  // Fri is a *complete* block (all 8 lifts logged on 2026-11-06) so weekStatus
  // marks it "done"; Sat/Sun activity is dated outside the Fri–Sun block.
  await seed(page, {
    v: 3, cur: "fri", idx: 0, state: {}, bodyweight: 75, sessionLog: [],
    liftHistory: {
      "fri:0": [
        { date: "2026-10-31", load: 50, reps: 6, rir: 2, setsDone: 3 },
        { date: "2026-11-06", load: 50, reps: 6, rir: 2, setsDone: 3 }
      ],
      "fri:1": [{ date: "2026-11-06", load: 45, reps: 6, rir: 2, setsDone: 3 }],
      "fri:2": [{ date: "2026-11-06", load: 40, reps: 8, rir: 2, setsDone: 3 }],
      "fri:3": [{ date: "2026-11-06", load: 35, reps: 10, rir: 2, setsDone: 3 }],
      "fri:4": [{ date: "2026-11-06", load: 30, reps: 10, rir: 2, setsDone: 3 }],
      "fri:5": [{ date: "2026-11-06", load: 25, reps: 12, rir: 2, setsDone: 3 }],
      "fri:6": [{ date: "2026-11-06", load: 20, reps: 12, rir: 2, setsDone: 3 }],
      "fri:7": [{ date: "2026-11-06", load: 15, reps: 12, rir: 2, setsDone: 3 }],
      "sat:0": [{ date: "2026-11-01", load: 60, reps: 6, rir: 2, setsDone: 3 }],
      "sun:0": [{ date: "2026-10-31", load: 40, reps: 8, rir: 2, setsDone: 3 }]
    }
  });

  await page.locator("#progressBtn").click();
  await expect(page.locator("#pDays")).toHaveText("1/3");
  await expect(page.locator("#pSub")).toContainText("1/3 this week");
  await expect(page.locator("#pHeatCount")).toHaveText(/\/24$/);

  await page.locator("#backBtn").click();
  await expect(page.locator("#daySummary")).toContainText("8 lifts · ");

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
});

test("trend sparkline is opt-in via the Trend pill", async ({ page }) => {
  await seed(page, {
    v: 2, cur: "fri", idx: 0,
    state: { "fri:0": { done: 0, load: 55, reps: 6, rir: 2, topHits: 0, lastRir: null } },
    liftHistory: {
      "fri:0": [
        { date: "2026-10-01", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3 },
        { date: "2026-11-01", load: 55, reps: 6, rir: 2, hitTop: true, setsDone: 3 }
      ]
    }
  });
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#sparkWrap")).toBeHidden();
  await page.locator("#trendToggle").click();
  await expect(page.locator("#sparkWrap")).toBeVisible();
});

test("the share summary states the workout count once (v187)", async ({ page }) => {
  /* summaryText computed sessionCount twice and printed it as both
     "N workouts" and "N training days" — the same number stated twice. */
  await page.addInitScript(() => {
    window.__copied = null;
    Object.defineProperty(navigator, "clipboard", { value: { writeText: (t) => { window.__copied = t; return Promise.resolve(); } }, configurable: true });
    /* Chrome exposes navigator.share on file:// too, so the app would take the
       Web Share branch and never touch the clipboard stub (test-only fix). */
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
  });
  await seed(page, {
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: {
      "fri:0": [
        { date: "2026-11-01", load: 50, reps: 6, rir: 2, setsDone: 3 },
        { date: "2026-11-08", load: 55, reps: 6, rir: 2, setsDone: 3 }
      ]
    }
  });
  await page.locator("#menuBtn").click();
  await page.locator("#shareSummary").click();
  const text = await page.evaluate(() => window.__copied);
  expect(text).toContain("2 workouts");
  expect(text).not.toContain("training days");
});

test("a poisoned learned calibration falls back to the seed estimate (v190)", async ({ page }) => {
  /* the gym-calibration key sits outside the payload's sanitize path:
     warmupSec 100000 (or Infinity via 1e999) must not reach the day
     estimate — calOpts accepts only calibration()'s own output contract. */
  await seed(page, { v: 5, cur: "fri", idx: 0, state: {}, liftHistory: {} });
  await page.evaluate(() => localStorage.setItem("gym-calibration", JSON.stringify({ warmupSec: 100000, overheadSec: 15 })));
  await page.reload();
  const mins = await page.evaluate(() => {
    const m = /~(\d+) min/.exec(document.getElementById("daySummary").textContent || "");
    return m ? parseInt(m[1], 10) : null;
  });
  expect(mins, "the day estimate stays in a sane range").not.toBeNull();
  expect(mins).toBeLessThan(200);
});

test("the trend windows progression sessions, not raw history (v182)", async ({ page }) => {
  /* 13 real sessions, then 11 swapped ones, then 1 more real session: the
     last 12 RAW entries hold only 1 progression session, so a window-first
     read hides the trend entirely; the filter-first read keeps 12 points. */
  const hist = [];
  for (let i = 0; i < 13; i++) hist.push({ date: "2026-08-" + String(1 + i).padStart(2, "0"), load: 50 + i, reps: 6, rir: 2, hitTop: true, setsDone: 3 });
  for (let i = 0; i < 11; i++) hist.push({ date: "2026-09-" + String(1 + i).padStart(2, "0"), load: 135, reps: 6, rir: 2, setsDone: 3, swap: "Close-grip bench press" });
  hist.push({ date: "2026-10-01", load: 63, reps: 6, rir: 2, hitTop: true, setsDone: 3 });
  await seed(page, {
    v: 5, cur: "fri", idx: 0,
    state: { "fri:0": { done: 0, load: 55, reps: 6, rir: 2, topHits: 0, lastRir: null } },
    liftHistory: { "fri:0": hist }
  });
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#trendToggle")).toBeVisible();
  await page.locator("#trendToggle").click();
  await expect(page.locator("#sparkWrap")).toBeVisible();
  const pts = await page.evaluate(() => {
    const d = document.querySelector("#sparkline path").getAttribute("d");
    return d.split(" L").length;
  });
  expect(pts, "the sparkline plots the last 12 progression sessions").toBe(12);
});

test("merge counts an already-logged date as a collision, not a new session (U141)", async ({ page }) => {
  const entry = { date: "2026-11-06", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 3 };
  await seed(page, {
    v: 5, cur: "fri", idx: 0, bodyweight: 165, state: {}, sessionLog: [],
    liftHistory: { "fri:0": [entry] }
  });
  const backup = JSON.stringify({
    v: 5, cur: "fri", idx: 0, bodyweight: 165, state: {}, sessionLog: [],
    liftHistory: { "fri:0": [entry], "fri:1": [entry] } // same date, a second lift key
  });
  await page.locator("#menuBtn").click();
  await page.setInputFiles("#importFile", { name: "same-date.json", mimeType: "application/json", buffer: Buffer.from(backup) });
  await expect(page.locator("#modalMsg")).toContainText("1 same-date kept the fuller copy");
  await expect(page.locator("#modalMsg")).not.toContainText("new session"); // stale pre-fix: "+1 new session"
  await page.locator("#modalClose").click();
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pSessions")).toHaveText("1");
});

test("merge counts a session-log-only backup as a new workout (U141)", async ({ page }) => {
  await seed(page, { v: 5, cur: "fri", idx: 0, bodyweight: 165, state: {}, liftHistory: {}, sessionLog: [] });
  const backup = JSON.stringify({
    v: 5, cur: "fri", idx: 0, bodyweight: 165, state: {}, liftHistory: {},
    sessionLog: [{ id: "ses_x", date: "2026-11-06", day: "fri", status: "complete", durationSec: 600, lifts: {} }]
  });
  await page.locator("#menuBtn").click();
  await page.setInputFiles("#importFile", { name: "log-only.json", mimeType: "application/json", buffer: Buffer.from(backup) });
  await expect(page.locator("#modalMsg")).toContainText("+1 new session"); // stale pre-fix: "no changes"
  await page.locator("#modalClose").click();
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pSessions")).toHaveText("1");
});

test("empty movers copy does not claim a lift was never logged twice (U131)", async ({ page }) => {
  await seed(page, { v: 5, cur: "fri", idx: 0, state: {}, sessionLog: [], liftHistory: { "fri:5": [
    { date: "2026-10-01", load: 0, reps: 12, rir: 1, hitTop: false, setsDone: 3, bw: false },
    { date: "2026-11-01", load: 100, reps: 8, rir: 1, hitTop: false, setsDone: 3, bw: false }
  ] } });
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pPr")).toContainText("PR Leg extension"); // it was logged twice
  await expect(page.locator("#pMovers")).toContainText("No comparable lifts yet"); // stale pre-fix
  await expect(page.locator("#pMovers")).not.toContainText("No lift logged twice yet");
});

test("top movers never divides reps by 1RM (U130)", async ({ page }) => {
  await seed(page, {
    v: 5, cur: "fri", idx: 0, state: {}, sessionLog: [],
    liftHistory: { "fri:5": [
      { date: "2026-10-01", load: 0, reps: 12, rir: 1, hitTop: false, setsDone: 3, bw: false },
      { date: "2026-11-01", load: 100, reps: 8, rir: 1, hitTop: false, setsDone: 3, bw: false }
    ] }
  });
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pMovers")).not.toContainText("%"); // pre-fix: "+955.8%"
});

test("merge confirmation counts workouts, not lift rows (U129)", async ({ page }) => {
  await seed(page, { v: 5, cur: "fri", idx: 0, bodyweight: 165, state: {}, liftHistory: {}, sessionLog: [] });
  const lifts = await page.evaluate(() => Gym.DAYS.fri.ex.map((e) => ({ id: e.id, load: e.load || 0, reps: e.r, rir: e.rir, s: e.s })));
  const lh = {};
  lifts.forEach((e, i) => {
    lh["fri:" + i] = [{ date: "2026-11-06", load: e.load, reps: e.reps, rir: e.rir, hitTop: false, setsDone: e.s, exId: e.id }];
  });
  const backup = JSON.stringify({ v: 5, cur: "fri", idx: 0, bodyweight: 165, state: {}, liftHistory: lh, sessionLog: [] });
  await page.locator("#menuBtn").click();
  await page.setInputFiles("#importFile", { name: "one-workout.json", mimeType: "application/json", buffer: Buffer.from(backup) });
  await expect(page.locator("#modalMsg")).toContainText("+1 new session");
  await expect(page.locator("#modalMsg")).not.toContainText("+8 new sessions");
  await page.locator("#modalClose").click();
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pSessions")).toHaveText("1");
});

test("Recent sessions makes no trend claim from a single session (U118)", async ({ page }) => {
  /* One session draws no spark line (app.js clears pSpark under 2 points), so
     the note must not claim a "tonnage trend" that is not rendered. */
  await page.clock.install({ time: new Date("2026-11-24T10:00:00") });
  await seed(page, {
    v: 5, cur: "fri", idx: 0, state: {}, sessionLog: [],
    liftHistory: { "fri:0": [
      { date: "2026-11-20", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3 }
    ] }
  });
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pNote")).toHaveText("Last 1 session");
  await expect(page.locator("#pSpark")).toBeEmpty();
});

test("Recent sessions still claims a trend from two sessions (U118)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-24T10:00:00") });
  await seed(page, {
    v: 5, cur: "fri", idx: 0, state: {}, sessionLog: [],
    liftHistory: { "fri:0": [
      { date: "2026-11-18", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3 },
      { date: "2026-11-20", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 3 }
    ] }
  });
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pNote")).toHaveText("Last 2 sessions · tonnage trend");
  await expect(page.locator("#pSpark path")).toHaveCount(1);
});
