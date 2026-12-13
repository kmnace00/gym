/* New-behaviour checks: backup nudge, tap-to-type, deload, PR, rest lock. */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");

async function seed(page, obj) {
  await page.goto(url);
  await page.evaluate((o) => localStorage.setItem("gym-tool-v2", JSON.stringify(o)), obj);
  await page.reload();
}

/* Several checks seed a Friday state and assert Friday lifts/layout; pin a
   Friday clock so the spec is deterministic on any run day. */
test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
});

test("overdue backup banner backs up on tap and dismisses on ✕ (B5-04)", async ({ page }) => {
  const seedOverdue = () => seed(page, {
    v: 2, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 50, reps: 6, rir: 2, hitTop: true, setsDone: 3 }] }
  });

  await seedOverdue();
  await expect(page.locator("#backupBar")).toBeVisible();
  await expect(page.locator("#backupBarText")).toContainText("Never backed up");
  const noScroll = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
  expect(noScroll, "banner must not cause scrolling").toBe(true);

  // "Backup" downloads the file now — no two-trip detour through the modal (B5-04)
  const dlPromise = page.waitForEvent("download");
  await page.locator("#backupBarSave").click();
  const dl = await dlPromise;
  expect(dl.suggestedFilename()).toMatch(/^gym-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(page.locator("#modal"), "the modal never opens").toBeHidden();
  await expect(page.locator("#backupBar")).toBeVisible();
  await expect(page.locator("#backupBarText")).toContainText("Backup downloaded ✓");

  // the ✕ still dismisses without a download
  await seedOverdue();
  await expect(page.locator("#backupBar")).toBeVisible();
  await page.locator("#backupBarDismiss").click();
  await expect(page.locator("#backupBar")).toBeHidden();
});

test("switching day tabs mid-edit keeps the edit in its own day (B5-05)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await seed(page, {
    v: 2, cur: "fri", idx: 0, bodyweight: 75,
    state: {
      "fri:0": { done: 1, load: 60, reps: 6, rir: 2, topHits: 0, lastRir: 2, sets: [{ load: 60, reps: 6, rir: 2 }] },
      "sat:0": { done: 1, load: 90, reps: 5, rir: 2, topHits: 0, lastRir: 2, sets: [{ load: 90, reps: 5, rir: 2 }] }
    },
    liftHistory: {}
  });

  // edit a logged Friday set: the working load moves 60 -> 62.5 mid-edit
  await page.locator(".liftrow").first().click();
  await page.locator("[data-set='0']").click();
  await page.locator("#loadUp").click();
  await expect(page.locator("#loadVal")).toHaveText("62.5");

  // Switch to Saturday mid-edit. The day chevrons live in the day view, so
  // fire the switch the way a mid-edit one would hit it: while the edit is
  // live, stepping forward until Saturday's title is up.
  await page.evaluate(() => {
    for (let i = 0; i < 3 && !document.getElementById("dayTitle").textContent.includes("Saturday"); i++)
      document.getElementById("dayNext").click();
  });
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#loadVal"), "Saturday's lift must not inherit Friday's edit").toHaveText("90");

  // Friday's own working record equals the pre-edit values, not the half-made edit
  const state = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).state);
  expect(state["fri:0"].load, "Friday must keep its pre-edit load").toBe(60);
  expect(state["sat:0"].load, "Saturday's load must be untouched").toBe(90);

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});

test("restore and merge salvage a damaged backup instead of rejecting it (B5-06)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  // Batch-4-style truncated JSON: one complete entry, a cut-off tail
  const truncated = '{"v":4,"cur":"fri","idx":0,"state":{},"liftHistory":{"fri:0":[' +
    '{"date":"2026-11-01","load":50,"reps":6,"rir":2,"setsDone":3},' +
    '{"date":"2026-11-08","load":55';

  await seed(page, { v: 2, cur: "fri", idx: 0, state: {}, liftHistory: {} });
  await page.locator("#menuBtn").click();

  // Restore (replace): the quarantined "dead end" bytes now salvage instead of failing
  await page.setInputFiles("#replaceFile", { name: "damaged.json", mimeType: "application/json", buffer: Buffer.from(truncated) });
  await expect(page.locator("#modalMsg"), "a damaged backup must salvage, not fail").toContainText("Recovered 1 entry from a damaged backup");
  await expect(page.locator("#modalMsg")).not.toContainText("Restore failed");

  // Merge: the recovered entries fold into the current payload
  await page.setInputFiles("#importFile", { name: "damaged.json", mimeType: "application/json", buffer: Buffer.from(truncated) });
  await expect(page.locator("#modalMsg")).toContainText("Recovered 1 entry from a damaged backup — Merged:");

  // Bytes with nothing to recover are still rejected
  await page.setInputFiles("#replaceFile", { name: "junk.json", mimeType: "application/json", buffer: Buffer.from("garbage") });
  await expect(page.locator("#modalMsg")).toContainText("Restore failed — not a Gym backup");

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});

