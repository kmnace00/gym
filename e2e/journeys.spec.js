/* Integration journeys: time boundaries, off days, and the finish summary.
   These use Playwright's clock so the app's date logic is deterministic.     */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");

test("an off day names where it logs, and that session shows up in its week", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-04T10:00:00") }); // Wednesday
  await page.goto(url);
  await expect(page.locator("#daySummary")).toContainText("Off day · logs as Friday");

  // log and finish Friday's workout on the Wednesday clock
  await page.locator(".liftrow").first().click();
  for (let lift = 0; lift < 8; lift++) {
    for (let set = 0; set < 3; set++) {
      await page.locator("#doneBtn").click();
      await page.locator("#skipRest").click();
    }
  }
  await page.locator("#skipRest").click(); // second tap of the finish arm
  await expect(page.locator("#summary")).toBeVisible();

  // The sets were banked on Wed 4 Nov but belong to Friday. Come Friday,
  // Progress (this-week count + heatmap) must show Friday without
  // double-counting it. (The day view itself carries no week marks since
  // N12 removed the tabs; the off-day line below is its own signal.)
  await page.clock.setSystemTime(new Date("2026-11-06T10:00:00"));
  await page.reload();
  await expect(page.locator("#daySummary")).not.toContainText("Off day");

  await page.locator("#progressBtn").click();
  await expect(page.locator("#pDays")).toHaveText("1/3");
  await expect(page.locator("#pHeatCount")).toHaveText("1/24");
  await expect(page.locator("#heatmap .hweek").last().locator(".hday").first()).toHaveClass(/on/);
});

test("a session that crosses midnight banks its sets on the start date", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T23:58:00") }); // Friday
  await page.goto(url);
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").click();
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").click();

  await page.clock.setSystemTime(new Date("2026-11-07T00:04:00")); // past midnight
  await page.locator("#doneBtn").click(); // completes the lift and banks it

  const last = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    const arr = p.liftHistory["fri:0"] || [];
    const e = arr.length ? arr[arr.length - 1] : null;
    return { date: e && e.date, sets: e && e.sets ? e.sets.length : 0, sessionDate: p.active && p.active.date };
  });
  expect(last.sessionDate, "session keeps its start date").toBe("2026-11-06");
  expect(last.date, "history follows the session date, not the wall clock").toBe("2026-11-06");
  expect(last.sets).toBe(3);

  // B3-11: the finish summary must count PRs against the session date, not the
  // wall clock. Finish the rest of Friday after midnight and check the PRs.
  await page.locator("#skipRest").click(); // end the rest after lift 1 completes
  for (let lift = 1; lift < 8; lift++) {
    for (let set = 0; set < 3; set++) {
      await page.locator("#doneBtn").click();
      await page.locator("#skipRest").click();
    }
  }
  await page.locator("#skipRest").click(); // second tap of the finish arm
  await expect(page.locator("#summary")).toBeVisible();
  const seen = await page.evaluate(() => ({
    wallClock: Gym.dateKey(),
    sessionDate: Gym.sessionDate(JSON.parse(localStorage.getItem("gym-tool-v2")))
  }));
  expect(seen.wallClock, "the clock is already past midnight").toBe("2026-11-07");
  expect(seen.sessionDate, "the session still belongs to Friday").toBe("2026-11-06");
  // 8 Friday lifts were logged, all banked on 2026-11-06: every PR is still a
  // PR today, even though "today" is now Saturday on the wall clock.
  await expect(page.locator("#sumPrs")).toHaveText("8 new");
});

test("the summary reports the day's tonnage and PRs", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") }); // Friday
  await page.goto(url);
  const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
  await page.evaluate(({ day, date }) => {
    const state = {};
    Gym.DAYS[day].ex.forEach((e, i) => {
      state[day + ":" + i] = { done: e.s, load: e.load || 0, reps: e.r, rir: e.rir, sets: [0, 1, 2].map(() => ({ load: 100, reps: 6, rir: 2 })) };
    });
    const sets = [0, 1, 2].map(() => ({ load: 100, reps: 6, rir: 2 }));
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 4, cur: day, idx: 0, bodyweight: 165, state, sessionLog: [],
      liftHistory: { [day + ":0"]: [{ date: date, load: 100, reps: 6, rir: 2, hitTop: true, setsDone: 3, sets: sets }] },
      active: { id: "ses_sum", date: date, day: day, startedAt: Date.now() - 1800000, endedAt: null, accSec: 1800, runningSince: null, status: "active" }
    }));
  }, { day, date });
  await page.reload();

  await page.locator("#finishBtn").click();
  await expect(page.locator("#summary")).toBeVisible();
  await expect(page.locator("#sumTitle")).toContainText("workout complete");
  await expect(page.locator("#sumSets")).toHaveText("24"); // 8 lifts × 3 sets done in full
  // 7 non-assist lifts × (100 lb × 6 reps × 3 sets = 1800) = 12600, plus
  // the assisted dip at (165 − 100) × 6 × 3 = 1170 → 13770 lb (13.8k).
  await expect(page.locator("#sumVol")).toHaveText("13.8k lb");
  /* Dec 9: finish banks every lift with sets, so this seeded day (all 8 lifts
     completed directly in state, bypassing Set Done) now matches real use:
     every lift has today's entry, and a lift's first entry is a PR exactly as
     the Progress view counts it. */
  await expect(page.locator("#sumPrs")).toHaveText("8 new");
  await expect(page.locator("#sumNext")).toContainText("Next");
});

