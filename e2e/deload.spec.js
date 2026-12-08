/* B6-09: deload week — started from the menu, it cuts every lift to 60% of
   its sets, takes ~10% off the suggested load, banners the day view, stamps
   banked entries, and ends from the same menu. */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");
const sizes = [{ width: 390, height: 667 }, { width: 390, height: 844 }];

async function seed(page) {
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, state: {},
    liftHistory: {
      "fri:0": [
        { date: "2026-11-01", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 3, exId: "fri-smith-squat" }
      ]
    }
  })));
  await page.reload();
}

async function noOverflow(page) {
  const ok = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
  expect(ok, "page must not scroll").toBe(true);
}

for (const size of sizes) {
  test.describe(`deload week viewport 390x${size.height}`, () => {
    test.use({ viewport: size });

    test("start → banner, 2-set targets, reduced suggestion, deload bank; end → normal", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));

      await seed(page);
      await expect(page.locator("#deloadBar")).toBeHidden();

      /* start the week from the menu beside the bodyweight control */
      await page.locator("#menuBtn").click();
      await expect(page.locator("#deloadStart")).toBeVisible();
      await expect(page.locator("#deloadEnd")).toBeHidden();
      await page.locator("#deloadStart").click();
      await page.locator("#modalClose").click();

      await expect(page.locator("#deloadBar")).toBeVisible();
      await expect(page.locator("#deloadBar")).toContainText("Deload week — fewer sets, ~10% lighter, stop ~2 reps earlier.");
      await noOverflow(page);

      /* the day row must show the deload cut, not the planned 3 sets (v160) */
      await expect(page.locator(".liftrow").first().locator(".liftmeta")).toContainText("2×");

      /* the 3-set lift now completes at 2 sets, and the suggestion is 10% lighter */
      await page.locator(".liftrow").first().click();
      await expect(page.locator("#setCount")).toHaveText("Set 1 of 2");
      await expect(page.locator("#suggestText")).toContainText("Deload week → ");
      await expect(page.locator("#suggestText")).toContainText("55"); // 60 × 0.9 = 54 → 55 at a 2.5 step
      await noOverflow(page);

      await page.locator("#doneBtn").click();
      await page.locator("#skipRest").click();
      await page.locator("#doneBtn").click();
      await page.locator("#skipRest").click();

      const banked = await page.evaluate(() => {
        const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
        const arr = p.liftHistory["fri:0"] || [];
        return { deloadSince: p.deloadSince, entry: arr[arr.length - 1] };
      });
      expect(banked.deloadSince, "the start date is stored").toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(banked.entry.deload, "the banked entry is stamped as a deload").toBe(true);
      expect(banked.entry.setsDone).toBe(2);

      /* the day row shows the lift complete at the reduced target */
      await page.locator("#backBtn").click();
      await expect(page.locator("#liftList .liftrow").first()).toHaveClass(/done/);

      /* end the week → new targets and no banner */
      await page.locator("#menuBtn").click();
      await expect(page.locator("#deloadEnd")).toBeVisible();
      await expect(page.locator("#deloadStart")).toBeHidden();
      await page.locator("#deloadEnd").click();
      await page.locator("#modalClose").click();
      await expect(page.locator("#deloadBar")).toBeHidden();
      await noOverflow(page);

      await page.locator(".liftrow").first().click();
      await expect(page.locator("#setCount")).toHaveText("Set 3 of 3");
      await expect(page.locator("#suggestText")).not.toContainText("Deload week → ");

      expect(errors, "no console errors").toEqual([]);
    });

    test("a deload plan lifts an assisted lift sitting at 0 help (v374)", async ({ page }) => {
      await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
      await page.goto(url);
      await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
        v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false, deloadSince: "2026-11-06",
        state: {}, sessionLog: [],
        liftHistory: { "fri:7": [{ date: "2026-11-01", load: 0, reps: 6, rir: 2, hitTop: true, setsDone: 3, exId: "fri-weighted-dip" }] }
      })));
      await page.reload();
      await page.locator("#planBtn").click();
      const load = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).state["fri:7"].load);
      expect(load, "assisted deload = more help, even from 0").toBe(2.5);
      await page.locator(".liftrow").nth(7).click();
      await expect(page.locator("#suggestText")).toContainText("Deload week →");
    });
  });
}