/* Cell N: a file with zero Gym data must not restore-success over the real log */
test("a bare {v:5} file is rejected on restore and merge — the log survives (v400)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  const entry = { date: "2026-11-01", load: 50, reps: 6, rir: 2, hitTop: true, setsDone: 3 };
  await seed(page, { v: 5, cur: "fri", idx: 0, state: {}, liftHistory: { "fri:0": [entry] }, sessionLog: [] });

  await page.locator("#menuBtn").click();
  await page.setInputFiles("#replaceFile", { name: "bare.json", mimeType: "application/json", buffer: Buffer.from('{"v":5}') });
  await expect(page.locator("#modalMsg"), "a zero-data file must not read as restored").toContainText("Restore failed — not a Gym backup");
  await expect(page.locator("#modalMsg")).not.toContainText("restored");

  await page.setInputFiles("#importFile", { name: "bare.json", mimeType: "application/json", buffer: Buffer.from('{"v":5}') });
  await expect(page.locator("#modalMsg"), "a zero-data file must not read as merged").toContainText("Import failed — not a Gym backup");

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
  expect(stored.liftHistory["fri:0"], "the real log entry survives both rejections").toHaveLength(1);
  expect(stored.liftHistory["fri:0"][0].load).toBe(50);

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});

/* Cell Z: a foreign-shaped file copying Gym key names must not
   restore-success or merge-success over the real log either (v411) */
test("a foreign-shaped file is rejected on restore and merge — the log survives (v411)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  const entry = { date: "2026-11-01", load: 50, reps: 6, rir: 2, hitTop: true, setsDone: 3 };
  await seed(page, { v: 5, cur: "fri", idx: 0, state: {}, liftHistory: { "fri:0": [entry] }, sessionLog: [] });

  await page.locator("#menuBtn").click();
  await page.setInputFiles("#replaceFile", { name: "foreign.json", mimeType: "application/json", buffer: Buffer.from('{"v":5,"liftHistory":{"foo":1}}') });
  await expect(page.locator("#modalMsg"), "a foreign-shaped file must not read as restored").toContainText("Restore failed — not a Gym backup");
  await expect(page.locator("#modalMsg")).not.toContainText("restored");

  await page.setInputFiles("#importFile", { name: "foreign.json", mimeType: "application/json", buffer: Buffer.from('{"v":5,"liftHistory":{"foo":1}}') });
  await expect(page.locator("#modalMsg"), "a foreign-shaped file must not read as merged").toContainText("Import failed — not a Gym backup");

  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
  expect(stored.liftHistory["fri:0"], "the real log entry survives both rejections").toHaveLength(1);
  expect(stored.liftHistory["fri:0"][0].load).toBe(50);

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});

test("restoring a newer-version backup says so (B5-07)", async ({ page }) => {
  await seed(page, { v: 2, cur: "fri", idx: 0, state: {}, liftHistory: {} });
  const v99 = JSON.stringify({ v: 99, cur: "fri", idx: 0, state: {}, liftHistory: {}, sessionLog: [] });
  await page.locator("#menuBtn").click();
  await page.setInputFiles("#replaceFile", { name: "future.json", mimeType: "application/json", buffer: Buffer.from(v99) });
  await expect(page.locator("#modalMsg"), "a future-version backup must name itself, not read as garbage").toContainText("newer version of the app — reload the app, then try again");
  await page.setInputFiles("#importFile", { name: "future.json", mimeType: "application/json", buffer: Buffer.from(v99) });
  await expect(page.locator("#modalMsg")).toContainText("newer version of the app");
});

