/* Nov 26, 2026: the split toggle — Menu switches between the 3-day Fri–Sun
   program and the new 4-day Upper/Lower ×2 program (Fri–Mon). The same lifts
   appear under new days with their banked history attached: records re-home
   by lift id, so a completed squat history shows on Saturday in 4-day mode
   and returns to Friday in 3-day mode. Nothing is reset by toggling.      */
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
  test.describe(`split toggle viewport 390x${size.height}`, () => {
    test.use({ viewport: size });

    test("3-day → 4-day: four tabs, Upper/Lower labels, history follows the lift; back → restored", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));

      await seed(page);
      /* default is the 3-day program: three day tabs, Friday is Push + Quads */
      await expect(page.locator(".daytab")).toHaveCount(3);
      await expect(page.locator("#dayTitle")).toContainText("Push + Quads");

      /* switch from the menu: a segmented control shows both splits, with
         the one in use highlighted (v347 — the old single "Split: …" button
         read as a status label, not an action) */
      await page.locator("#menuBtn").click();
      await expect(page.locator("#split3Btn")).toHaveClass(/on/);
      await expect(page.locator("#split3Btn")).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("#split4Btn")).not.toHaveClass(/on/);
      await expect(page.locator("#split4Btn")).toHaveAttribute("aria-pressed", "false");
      await page.locator("#split4Btn").click();
      await expect(page.locator("#split4Btn")).toHaveClass(/on/);
      await expect(page.locator("#split4Btn")).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("#split3Btn")).not.toHaveClass(/on/);
      await expect(page.locator("#modalMsg")).toContainText("4-day split on");
      /* tapping the split already in use changes nothing */
      await page.locator("#split4Btn").click();
      await expect(page.locator("#modalMsg")).toContainText("Already on the 4-day split");
      await page.locator("#modalClose").click();

      /* four tabs now; Friday is Upper A, and the week strip knows Monday */
      await expect(page.locator(".daytab")).toHaveCount(4);
      await expect(page.locator("#dayTitle")).toContainText("Upper A · Push");
      await expect(page.locator("#daySummary")).toContainText("7 lifts");
      await noOverflow(page);

      /* the squat's banked history moved with it to Saturday (Lower A) */
      await page.locator(".daytab[data-day='sat']").click();
      await expect(page.locator("#dayTitle")).toContainText("Lower A · Quads + Biceps");
      const satRow = page.locator(".liftrow").first();
      await expect(satRow).toContainText("Smith squat");
      await expect(satRow).toContainText("60"); // its last load came along
      await noOverflow(page);

      /* Monday exists as a real day: Lower B with the leg press first */
      await page.locator(".daytab[data-day='mon']").click();
      await expect(page.locator("#dayTitle")).toContainText("Lower B · Hinge + Glutes");
      await expect(page.locator(".liftrow").first()).toContainText("Leg press");
      await expect(page.locator(".liftrow")).toHaveCount(6);
      await noOverflow(page);

      /* switch back: the squat history is home on Friday again */
      await page.locator("#menuBtn").click();
      await page.locator("#split3Btn").click();
      await expect(page.locator("#split3Btn")).toHaveClass(/on/);
      await expect(page.locator("#modalMsg")).toContainText("3-day split on");
      await page.locator("#modalClose").click();
      await expect(page.locator(".daytab")).toHaveCount(3);
      /* setSplit lands on today when the selected 4-day day (mon) doesn't
         exist in 3-day — on Sat/Sun that's today's tab, not Friday's, so
         select Friday explicitly for the re-home check (date-robust) */
      await page.locator(".daytab[data-day='fri']").click();
      await expect(page.locator("#dayTitle")).toContainText("Push + Quads");
      const friRow = page.locator(".liftrow").first();
      await expect(friRow).toContainText("Smith squat");
      await expect(friRow).toContainText("60");

      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
      expect(saved.split).toBe("3");
      expect(saved.liftHistory["fri:0"]).toHaveLength(1);
      expect(errors).toEqual([]);
    });

    test("day rows stay compact — they never stretch to fill spare height (v347)", async ({ page }) => {
      await seed(page);
      const heights = await page.locator(".liftrow").evaluateAll((rows) => rows.map((r) => r.getBoundingClientRect().height));
      expect(heights.length).toBeGreaterThan(0);
      for (const h of heights) {
        expect(h, "lift row keeps the 44px tap target").toBeGreaterThanOrEqual(44);
        expect(h, "lift row must not stretch into a tall sparse card").toBeLessThanOrEqual(68);
      }
      await noOverflow(page);
    });

    test("clearing all data in 4-day mode re-points the program set immediately (v368)", async ({ page }) => {
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(url);
      /* v411: bodyweight is the signal that makes this seed a backup. */
      await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
        v: 5, cur: "fri", idx: 0, bodyweight: 165, state: {}, liftHistory: {}, split: "4"
      })));
      await page.reload();
      await expect(page.locator(".daytab")).toHaveCount(4);
      await page.locator("#menuBtn").click();
      await page.locator("#clearAll").click();
      await page.locator("#clearAll").click(); // two-tap confirm
      await expect(page.locator("#modalMsg")).toContainText("cleared");
      await page.locator("#modalClose").click();
      /* the cleared payload persists split "3", so the header must show the
         3-day set now — not only after a reload (pre-fix: 4 tabs beside "3") */
      await expect(page.locator(".daytab")).toHaveCount(3);
      await expect(page.locator(".daytab[data-day='mon']")).toHaveCount(0);
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
      expect(saved.split).toBe("3");
      await noOverflow(page);
      expect(errors).toEqual([]);
    });

    test("a live Monday session survives switching back to 3-day without crashing (v381)", async ({ page }) => {
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(url);
      await page.evaluate(() => {
        const d = new Date();
        const today = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
        localStorage.setItem("gym-tool-v2", JSON.stringify({
          v: 5, cur: "mon", idx: 0, split: "4",
          state: { "mon:0": { done: 1, load: 180, reps: 8, rir: 2, topHits: 0, lastRir: 2, sets: [{ load: 180, reps: 8, rir: 2 }], exId: "sun-leg-press" } },
          liftHistory: {},
          active: { id: "ses_mon", date: today, day: "mon", startedAt: Date.now(), endedAt: null, accSec: 60, runningSince: null, status: "active" }
        }));
      });
      await page.reload();
      await expect(page.locator(".daytab")).toHaveCount(4);
      await page.locator("#menuBtn").click();
      await page.locator("#split3Btn").click();
      await page.locator("#modalClose").click();
      await expect(page.locator(".daytab")).toHaveCount(3);
      /* the session day is re-homed into the 3-day program (leg press → Sunday) */
      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
      expect(saved.active.day).toBe("sun");
      /* and the next boot renders the same payload clean (pre-fix: throw forever) */
      await page.reload();
      await expect(page.locator(".daytab")).toHaveCount(3);
      /* the same broken state found at BOOT (a payload saved by the pre-fix
         build) self-heals through the boot call site too */
      await page.evaluate(() => {
        const p = JSON.parse(localStorage.getItem("gym-tool-v2"));
        p.active.day = "mon";
        localStorage.setItem("gym-tool-v2", JSON.stringify(p));
      });
      await page.reload();
      await expect(page.locator(".daytab")).toHaveCount(3);
      expect(errors).toEqual([]);
    });

    test("a full Monday workout in 4-day mode banks under Monday and shows in Progress (journey)", async ({ page }) => {
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.clock.install({ time: new Date("2026-12-07T10:00:00") }); // Monday
      await page.goto(url);
      await page.evaluate(() => {
        const now = Date.parse("2026-12-07T10:00:00");
        localStorage.setItem("gym-tool-v2", JSON.stringify({
          v: 5, cur: "mon", idx: 0, split: "4", state: {}, liftHistory: {},
          active: { id: "ses_mon", date: "2026-12-07", day: "mon", startedAt: now, endedAt: null, accSec: 0, runningSince: now, status: "active" }
        }));
      });
      await page.reload();
      await expect(page.locator(".daytab")).toHaveCount(4);
      await expect(page.locator(".daytab.today")).toHaveAttribute("data-day", "mon");
      await expect(page.locator("#dayTitle")).toContainText("Lower B · Hinge + Glutes");

      /* log the first lift fully, ending each rest immediately */
      await page.locator(".liftrow").first().click();
      const target = parseInt(/of (\d+)/.exec(await page.locator("#setCount").textContent())[1], 10);
      for (let i = 0; i < target; i++) {
        await page.locator("#doneBtn").click();
        await page.clock.runFor(400);
        await page.locator("#skipRest").click();
        await page.clock.runFor(400);
      }
      await page.locator("#backBtn").click();
      await page.locator("#finishBtn").click();
      await expect(page.locator("#sumTitle")).toContainText("Mon — partial, 1 of 6 lifts");
      await expect(page.locator("#sumSets")).toHaveText(String(target));
      await page.locator("#sumDone").click();

      const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
      expect(saved.active.day).toBe("mon");
      expect(saved.active.status).toBe("complete");
      const last = saved.sessionLog[saved.sessionLog.length - 1];
      expect(last.day).toBe("mon");
      expect(last.date).toBe("2026-12-07");

      /* Progress knows about it: one training day lit in the 8-week window */
      await page.locator("#progressBtn").click();
      await expect(page.locator("#pDays")).toHaveText("0/4");
      await expect(page.locator("#pHeatCount")).toHaveText("1/32");
      expect(errors).toEqual([]);
    });

    test("restoring a snapshot that changes the split repaints the split control at once (v369)", async ({ page }) => {
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(url);
      await page.evaluate(() => {
        /* v411: bodyweight is the signal that makes this seed a backup. */
        localStorage.setItem("gym-tool-v2", JSON.stringify({
          v: 5, cur: "fri", idx: 0, bodyweight: 165, state: {}, liftHistory: {}, split: "4"
        }));
        localStorage.setItem("gym-tool-v2-snapshot", JSON.stringify({
          at: Date.now(), label: "pre-reset-day",
          payload: {
            v: 5, cur: "fri", idx: 0, state: {}, liftHistory: {}, split: "3", sessionLog: [],
            active: { id: "ses_snap", date: "2026-11-01", day: "fri", startedAt: null, endedAt: null, accSec: 0, runningSince: null, status: "active" }
          }
        }));
      });
      await page.reload();
      await expect(page.locator(".daytab")).toHaveCount(4);
      await page.locator("#menuBtn").click();
      await expect(page.locator("#split4Btn")).toHaveAttribute("aria-pressed", "true");
      await page.locator("#restoreSnapshot").click();
      await expect(page.locator("#modalMsg")).toContainText("Snapshot restored");
      /* the restore adopted the snapshot's 3-day split while the menu stayed
         open — the segmented control must say so now, not on reopen
         (pre-fix: split4 still aria-pressed="true") */
      await expect(page.locator("#split4Btn")).toHaveAttribute("aria-pressed", "false");
      await expect(page.locator("#split3Btn")).toHaveAttribute("aria-pressed", "true");
      await expect(page.locator("#split3Btn")).toHaveClass(/on/);
      await page.locator("#modalClose").click();
      await expect(page.locator(".daytab")).toHaveCount(3);
      await noOverflow(page);
      expect(errors).toEqual([]);
    });

    test("a payload saved in 4-day mode reopens in 4-day mode", async ({ page }) => {
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(url);
      /* v411: bodyweight is the signal that makes this seed a backup. */
      await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
        v: 5, cur: "mon", idx: 0, bodyweight: 165, state: {}, liftHistory: {}, split: "4"
      })));
      await page.reload();
      await expect(page.locator(".daytab")).toHaveCount(4);
      await expect(page.locator("#dayTitle")).toContainText("Lower B · Hinge + Glutes");
      await noOverflow(page);
      expect(errors).toEqual([]);
    });

    test("restoring a 3-day backup while viewing Monday succeeds with an undo snapshot (round 12)", async ({ page }) => {
      const errors = [];
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(url);
      await page.evaluate(() => localStorage.setItem("gym-tool-v2", JSON.stringify({
        v: 5, cur: "mon", idx: 0, bodyweight: 165, state: {}, liftHistory: {}, split: "4"
      })));
      await page.reload();
      await expect(page.locator(".daytab")).toHaveCount(4);
      await page.locator("#menuBtn").click();
      const backup = JSON.stringify({ v: 5, cur: "fri", idx: 0, bodyweight: 165, state: {}, sessionLog: [],
        liftHistory: { "fri:0": [{ date: "2026-11-01", load: 60, reps: 6, rir: 2, hitTop: false, setsDone: 3, exId: "fri-smith-squat" }] } });
      await page.setInputFiles("#replaceFile", { name: "b.json", mimeType: "application/json", buffer: Buffer.from(backup) });
      await expect(page.locator("#modalMsg")).toContainText("Backup restored");
      await expect(page.locator(".daytab")).toHaveCount(3);
      const snap = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2-snapshot")));
      expect(snap.undo[0].label).toBe("pre-restore");
      expect(snap.undo[0].payload.split).toBe("4");
      expect(errors).toEqual([]);
    });
  });
}