test("rest Up next follows a deload toggle (U134)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
  await page.goto(url);
  await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
    v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false, deloadSince: "2026-11-06",
    state: { "fri:0": { done: 0, load: 60, reps: 6, rir: 2, sets: [] } },
    liftHistory: {}, sessionLog: []
  })));
  await page.reload();
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click(); // rest after set 1; deload target is 2
  await expect(page.locator("#restNext")).toContainText("Set 2 of 2");
  await page.locator("#detailsBtn").click(); // peek reveals the header/menu
  await page.locator("#menuBtn").click();
  await page.locator("#deloadEnd").click();
  await page.locator("#modalClose").click();
  await expect(page.locator("#restPrepName")).toContainText("Set 2 of 3");
  await expect(page.locator("#restNext")).toContainText("Set 2 of 3"); // stale pre-fix
});

test("undo after ending a deload drops the banked snapshot (U128)", async ({ page }) => {
  await page.clock.install({ time: new Date("2026-11-06T10:00:00") });
  const sets = [{ load: 60, reps: 6, rir: 2 }, { load: 60, reps: 6, rir: 2 }];
  await page.goto(url);
  await page.evaluate((sets) => {
    localStorage.setItem("gym-tool-v2", JSON.stringify({
      v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
      deloadSince: "2026-11-06",
      state: { "fri:0": { load: 60, reps: 6, rir: 2, done: 2, topHits: 0, lastRir: 2, exId: "fri-smith-squat", sets: sets } },
      liftHistory: { "fri:0": [
        { date: "2026-10-30", load: 55, reps: 6, rir: 2, hitTop: false, setsDone: 3, exId: "fri-smith-squat" },
        { date: "2026-11-06", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 2, sets: sets, exId: "fri-smith-squat", deload: true }
      ] },
      sessionLog: [],
      active: { id: "s1", date: "2026-11-06", day: "fri", startedAt: Date.now() - 600000, endedAt: null, accSec: 600, runningSince: null, status: "active" }
    }));
  }, sets);
  await page.reload();
  await page.locator("#menuBtn").click();
  await expect(page.locator("#deloadEnd")).toBeVisible();
  await page.locator("#deloadEnd").click();
  await page.locator("#modalClose").click();
  await page.locator(".liftrow").first().click();
  await expect(page.locator("#setCount")).toHaveText("Set 3 of 3"); // deload target was 2

  await page.locator("#undoSetBtn").click();
  const hist = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")).liftHistory["fri:0"]);
  expect(hist.length).toBe(1); // pre-fix: the 2-set deload snapshot stays
  expect(hist[0].date).toBe("2026-10-30");
});

test("the rest screen's Up next counts the deload sets, not the programme's (v183)", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await seed(page);
  await page.locator("#menuBtn").click();
  await page.locator("#deloadStart").click();
  await page.locator("#modalClose").click();
  await expect(page.locator("#deloadBar")).toBeVisible();

  /* complete lift 0 at its deload target (2 sets) → inter-lift rest */
  await page.locator(".liftrow").first().click();
  await page.locator("#doneBtn").click();
  await page.locator("#skipRest").click();
  await page.locator("#doneBtn").click();

  /* the headline must agree with the day row / lift view / prep card: the
     next lift is a 2-set deload lift, not the programme's 3 sets. */
  await expect(page.locator("#restNext")).toContainText("Up next — Smith incline press · 2 × 6");
  await expect(page.locator("#restPrepName")).toContainText("Set 1 of 2");
});