test("tap the load value to type a precise number (and it persists)", async ({ page }) => {
  await page.goto(url);
  await page.locator(".liftrow").first().click();
  await page.locator("#loadVal").click();
  const vin = page.locator(".vin");
  await expect(vin).toBeVisible();
  await vin.fill("67.5");
  await vin.press("Enter");
  await expect(page.locator("#loadVal")).toHaveText("67.5");

  await page.reload();
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#loadVal")).toHaveText("67.5");
});

test("typed and held load/reps stop at sane caps (B3-18)", async ({ page }) => {
  await page.goto(url);
  await page.locator(".liftrow").first().click();

  // typing an absurd weight clamps to 2000 lb
  await page.locator("#loadVal").click();
  await page.locator(".vin").fill("99999");
  await page.locator(".vin").press("Enter");
  await expect(page.locator("#loadVal")).toHaveText("2000");

  // the stepper cannot walk past the cap either
  for (let i = 0; i < 30; i++) await page.locator("#loadUp").click();
  await expect(page.locator("#loadVal")).toHaveText("2000");

  // reps cap at 999
  await page.locator("#repVal").click();
  await page.locator(".vin").fill("9999");
  await page.locator(".vin").press("Enter");
  await expect(page.locator("#repVal")).toHaveText("999");
  for (let i = 0; i < 10; i++) await page.locator("#repUp").click();
  await expect(page.locator("#repVal")).toHaveText("999");

  // the clamped value is what persists
  await page.reload();
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#loadVal")).toHaveText("2000");
  await expect(page.locator("#repVal")).toHaveText("999");
});

test("three stalled sessions surface a stall reset suggestion with Apply", async ({ page }) => {
  await seed(page, {
    v: 2, cur: "fri", idx: 0,
    state: { "fri:0": { done: 0, load: 60, reps: 6, rir: 2, topHits: 0, lastRir: null } },
    liftHistory: {
      "fri:0": [
        { date: "2026-10-18", load: 60, reps: 5, rir: 1, hitTop: false, setsDone: 3 },
        { date: "2026-10-25", load: 60, reps: 5, rir: 1, hitTop: false, setsDone: 3 },
        { date: "2026-11-01", load: 60, reps: 5, rir: 1, hitTop: false, setsDone: 3 }
      ]
    }
  });
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#suggestText")).toContainText("reset to");
  await expect(page.locator("#applyLoad")).toBeVisible();
  await page.locator("#applyLoad").click();
  await expect(page.locator("#loadVal")).toHaveText("55");
});

test("a set that beats history shows a New PR hint", async ({ page }) => {
  await seed(page, {
    v: 2, cur: "fri", idx: 0,
    state: { "fri:0": { done: 0, load: 60, reps: 6, rir: 2, topHits: 0, lastRir: null } },
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 50, reps: 6, rir: 2, hitTop: true, setsDone: 3 }] }
  });
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").click();
  await expect(page.locator("#hint")).toContainText("New PR");
});

test("an extra set lighter than today's PR does not announce a new PR (B5-08)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await seed(page, {
    v: 2, cur: "fri", idx: 0,
    state: { "fri:0": { done: 0, load: 70, reps: 6, rir: 2, topHits: 0, lastRir: null } },
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 50, reps: 6, rir: 2, hitTop: true, setsDone: 3 }] }
  });

  await page.locator(".liftrow").first().click();
  // three 70x6 sets complete the lift and set the real PR (70 > 50)
  await page.locator("#doneBtn").click(); await page.locator("#skipRest").click();
  await page.locator("#doneBtn").click(); await page.locator("#skipRest").click();
  await page.locator("#doneBtn").click(); await page.locator("#skipRest").click();
  // back to lift 1 and add an extra set at 67.5: lighter than today's PR,
  // heavier than the old session — the false "New PR" scenario
  await page.locator("#backBtn").click();
  await page.locator(".liftrow").first().click();
  await page.locator("#loadDown").click();
  await page.locator("#doneBtn").click();
  await expect(page.locator("#hint"), "67.5 must not beat the 70 PR logged minutes ago").not.toContainText("New PR");

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});

