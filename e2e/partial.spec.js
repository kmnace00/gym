/* A partial workout's logged sets must reach history (Dec 9 decision).
   The finish screen always counted them, but Progress/CSV/PRs read
   liftHistory, which bankLift only wrote for COMPLETED lifts — so a partial
   finish under-counted every downstream number permanently. The sets were
   performed; finish now banks every lift with logged sets. */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");

test("finishing a partial lift writes its sets to history and Progress", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-12-04T10:00:00") }); // Friday
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, split: "3", state: {}, liftHistory: {},
    active: { id: "ses_p", date: "2026-12-04", day: "fri", startedAt: Date.parse("2026-12-04T10:00:00"), endedAt: null, accSec: 0, runningSince: Date.parse("2026-12-04T10:00:00"), status: "active" }
  })));
  await page.reload();

  /* one set of the first lift's three, then finish as partial */
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await page.clock.runFor(400);
  await page.locator("#skipRest").click();
  await page.clock.runFor(400);
  await page.locator("#backBtn").click();
  await page.locator("#finishBtn").click();
  await expect(page.locator("#sumTitle")).toContainText("partial, 0 of 8 lifts");
  await page.locator("#sumDone").click();

  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
  const entry = saved.liftHistory["fri:0"] && saved.liftHistory["fri:0"][0];
  expect(entry, "the partial lift is banked").toBeTruthy();
  expect(entry.setsDone).toBe(1);
  expect(entry.sets).toHaveLength(1);
  expect(entry.sid).toBe("ses_p");

  /* and the banked set is what Progress/CSV/PRs read */
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pSessions")).toHaveText("1");
  await expect(page.locator("#pSets")).toHaveText("1");
  await expect(page.locator("#pSub")).toContainText("1 workout");
  expect(errors).toEqual([]);
});

/* v386: a partial session is performed work (it banks, above) but must not
   drive progression — feeding suggestLoad/stallLoad/2-for-2 misreads a
   truncated session as a completed one. Pin the two failure shapes: a
   partial between two qualifying sessions must not break the 2-for-2 chain,
   and a partial newest entry must not become the suggestion's "last". */
test("a partial session does not break the 2-for-2 chain (v386)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-11-10T10:00:00") });
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: {
      "fri:0": [
        { date: "2026-10-20", load: 60, reps: 8, rir: 2, hitTop: true, setsDone: 3 },
        { date: "2026-10-27", load: 45, reps: 8, rir: 2, hitTop: true, setsDone: 1, partial: true },
        { date: "2026-11-03", load: 60, reps: 8, rir: 2, hitTop: true, setsDone: 3 }
      ]
    }
  })));
  await page.reload();
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#suggestText")).toContainText("(hit top twice) → try 62.5");
  await expect(page.locator("#suggestText")).not.toContainText("45");
  expect(errors, "no console errors").toEqual([]);
});

test("the roll path banks a stale session's sets into history (v386)", async ({ page }) => {
  /* Closing the app without Finish left the sets only in the sessionLog
     snapshot — Progress/CSV/PRs (liftHistory readers) under-counted them,
     the same gap v383 fixed for the finish path. Reopening a day later must
     bank them. */
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-12-05T10:00:00") }); // Saturday
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, split: "3",
    state: { "fri:0": { done: 1, load: 60, reps: 6, rir: 2, exId: "fri-smith-squat", sets: [{ load: 60, reps: 6, rir: 2 }] } },
    liftHistory: {},
    active: { id: "ses_old", date: "2026-12-04", day: "fri", startedAt: Date.parse("2026-12-04T10:00:00"), endedAt: null, accSec: 600, runningSince: null, status: "active" },
    sessionLog: []
  })));
  await page.reload();
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
  const entry = saved.liftHistory["fri:0"] && saved.liftHistory["fri:0"][0];
  expect(entry, "the stale session's set is banked").toBeTruthy();
  expect(entry.setsDone).toBe(1);
  expect(entry.partial).toBe(true);
  expect(entry.date).toBe("2026-12-04");
  expect(errors, "no console errors").toEqual([]);
});

/* v387: Prev names the session actually done last. A newest partial entry
   fell through to the older completed session (suggestion's fallback), so
   the line he loads the bar from showed sets he didn't do last — the same
   lie v185 fixed for deload. The suggestion still falls back (v386). */
test("Prev names the partial session actually done last (v387)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-11-13T10:00:00") }); // Friday
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: {
      "fri:0": [
        { date: "2026-10-30", load: 50, reps: 6, rir: 2, hitTop: false, setsDone: 3, sets: [{ load: 50, reps: 6, rir: 2 }, { load: 50, reps: 6, rir: 2 }, { load: 50, reps: 6, rir: 2 }] },
        { date: "2026-11-06", load: 45, reps: 6, rir: 2, hitTop: false, setsDone: 1, partial: true, sets: [{ load: 45, reps: 6, rir: 2 }] }
      ]
    }
  })));
  await page.reload();
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#prevLine")).toContainText("Prev (partial): 45×6");
  await expect(page.locator("#prevLine")).not.toContainText("50×6");
  /* the suggestion still reads the last COMPLETED session (v386) */
  await expect(page.locator("#suggestText")).toContainText("keep 50");
  expect(errors, "no console errors").toEqual([]);
});

/* v388: banking every lift partially is performed work, but the week strip
   must not call the day done. One completed lift among seven partials is
   still a partial day; Progress counts no completed week day. */
test("an all-partial Friday reads partly logged, not done (v388)", async ({ page }) => {
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") }); // Friday
  await page.goto(url);
  await page.evaluate(() => {
    const liftHistory = {};
    for (let i = 0; i < 8; i++) {
      liftHistory["fri:" + i] = [{
        date: "2026-11-06", load: 50, reps: 6, rir: 2,
        hitTop: false, setsDone: 1, partial: true,
        sets: [{ load: 50, reps: 6, rir: 2 }]
      }];
    }
    liftHistory["fri:0"] = [{
      date: "2026-11-06", load: 50, reps: 6, rir: 2,
      hitTop: false, setsDone: 3,
      sets: [
        { load: 50, reps: 6, rir: 2 },
        { load: 50, reps: 6, rir: 2 },
        { load: 50, reps: 6, rir: 2 }
      ]
    }];
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: "fri", idx: 0, split: "3", state: {}, liftHistory, sessionLog: []
    }));
  });
  await page.reload();
  await expect(page.locator(".daytab[data-day='fri']")).toHaveClass(/partial/);
  await expect(page.locator(".daytab[data-day='fri']")).not.toHaveClass(/done/);
  await expect(page.locator(".daytab[data-day='fri']")).toHaveAttribute("aria-label", /partly logged/);
  await expect(page.locator("#dayWeekSummary")).toContainText("Fri partly logged");
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pDays")).toHaveText("0/3");
  expect(errors, "no console errors").toEqual([]);
});
