/* Day-switch guard: the app keeps ONE active session (a single day + date),
   and bankLift keys history by `cur` but dates by active.date. A fresh
   session adopts whichever day the chevrons or tabs select; once a set is
   logged the session day is locked, so switching away to log another day is
   blocked with a hint instead of banking that day's lift under the active
   session's date (e.g. a Saturday lift dated Friday). */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") }); // a Friday
});

async function seedFridaySession(page) {
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false, state: {},
    sessionLog: [], liftHistory: {},
    active: { id: "ses_switch", date: "2026-11-06", day: "fri",
      startedAt: Date.now() - 600000, endedAt: null, accSec: 600, runningSince: null, status: "active" }
  })));
  await page.reload();
}

test("the active day logs a set normally; a switched-to day is blocked from logging", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await seedFridaySession(page);

  /* actives day (Fri): doneBtn logs a set as usual */
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#exName")).toHaveText("Smith squat");
  await page.locator("#doneBtn").click();
  await expect(page.locator("#hint")).not.toContainText("switch back");
  let st = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).state["fri:0"]);
  expect(st.done).toBe(1);
  expect(st.sets.length).toBe(1);

  // reload lands on the day view (state persists), then switch to Saturday
  await page.reload();
  await page.locator("#dayNext").click();
  await expect(page.locator("#dayTitle")).toHaveText(/Sat/);

  // open Saturday's first lift and try to log — must be blocked with a hint
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#exName")).toHaveText("MTS front pulldown");
  await page.locator("#doneBtn").click();
  await expect(page.locator("#hint")).toContainText("switch back");

  /* no set must have been logged under Saturday (the mis-dated bank was the bug) */
  const satState = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    const rec = p.state["sat:0"];
    return { done: (rec && rec.done) || 0, sets: (rec && rec.sets ? rec.sets.length : 0) };
  });
  expect(satState.done).toBe(0);
  expect(satState.sets).toBe(0);

  expect(errors).toEqual([]);
});

async function seedFresh(page, day, split) {
  await page.goto(url);
  await page.evaluate(({ day, split }) => {
    localStorage.clear();
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: day, idx: 0, split: split, bodyweight: 165, bodyweightSet: false,
      state: {}, liftHistory: {}, sessionLog: []
    }));
  }, { day, split });
  await page.reload();
}

test("a fresh Monday session in the 4-day split adopts Friday and logs its set", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setSystemTime(new Date("2026-12-07T10:00:00")); // Monday
  await seedFresh(page, "mon", "4");
  await expect(page.locator("#dayTitle")).toContainText("Monday");

  await page.locator("#dayNext").click(); // mon → fri via chevrons
  await expect(page.locator("#dayTitle")).toContainText("Friday");
  await expect(page.locator("#daySummary")).toContainText("Training Friday today");
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).active.day)).toBe("fri");

  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await expect(page.locator("#hint")).not.toContainText("switch back");
  await page.locator("#skipRest").click();

  const saved = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    return { activeDay: p.active.day, activeDate: p.active.date, done: p.state["fri:0"].done, sets: p.state["fri:0"].sets.length };
  });
  expect(saved).toEqual({ activeDay: "fri", activeDate: "2026-12-07", done: 1, sets: 1 });
  expect(errors).toEqual([]);
});

test("a fresh Monday session in the 3-day split can change the off-day default and log Friday", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setSystemTime(new Date("2026-11-09T10:00:00")); // Monday, off day
  await seedFresh(page, "fri", "3");
  await expect(page.locator("#dayTitle")).toContainText("Friday");
  await expect(page.locator("#daySummary")).toContainText("Off day · logs as Friday");

  await page.locator("#dayNext").click(); // fri → sat via chevrons
  await expect(page.locator("#dayTitle")).toContainText("Saturday");
  await expect(page.locator("#daySummary")).toContainText("Off day · logs as Saturday");
  await expect(page.locator("#dayPrev")).toBeVisible();
  await page.locator("#dayPrev").click(); // sat → fri
  await expect(page.locator("#dayTitle")).toContainText("Friday");

  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await expect(page.locator("#hint")).not.toContainText("switch back");
  await page.locator("#skipRest").click();

  const saved = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    return { activeDay: p.active.day, done: p.state["fri:0"].done };
  });
  expect(saved).toEqual({ activeDay: "fri", done: 1 });
  expect(errors).toEqual([]);
});