test("the undo/restore button is hidden until a snapshot exists (B5-12)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await seed(page, { v: 2, cur: "fri", idx: 0, state: {}, liftHistory: {} });

  await page.locator("#menuBtn").click();
  await expect(page.locator("#restoreSnapshot"), "a fresh profile has no snapshot to restore").toBeHidden();
  const visible = await page.evaluate(() => {
    const el = document.getElementById("restoreSnapshot");
    return getComputedStyle(el).display !== "none";
  });
  expect(visible, "display:flex must not override [hidden]").toBe(false);

  // a reset writes a snapshot, and the named button appears
  await page.locator("#resetDay").click();
  await page.locator("#resetDay").click();
  await expect(page.locator("#restoreSnapshot")).toBeVisible();
  await expect(page.locator("#restoreSnapshot")).toContainText("Undo Reset day");
  await page.locator("#restoreSnapshot").click();
  await expect(page.locator("#modalMsg")).toContainText("Snapshot restored");

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});

test("restoring an old snapshot rolls its session forward to today (v193)", async ({ page }) => {
  /* the pinned clock makes today 2026-11-06; the snapshot was taken a week
     earlier, mid-workout. Boot and backup-restore roll a stale active.date
     forward (v150) — the snapshot path must too, or the next workout banks
     under 2026-10-30 and overwrites that day's real entry. */
  await seed(page, { v: 5, cur: "fri", idx: 0, state: {}, liftHistory: {} });
  await page.evaluate(() => {
    localStorage.setItem("gym-tool-v2-snapshot", JSON.stringify({
      at: 1761800000000, label: "pre-clear",
      payload: {
        v: 5, cur: "fri", idx: 0, state: { "fri:0": { done: 1, load: 50, reps: 6, rir: 2, sets: [{ load: 50, reps: 6, rir: 2 }] } },
        liftHistory: { "fri:0": [{ date: "2026-10-30", load: 50, reps: 6, rir: 2, setsDone: 3 }] },
        sessionLog: [],
        active: { id: "ses_old", date: "2026-10-30", day: "fri", startedAt: 1761800000000, endedAt: null, accSec: 300, runningSince: null, status: "active" }
      }
    }));
  });
  await page.reload();
  await page.locator("#menuBtn").click();
  await page.locator("#restoreSnapshot").click();
  await expect(page.locator("#modalMsg")).toContainText("Snapshot restored");
  const activeDate = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).active.date);
  expect(activeDate, "the restored session belongs to today, not the snapshot's day").toBe("2026-11-06");
});

test("the undo button dates an evening snapshot by the local day, not UTC (v197)", async ({ browser }) => {
  /* a snapshot taken at 8 PM local is already tomorrow in UTC; the label
     must name the day the user actually took it, as every other date in
     the app does. The context pins the user's timezone so the test
     discriminates on any host (on a UTC host it would pass vacuously). */
  const context = await browser.newContext({ timezoneId: "America/Chicago" });
  const page = await context.newPage();
  await seed(page, { v: 5, cur: "fri", idx: 0, state: {}, liftHistory: {} });
  await page.evaluate(() => {
    localStorage.setItem("gym-tool-v2-snapshot", JSON.stringify({
      at: new Date(2026, 10, 18, 20, 0, 0).getTime(), label: "pre-reset-day",
      payload: { v: 5, cur: "fri", idx: 0, state: {}, liftHistory: {}, sessionLog: [], active: null }
    }));
  });
  await page.reload();
  await page.locator("#menuBtn").click();
  await expect(page.locator("#restoreSnapshot")).toContainText("Undo Reset day (Nov 18)");
  await context.close();
});

