/* Nov 13 Phase 1, group 4 (N10): set timestamps and the edited mark end to end. */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");

async function seed(page, { doneMap = {} } = {}) {
  const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
  await page.evaluate(({ day, date, doneMap }) => {
    const ex = Gym.DAYS[day].ex;
    const state = {};
    ex.forEach((e, i) => {
      const done = doneMap[i] || 0;
      const sets = [];
      for (let k = 0; k < done; k++) {
        sets.push({ load: e.load || 0, reps: e.r, rir: e.rir, t: Date.now() - (done - k) * 240000 });
      }
      state[day + ":" + i] = { done, load: e.load || 0, reps: e.r, rir: e.rir, sets };
    });
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 4, cur: day, idx: 0, bodyweight: 75, state, liftHistory: {}, sessionLog: [],
      active: { id: "ses_p3", date, day, startedAt: Date.now() - 5400000, endedAt: null, accSec: 5400, runningSince: Date.now(), status: "active" }
    }));
  }, { day, date, doneMap });
  await page.reload();
}

test("a logged set carries a timestamp", async ({ page }) => {
  await page.goto(url);
  await seed(page, {});
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  const t = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    const key = Object.keys(p.state).find((k) => (p.state[k].sets || []).length);
    return p.state[key].sets[0].t;
  });
  expect(typeof t).toBe("number");
  expect(Math.abs(Date.now() - t)).toBeLessThan(60000);
});

test("editing a set marks it edited and keeps its timestamp", async ({ page }) => {
  await page.goto(url);
  await seed(page, { doneMap: { 0: 1 } });
  const before = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    return p.state["fri:0"] ? p.state["fri:0"].sets[0].t : p.state[Object.keys(p.state)[0]].sets[0].t;
  });
  await page.locator(".liftrow").first().click();
  await page.locator("#setLog .setrow").first().click(); // enter edit on set 1
  await page.locator("#repUp").click();
  await page.locator("#doneBtn").click(); // Done editing
  const after = await page.evaluate(() => {
    const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
    const key = Object.keys(p.state).find((k) => (p.state[k].sets || []).length);
    return p.state[key].sets[0];
  });
  expect(after.edited).toBe(true);
  expect(after.t).toBe(before);
});