test("a fresh Saturday session adopts Friday and logs its set", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setSystemTime(new Date("2026-11-07T10:00:00")); // Saturday
  await seedFresh(page, "sat", "3");
  await expect(page.locator("#dayTitle")).toContainText("Saturday");

  await page.locator('.daytab[data-day="fri"]').click();
  await expect(page.locator("#dayTitle")).toContainText("Friday");
  await expect(page.locator("#daySummary")).toContainText("Training Friday today");

  await page.locator(".liftrow").first().click();
  await expect(page.locator("#exName")).toHaveText("Smith squat");
  await page.locator("#doneBtn").click();
  await expect(page.locator("#hint")).not.toContainText("switch back");
  await page.locator("#skipRest").click();

  const saved = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    return { activeDay: p.active.day, done: p.state["fri:0"].done, satDone: (p.state["sat:0"] || {}).done || 0 };
  });
  expect(saved).toEqual({ activeDay: "fri", done: 1, satDone: 0 });
  expect(errors).toEqual([]);
});

test("after one set the session stays locked and another day shows the switch-back hint", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setSystemTime(new Date("2026-12-07T10:00:00")); // Monday
  await seedFresh(page, "mon", "4");

  await page.locator('.daytab[data-day="fri"]').click();
  await expect(page.locator("#dayTitle")).toContainText("Friday");
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").click();
  await page.locator("#backBtn").click();

  await page.locator('.daytab[data-day="sat"]').click();
  await expect(page.locator("#dayTitle")).toContainText("Saturday");
  await expect(page.locator("#daySummary")).toContainText("Session is Friday");
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await expect(page.locator("#hint")).toContainText("switch back");

  const saved = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    return { activeDay: p.active.day, friDone: p.state["fri:0"].done, satDone: (p.state["sat:0"] || {}).done || 0 };
  });
  expect(saved).toEqual({ activeDay: "fri", friDone: 1, satDone: 0 });
  expect(errors).toEqual([]);
});

test("finishing a chosen day records its session and Progress credits it once", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.setSystemTime(new Date("2026-12-07T10:00:00")); // Monday
  await seedFresh(page, "mon", "4");

  await page.locator('.daytab[data-day="fri"]').click();
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").click();
  await page.locator("#backBtn").click();
  await page.locator("#finishBtn").click();
  await expect(page.locator("#summary")).toBeVisible();

  const logged = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    const e = p.sessionLog[p.sessionLog.length - 1];
    return { day: e.day, date: e.date, activeDay: p.active.day };
  });
  expect(logged).toEqual({ day: "fri", date: "2026-12-07", activeDay: "fri" });

  await page.locator("#sumDone").click();
  await page.locator("#progressBtn").click();
  await expect(page.locator("#pDays")).toHaveText("0/4");
  await expect(page.locator("#pHeatCount")).toHaveText("1/32");
  const heat = page.locator("#heatmap .hweek").last().locator(".hday");
  await expect(heat.nth(0)).toHaveClass(/on/);   // Friday credited
  await expect(heat.nth(3)).not.toHaveClass(/on/); // Monday not credited
  await expect(page.locator('.daytab[data-day="fri"]')).toHaveClass(/partial/);
  await expect(page.locator('.daytab[data-day="mon"]')).toHaveClass(/today/);
  expect(errors).toEqual([]);
});

test("a fresh session adopts the selected day; switching back logs under it", async ({ page }) => {
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.setViewportSize({ width: 390, height: 844 });
  await seedFridaySession(page);

  await page.locator("#dayNext").click();           // fri → sat (fresh, so adopts sat)
  await expect(page.locator("#dayTitle")).toHaveText(/Sat/);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).active.day)).toBe("sat");
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#exName")).toHaveText("MTS front pulldown");
  await page.locator("#doneBtn").click();
  await expect(page.locator("#hint")).not.toContainText("switch back");

  const sat = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    return { day: p.active.day, done: p.state["sat:0"].done, sets: p.state["sat:0"].sets.length };
  });
  expect(sat).toEqual({ day: "sat", done: 1, sets: 1 });
  expect(errors).toEqual([]);
});