test("undo walks down the stack and redoes at the bottom (N2 v417)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  const day = "fri";
  const bw = () => page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).bodyweight);

  // P0 (bodyweight 90 with one logged set) → Reset day → P1 (done 0) → Clear all → P2 (empty)
  await seed(page, { v: 5, cur: day, idx: 0, bodyweight: 90, state: { "fri:0": { done: 1, load: 60, reps: 6, rir: 2, topHits: 0, lastRir: 2, sets: [{ load: 60, reps: 6, rir: 2 }] } }, liftHistory: {}, sessionLog: [] });
  await page.locator("#menuBtn").click();
  await page.locator("#resetDay").click(); await page.locator("#resetDay").click();
  const btn1 = (await page.locator("#restoreSnapshot").textContent()) || "";
  expect(btn1, "depth 1 keeps today's exact label shape").toMatch(/^Undo Reset day( \(.+\))?$/);
  expect(btn1, "no more-saved suffix at depth 1").not.toContain("more saved");
  await page.locator("#clearAll").click(); await page.locator("#clearAll").click();
  await expect(page.locator("#restoreSnapshot")).toContainText("Undo Clear (");
  await expect(page.locator("#restoreSnapshot")).toContainText("· 1 more saved");
  // Undo once: pre-clear (post-reset) data back; next undo names the reset
  await page.locator("#restoreSnapshot").click();
  await expect(page.locator("#modalMsg")).toContainText("Snapshot restored");
  await expect(page.locator("#restoreSnapshot")).toContainText("Undo Reset day (");
  await expect(page.locator("#restoreSnapshot")).not.toContainText("more saved");
  expect(await bw(), "pre-clear bodyweight back").toBe(90);
  // Undo again: pre-reset data back (two sets' worth of history marker: done 1)
  await page.locator("#restoreSnapshot").click();
  expect(await bw(), "pre-reset bodyweight back").toBe(90);
  const doneNow = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).state["fri:0"].done);
  expect(doneNow, "pre-reset set back").toBe(1);
  // Bottom of the stack: the button offers the redo
  await expect(page.locator("#restoreSnapshot")).toContainText("Redo snapshot restore (");
  // Redo: pre-clear (post-reset) state again
  await page.locator("#restoreSnapshot").click();
  const doneRedo = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).state["fri:0"].done);
  expect(doneRedo, "redo returns to the post-reset (pre-clear) state").toBe(0);

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});

test("undo×2 keeps the redo stack — redo×2 restores post-clear work (N2 v418 critic repro)", async ({ page }) => {
  /* The critic's repro: sets logged AFTER Clear all live only in the redo
     slot after Undo #1. Undo×2 replaced that slot, so Redo×2 lost them. */
  await seed(page, {
    v: 5, cur: "fri", idx: 0, bodyweight: 165,
    state: { "fri:0": { done: 1, load: 60, reps: 6, rir: 2, topHits: 0, lastRir: 2, sets: [{ load: 60, reps: 6, rir: 2 }] } },
    liftHistory: {}, sessionLog: []
  });
  const readP = () => page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    const f = (p.state && p.state["fri:0"]) || {};
    return { done: f.done || 0, sets: f.sets || [] };
  });
  const logSet = async () => {
    await page.locator(".liftrow").first().click();
    await page.locator("#doneBtn").click(); await page.locator("#skipRest").click();
    await page.locator("#backBtn").click();
  };

  // Reset day → done cleared; log a post-reset set
  await page.locator("#menuBtn").click();
  await page.locator("#resetDay").click(); await page.locator("#resetDay").click();
  await page.locator("#modalClose").click();
  await logSet();
  let p = await readP();
  expect(p.done, "post-reset set logs").toBe(1);

  // Clear all → log post-clear work at a marker load (62.5 = one step up);
  // it lives only in the redo slot after Undo #1
  await page.locator("#menuBtn").click();
  await page.locator("#clearAll").click(); await page.locator("#clearAll").click();
  await page.locator("#modalClose").click();
  await page.locator(".liftrow").first().click();
  await page.locator("#loadUp").click(); // 62.5, the post-clear marker
  await page.locator("#doneBtn").click(); await page.locator("#skipRest").click();
  await page.locator("#backBtn").click();
  p = await readP();
  const postClear = p;
  expect(postClear.sets.length, "post-clear work exists before undo").toBe(1);
  expect(postClear.sets[0].load, "post-clear marker load").toBe(62.5);

  await page.locator("#menuBtn").click();
  await expect(page.locator("#restoreSnapshot")).toContainText("Undo Clear (");
  await expect(page.locator("#restoreSnapshot")).toContainText("· 1 more saved");

  // Undo #1 → post-reset work; button offers the deeper undo
  await page.locator("#restoreSnapshot").click();
  await expect(page.locator("#modalMsg")).toContainText("Snapshot restored");
  await expect(page.locator("#restoreSnapshot")).toContainText("Undo Reset day (");

  // Undo #2 → pre-reset work; button offers REDO with two steps to go
  await page.locator("#restoreSnapshot").click();
  await expect(page.locator("#restoreSnapshot")).toContainText("Redo snapshot restore (");
  await expect(page.locator("#restoreSnapshot")).toContainText("· 1 more to redo");

  // Redo #1 → post-reset work again (newest redo entry)
  await page.locator("#restoreSnapshot").click();
  p = await readP();
  expect(p.done, "redo #1 returns to the post-reset state").toBe(1);

  // Redo #2 → the post-Clear sets MUST come back (the money assert)
  await page.locator("#restoreSnapshot").click();
  p = await readP();
  expect(p.sets, "the post-clear sets survive Undo×2 → Redo×2").toEqual(postClear.sets);
  // direction exhausted → reversed: the next offer is undo again, and its
  // top entry is the payload saved by the last redo ("Snapshot restore"),
  // with the pre-clear entry still beneath it
  await expect(page.locator("#restoreSnapshot")).toContainText("Undo Snapshot restore (");
  await expect(page.locator("#restoreSnapshot")).toContainText("· 1 more saved");
});

