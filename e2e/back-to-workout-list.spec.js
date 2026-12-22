/* GYM-37: the rest screen's ‹ Back opens the full workout list (#dayView) in
   one tap, keeps a pending GO advance while the list is only being viewed,
   and GO from the list opens the lift the user is about to do.            */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");
const sizes = [{ width: 390, height: 667 }, { width: 390, height: 844 }];

async function seed(page, obj) {
  await page.goto(url);
  await page.evaluate((o) => localStorage.setItem("gym-tool-v2", JSON.stringify(o)), obj);
  await page.reload();
}

function basePayload(day, date, state, idx) {
  return {
    v: 5, cur: day, idx: idx || 0, bodyweight: 165, bodyweightSet: false,
    state, liftHistory: {}, sessionLog: [],
    active: { id: "ses_back", date, day, startedAt: Date.now() - 1200000, endedAt: null, accSec: 1200, runningSince: null, status: "active" }
  };
}

function setsFor(ex, load, count) {
  const out = [];
  for (let i = 0; i < count; i++) out.push({ load: load, reps: ex.r, rir: ex.rir });
  return out;
}

for (const size of sizes) {
  test.describe(`rest Back and full workout list 390x${size.height}`, () => {
    test.use({ viewport: size });

    test("‹ Back opens the full workout list under the rest strip; Hide and Escape return to rest", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
      await page.goto(url);
      const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
      const ex = await page.evaluate((d) => Gym.DAYS[d].ex, day);
      const state = {};
      state[day + ":0"] = { done: ex[0].s, load: ex[0].load, reps: ex[0].r, rir: ex[0].rir, exId: ex[0].id, sets: setsFor(ex[0], ex[0].load, ex[0].s) };
      state[day + ":6"] = { done: 1, load: ex[6].load, reps: ex[6].r, rir: ex[6].rir, exId: ex[6].id, sets: setsFor(ex[6], ex[6].load, 1) };
      await seed(page, basePayload(day, date, state, 6));

      await page.locator('.liftrow[data-i="6"]').click();
      await expect(page.locator("#liftView")).toBeVisible();
      await page.locator("#doneBtn").click(); // logs set 2 of 3 -> rest starts mid-lift
      await expect(page.locator("#timerBar")).toHaveClass(/active/);

      const btn = page.locator("#detailsBtn");
      await expect(btn).toHaveText("‹ Back");
      await expect(btn).toHaveAttribute("aria-expanded", "false");

      await btn.click(); // one tap opens the full workout list
      await expect(page.locator("#dayView")).toBeVisible();
      await expect(page.locator("#liftView")).toBeHidden();
      await expect(page.locator("#app")).toHaveClass(/resting/);
      await expect(page.locator("#app")).toHaveClass(/show-details/);
      await expect(page.locator("#timerBar")).toBeVisible();
      await expect(page.locator("#timerBar")).toHaveClass(/active/);
      await expect(btn).toHaveText("Hide workout");
      await expect(btn).toHaveAttribute("aria-expanded", "true");

      const list = await page.evaluate(() => {
        const rows = [...document.querySelectorAll("#liftList .liftrow")];
        const listEl = document.getElementById("liftList");
        const lb = listEl.getBoundingClientRect();
        const now = document.querySelector("#liftList .liftrow.now");
        const nb = now ? now.getBoundingClientRect() : null;
        return {
          total: rows.length,
          doneMarks: rows.filter((r) => r.classList.contains("done")).length,
          nowIndex: now ? now.getAttribute("data-i") : null,
          nowVisible: !!nb && nb.top >= lb.top - 1 && nb.bottom <= lb.bottom + 1,
          scrollTop: listEl.scrollTop,
          overflow: document.documentElement.scrollHeight - window.innerHeight
        };
      });
      expect(list.total, "every lift of the day is in the list").toBe(8);
      expect(list.doneMarks, "completed lifts are marked done").toBeGreaterThanOrEqual(1);
      expect(list.nowIndex, "the current lift row is outlined").toBe("6");
      expect(list.nowVisible, "the current lift row is scrolled into view").toBe(true);
      expect(list.scrollTop, "the list scrolled to reach a lower current lift").toBeGreaterThan(0);
      expect(list.overflow, "the peek does not scroll the page").toBeLessThanOrEqual(1);

      // Escape returns to the full rest screen with focus on the Back button
      await page.keyboard.press("Escape");
      await expect(page.locator("#app")).not.toHaveClass(/show-details/);
      await expect(page.locator("#app")).toHaveClass(/resting/);
      await expect(page.locator("#dayView")).toBeHidden();
      await expect(btn).toBeFocused();
      await expect(btn).toHaveText("‹ Back");
      await expect(btn).toHaveAttribute("aria-expanded", "false");

      // Hide workout closes it too
      await btn.click();
      await expect(page.locator("#dayView")).toBeVisible();
      await btn.click();
      await expect(page.locator("#app")).not.toHaveClass(/show-details/);
      await expect(page.locator("#dayView")).toBeHidden();
      await expect(page.locator("#timerBar")).toHaveClass(/active/);

      expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
    });

    test("viewing the list keeps a pending GO advance; GO opens the next lift", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
      await page.goto(url);
      const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
      const ex = await page.evaluate((d) => Gym.DAYS[d].ex, day);
      const state = {};
      state[day + ":0"] = { done: ex[0].s - 1, load: ex[0].load, reps: ex[0].r, rir: ex[0].rir, exId: ex[0].id, sets: setsFor(ex[0], ex[0].load, ex[0].s - 1) };
      await seed(page, basePayload(day, date, state, 0));

      await page.locator('.liftrow[data-i="0"]').click();
      await page.locator("#doneBtn").click(); // completes lift 0 -> pending advance
      await expect(page.locator("#timerBar")).toHaveClass(/active/);
      await page.locator("#detailsBtn").click();
      await expect(page.locator("#dayView")).toBeVisible();

      await page.clock.fastForward(190000);
      await expect(page.locator("#timerBar")).toHaveClass(/go/);
      await expect(page.locator("#skipRest")).toHaveText("Next lift"); // pending advance survived viewing the list

      await page.locator("#skipRest").click(); // GO action
      await expect(page.locator("#app")).not.toHaveClass(/resting/);
      await expect(page.locator("#liftView")).toBeVisible();
      await expect(page.locator("#dayView")).toBeHidden();
      await expect(page.locator("#exName")).toHaveText(ex[1].n);
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).idx)).toBe(1);

      expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
    });

    test("GO from the list mid-lift opens the current lift (Start next set)", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
      await page.goto(url);
      const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
      const ex = await page.evaluate((d) => Gym.DAYS[d].ex, day);
      const state = {};
      state[day + ":0"] = { done: ex[0].s - 1, load: ex[0].load, reps: ex[0].r, rir: ex[0].rir, exId: ex[0].id, sets: setsFor(ex[0], ex[0].load, ex[0].s - 1) };
      state[day + ":1"] = { done: 1, load: ex[1].load, reps: ex[1].r, rir: ex[1].rir, exId: ex[1].id, sets: setsFor(ex[1], ex[1].load, 1) };
      await seed(page, basePayload(day, date, state, 1));

      await page.locator('.liftrow[data-i="1"]').click();
      await page.locator("#doneBtn").click(); // set 2 of 3 -> rest stays mid-lift
      await expect(page.locator("#timerBar")).toHaveClass(/active/);
      await page.locator("#detailsBtn").click();
      await expect(page.locator("#dayView")).toBeVisible();

      await page.clock.fastForward(140000);
      await expect(page.locator("#timerBar")).toHaveClass(/go/);
      await expect(page.locator("#skipRest")).toHaveText("Start next set");

      await page.locator("#skipRest").click();
      await expect(page.locator("#app")).not.toHaveClass(/resting/);
      await expect(page.locator("#liftView")).toBeVisible();
      await expect(page.locator("#exName")).toHaveText(ex[1].n);
      await expect(page.locator("#setCount")).toContainText("Set 3 of 3");
      await expect(page.locator("#doneBtn")).toBeVisible();
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).idx)).toBe(1);

      expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
    });

    test("GO from the list on the last open lift keeps the two-tap Finish guard", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
      await page.goto(url);
      const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
      const ex = await page.evaluate((d) => Gym.DAYS[d].ex, day);
      const state = {};
      ex.forEach((e, i) => {
        const n = i === ex.length - 1 ? e.s - 1 : e.s;
        state[day + ":" + i] = { done: n, load: e.load, reps: e.r, rir: e.rir, exId: e.id, sets: setsFor(e, e.load, n) };
      });
      await seed(page, basePayload(day, date, state, ex.length - 1));

      await page.locator('.liftrow[data-i="' + (ex.length - 1) + '"]').click();
      await page.locator("#doneBtn").click(); // completes the last open lift
      await expect(page.locator("#timerBar")).toHaveClass(/active/);
      await page.locator("#detailsBtn").click();
      await expect(page.locator("#dayView")).toBeVisible();

      await page.clock.fastForward(140000);
      await expect(page.locator("#timerBar")).toHaveClass(/go/);
      await expect(page.locator("#skipRest")).toHaveText("Finish");

      await page.locator("#skipRest").click(); // first tap arms, no summary yet
      await expect(page.locator("#skipRest")).toHaveText("Tap again to finish");
      await expect(page.locator("#summary")).toBeHidden();

      await page.locator("#skipRest").click(); // second tap finishes
      await expect(page.locator("#summary")).toBeVisible();
      await expect(page.locator("#app")).not.toHaveClass(/resting/);

      expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
    });

    test("opening a lift from the list keeps the list reachable from the lift's header Back", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
      await page.goto(url);
      const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
      const ex = await page.evaluate((d) => Gym.DAYS[d].ex, day);
      const state = {};
      state[day + ":1"] = { done: 1, load: ex[1].load, reps: ex[1].r, rir: ex[1].rir, exId: ex[1].id, sets: setsFor(ex[1], ex[1].load, 1) };
      await seed(page, basePayload(day, date, state, 1));

      await page.locator('.liftrow[data-i="1"]').click();
      await page.locator("#doneBtn").click();
      await expect(page.locator("#timerBar")).toHaveClass(/active/);
      await page.locator("#detailsBtn").click();
      await expect(page.locator("#dayView")).toBeVisible();

      await page.locator('.liftrow[data-i="1"]').click(); // open the current lift from the list
      await expect(page.locator("#liftView")).toBeVisible();
      await expect(page.locator("#setLog")).toBeVisible();
      await expect(page.locator("#backBtn")).toBeVisible();
      await expect(page.locator("#timerBar")).toContainText("Hide workout");

      await page.locator("#backBtn").click(); // header Back returns to the full list
      await expect(page.locator("#dayView")).toBeVisible();
      await expect(page.locator("#liftList .liftrow.now")).toHaveAttribute("data-i", "1");
      await expect(page.locator("#timerBar")).toBeVisible();

      expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
    });

    test("opening a lift from the list cancels the pending advance; GO opens the lift about to be done", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
      await page.goto(url);
      const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
      const ex = await page.evaluate((d) => Gym.DAYS[d].ex, day);
      const state = {};
      state[day + ":0"] = { done: ex[0].s - 1, load: ex[0].load, reps: ex[0].r, rir: ex[0].rir, exId: ex[0].id, sets: setsFor(ex[0], ex[0].load, ex[0].s - 1) };
      await seed(page, basePayload(day, date, state, 0));

      await page.locator('.liftrow[data-i="0"]').click();
      await page.locator("#doneBtn").click(); // completes lift 0 -> pending advance
      await expect(page.locator("#timerBar")).toHaveClass(/active/);
      await page.locator("#detailsBtn").click();
      await expect(page.locator("#dayView")).toBeVisible();

      await page.locator('.liftrow[data-i="1"]').click(); // manual navigation cancels pending
      await expect(page.locator("#liftView")).toBeVisible();
      await page.locator("#backBtn").click();
      await expect(page.locator("#dayView")).toBeVisible();

      await page.clock.fastForward(190000);
      await expect(page.locator("#timerBar")).toHaveClass(/go/);
      await expect(page.locator("#skipRest"), "the pending advance was cancelled by opening a lift").toHaveText("Start next set");

      await page.locator("#skipRest").click();
      await expect(page.locator("#app")).not.toHaveClass(/resting/);
      await expect(page.locator("#liftView")).toBeVisible();
      await expect(page.locator("#exName")).toHaveText(ex[1].n);

      expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
    });

    test("switching day or opening Progress from the list cancels the pending advance", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
      await page.goto(url);
      const { day, date } = await page.evaluate(() => ({ day: Gym.todayDay(), date: Gym.dateKey() }));
      const ex = await page.evaluate((d) => Gym.DAYS[d].ex, day);
      const state = {};
      state[day + ":0"] = { done: ex[0].s - 1, load: ex[0].load, reps: ex[0].r, rir: ex[0].rir, exId: ex[0].id, sets: setsFor(ex[0], ex[0].load, ex[0].s - 1) };
      state[day + ":1"] = { done: ex[1].s - 1, load: ex[1].load, reps: ex[1].r, rir: ex[1].rir, exId: ex[1].id, sets: setsFor(ex[1], ex[1].load, ex[1].s - 1) };
      await seed(page, basePayload(day, date, state, 0));

      await page.locator('.liftrow[data-i="0"]').click();
      await page.locator("#doneBtn").click(); // completes lift 0 -> pending advance
      await expect(page.locator("#timerBar")).toHaveClass(/active/);
      await page.locator("#detailsBtn").click();
      await expect(page.locator("#dayView")).toBeVisible();

      await page.locator('[data-day="sat"]').click(); // switching day cancels pending
      await expect(page.locator("#liftList .liftrow.now")).toHaveAttribute("data-i", "0");
      await page.locator('[data-day="' + day + '"]').click(); // back to the session day; idx = first open lift
      await expect(page.locator("#liftList .liftrow.now")).toHaveAttribute("data-i", "1");
      await page.clock.fastForward(190000);
      await expect(page.locator("#timerBar")).toHaveClass(/go/);
      await expect(page.locator("#skipRest"), "switching day cleared the pending advance").toHaveText("Start next set");
      await page.locator("#skipRest").click();
      await expect(page.locator("#app")).not.toHaveClass(/resting/);
      await expect(page.locator("#liftView")).toBeVisible();
      await expect(page.locator("#exName")).toHaveText(ex[1].n);

      await page.locator("#doneBtn").click(); // completes lift 1 -> pending advance again
      await expect(page.locator("#timerBar")).toHaveClass(/active/);
      await page.locator("#detailsBtn").click();
      await expect(page.locator("#dayView")).toBeVisible();
      await page.locator("#progressBtn").click(); // Progress also cancels pending
      await expect(page.locator("#progressView")).toBeVisible();
      await page.clock.fastForward(190000);
      await expect(page.locator("#timerBar")).toHaveClass(/go/);
      await expect(page.locator("#skipRest"), "opening Progress cleared the pending advance").toHaveText("Start next set");
      await page.locator("#skipRest").click();
      await expect(page.locator("#app")).not.toHaveClass(/resting/);
      await expect(page.locator("#progressView")).toBeVisible();

      expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e)), "no console errors").toEqual([]);
    });
  });
}