/* round 13: the summary's next-session label follows the session just
   finished, not today's calendar day (an off-day finish of Friday's session
   named Friday itself as "next"). */
async function seedFullDay(page, dayKey) {
  const { date } = await page.evaluate(() => ({ date: Gym.dateKey() }));
  await page.evaluate(({ dayKey, date }) => {
    const state = {};
    Gym.DAYS[dayKey].ex.forEach((e, i) => {
      state[dayKey + ":" + i] = { done: e.s, load: e.load || 0, reps: e.r, rir: e.rir, sets: Array.from({ length: e.s }, () => ({ load: 100, reps: 6, rir: 2 })) };
    });
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: dayKey, idx: 0, bodyweight: 165, bodyweightSet: true, state, sessionLog: [], liftHistory: {},
      active: { id: "ses_next", date: date, day: dayKey, startedAt: Date.now() - 1800000, endedAt: null, accSec: 1800, runningSince: null, status: "active" }
    }));
  }, { dayKey, date });
  await page.reload();
}

test("summary next label: off-day finish of Friday's session names Saturday", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-12-15T10:00:00") }); // Tuesday — an off day
  await page.goto(url);
  await seedFullDay(page, "fri");
  await page.locator("#finishBtn").click();
  await expect(page.locator("#summary")).toBeVisible();
  await expect(page.locator("#sumNext")).toContainText("Next Sat in 4d");
});

test("summary next label: Sunday finish of Saturday's session names today", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-08T10:00:00") }); // Sunday
  await page.goto(url);
  await seedFullDay(page, "sat");
  await page.locator("#finishBtn").click();
  await expect(page.locator("#summary")).toBeVisible();
  const txt = await page.locator("#sumNext").textContent();
  expect(txt.startsWith("Next Sun")).toBe(true);
  expect(txt).not.toContain(" in ");
});

test("summary next label: Friday finish of Friday's session names Saturday in 1d", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") }); // Friday
  await page.goto(url);
  await seedFullDay(page, "fri");
  await page.locator("#finishBtn").click();
  await expect(page.locator("#summary")).toBeVisible();
  await expect(page.locator("#sumNext")).toContainText("Next Sat in 1d");
});

test("a time-boxed session can finish partial, and the summary says so", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") }); // Friday
  await page.setViewportSize({ width: 390, height: 667 });
  await page.goto(url);
  const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
  await page.evaluate(({ day, date }) => {
    const state = {};
    Gym.DAYS[day].ex.forEach((e, i) => {
      if (i < 6) state[day + ":" + i] = { done: e.s, load: e.load || 0, reps: e.r, rir: e.rir, sets: [0, 1, 2].map(() => ({ load: 100, reps: 6, rir: 2 })) };
    });
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: day, idx: 0, bodyweight: 165, bodyweightSet: true, state, sessionLog: [], liftHistory: {},
      active: { id: "ses_partial", date: date, day: day, startedAt: Date.now() - 1800000, endedAt: null, accSec: 1800, runningSince: null, status: "active" }
    }));
  }, { day, date });
  await page.reload();

  const fin = page.locator("#finishBtn");
  await expect(fin).toBeVisible();
  await expect(fin).toHaveText("Finish partial workout");
  await expect(page.locator("#continueBtn")).toBeVisible();
  const fits = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
  expect(fits, "Continue + Finish together must not overflow at 390×667").toBe(true);

  await fin.click();
  await expect(page.locator("#summary")).toBeVisible();
  await expect(page.locator("#sumTitle")).toHaveText("Fri — partial, 6 of 8 lifts");
  // 6 in-progress non-assist lifts × (100 lb × 6 reps × 3 sets = 1800) = 10800 lb.
  await expect(page.locator("#sumVol")).toHaveText("10.8k lb");
  await expect(page.locator("#sumSets")).toHaveText("18"); // 6 lifts × 3 sets done
  const log = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).sessionLog);
  expect(log.length, "the partial session banks an entry").toBe(1);
  expect(log[0].day).toBe(day);
  expect(log[0].status).toBe("complete");
  expect(log[0].lifts[day + ":5"]).toBeTruthy();
  expect(log[0].lifts[day + ":6"]).toBeFalsy();
});

test("with zero sets logged there is nothing to finish", async ({ page }) => {
  await page.goto(url);
  await expect(page.locator("#finishBtn")).toBeHidden();
});