test("a hand-desynced nextDir boots clean and offers the live direction (N2 v420)", async ({ page }) => {
  /* v418 critic SHOULD-FIX: a wrapper naming the empty stack ("undo" with
     undo empty, redo live) made updateFoot throw at boot — the button never
     rendered. The store reader re-derives the direction instead. */
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  const entry = (bw) => ({ at: 1762000000000, label: "pre-snapshot-restore", payload: { v: 5, cur: "fri", idx: 0, bodyweight: bw, state: {}, liftHistory: {}, sessionLog: [], active: null } });
  await seed(page, { v: 5, cur: "fri", idx: 0, state: {}, liftHistory: {} });
  await page.evaluate((e) => {
    localStorage.setItem("gym-tool-v2-snapshot", JSON.stringify({ v: 1, undo: [], redo: [e], nextDir: "undo" }));
  }, entry(91));
  await page.reload();
  await page.locator("#menuBtn").click();
  await expect(page.locator("#restoreSnapshot"), "the desynced wrapper offers the live redo direction, not a crash").toContainText("Redo snapshot restore");
  await page.locator("#restoreSnapshot").click();
  await expect(page.locator("#modalMsg")).toContainText("Snapshot restored");

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});

test("arming a second destructive button restores the first one's label (B5-10)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await seed(page, {
    v: 2, cur: "fri", idx: 0, state: {},
    liftHistory: { "fri:0": [{ date: "2026-11-01", load: 50, reps: 6, rir: 2, hitTop: true, setsDone: 3 }] }
  });

  await page.locator("#menuBtn").click();
  await page.locator("#resetDay").click();
  await expect(page.locator("#resetDay")).toHaveText("Tap again to reset day");
  await page.locator("#clearAll").click();
  await expect(page.locator("#clearAll")).toHaveText("Tap again to erase everything");

  // both windows expire: neither label may stay stuck on the confirm text
  await page.waitForTimeout(2700);
  await expect(page.locator("#resetDay"), "Reset day's label must not stay armed").toHaveText("Reset day");
  await expect(page.locator("#clearAll")).toHaveText("Clear all data");

  // the two-tap confirm still works for the button armed last
  await page.locator("#resetDay").click();
  await page.locator("#resetDay").click();
  await expect(page.locator("#modalMsg")).toContainText("Day reset");

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});

test("full-screen rest has no lift nav arrows", async ({ page }) => {
  await page.goto(url);
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await expect(page.locator("#timerBar")).toHaveClass(/active/);
  await expect(page.locator("#rPrevBtn")).toHaveCount(0);
  await expect(page.locator("#rNextBtn")).toHaveCount(0);
});
/* B3-26 — the tempo cue used to disappear after lift 1; it now follows the
   lifter into the deep part of the session, and the short-phone layout must
   still fit on one screen. */
test("every lift shows the tempo cue and lift 5 still fits 390x667 (B3-26)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 667 });
  await seed(page, {
    v: 2, cur: "fri", idx: 4,
    state: {
      "fri:0": { done: 3, load: 55, reps: 6, rir: 2, topHits: 0, lastRir: 2 },
      "fri:1": { done: 3, load: 45, reps: 8, rir: 2, topHits: 0, lastRir: 2 },
      "fri:2": { done: 3, load: 40, reps: 8, rir: 1, topHits: 0, lastRir: 1 },
      "fri:3": { done: 3, load: 35, reps: 10, rir: 1, topHits: 0, lastRir: 1 },
      "fri:4": { done: 0, load: 30, reps: 10, rir: 2, topHits: 0, lastRir: null }
    },
    liftHistory: { "fri:4": [{ date: "2026-11-01", load: 28, reps: 10, rir: 2, hitTop: false, setsDone: 3 }] }
  });

  await page.locator(".liftrow").nth(4).click();
  await expect(page.locator("#exName")).toBeVisible();
  await expect(page.locator("#tempoLine"), "the cue must be on lift 5 too").toBeVisible();
  await expect(page.locator("#tempoLine")).toContainText("explode up");
  // the rest of the worst case is on screen too: prior line, suggestion, RIR hint
  await expect(page.locator("#prevLine")).toBeVisible();
  await expect(page.locator("#suggestText")).toBeVisible();
  await expect(page.locator("#rirHint")).toBeVisible();
  const ok = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
  expect(ok, "lift 5 at 390x667 must not scroll").toBe(true);
});

test("the RIR line stays and says the number in plain words (N13)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(url);
  await page.locator(".liftrow").first().click();
  // the first lift is prescribed 2 RIR: the line translates it with no tap
  await expect(page.locator("#rirHint")).toBeVisible();
  await expect(page.locator("#rirHint")).toContainText("2 in the tank");

  // tapping a different RIR re-words the line immediately
  await page.locator('.rir[data-rir="0"]').click();
  await expect(page.locator("#rirHint")).toContainText("0 in the tank");
  await page.locator('.rir[data-rir="2"]').click();
  await expect(page.locator("#rirHint")).toContainText("2 in the tank");

  // the line survives logging the lift's sets and moving on (it used to
  // retire forever after the first logged set — B5-03, superseded by N13)
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").click();
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").click();
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").click(); // lift complete -> advance to lift 2

  await expect(page.locator("#exName")).toBeVisible();
  await expect(page.locator("#rirHint"), "the line is still there on the next lift").toBeVisible();

  await page.reload();
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#rirHint"), "and after a reload").toBeVisible();

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});

/* B5-20 — hold-repeat steppers patch the readouts instead of rebuilding the
   whole lift view every 70 ms; the full render happens on release.          */
test("press-and-hold steppers do not rebuild the set log (B5-20)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));

  await page.goto(url);
  await page.locator(".liftrow").first().click();

  const before = await page.evaluate(() => Number(document.getElementById("loadVal").textContent));

  const rebuilds = await page.evaluate(async () => {
    const btn = document.getElementById("loadUp");
    const log = document.getElementById("setLog");
    let count = 0;
    const obs = new MutationObserver((records) => {
      for (const r of records) if (r.type === "childList") count++;
    });
    obs.observe(log, { childList: true });
    btn.dispatchEvent(new PointerEvent("pointerdown"));
    await new Promise((resolve) => setTimeout(resolve, 1000)); // hold: 400 ms delay + ~8 repeats
    btn.dispatchEvent(new PointerEvent("pointerup"));
    await new Promise((resolve) => setTimeout(resolve, 50));
    obs.disconnect();
    return count;
  });

  expect(rebuilds, "a 1 s hold must not rebuild #setLog more than the single release render")
    .toBeLessThanOrEqual(1);

  const after = await page.evaluate(() => Number(document.getElementById("loadVal").textContent));
  expect(after, "the held stepper actually raised the load").toBeGreaterThan(before);
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
  expect(saved.state["fri:0"].load, "the displayed value is the saved value").toBe(after);

  expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
});
