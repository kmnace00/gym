/* Viewport smoke test: the "one screen, no scroll" invariant is the one that
   has regressed repeatedly, so assert it at the two real device sizes.       */
const { test, expect } = require("@playwright/test");
const path = require("path");

const url = "file://" + path.resolve(__dirname, "..", "index.html");
const sizes = [{ width: 390, height: 667 }, { width: 390, height: 844 }];

for (const size of sizes) {
  test.describe(`viewport 390x${size.height}`, () => {
    test.use({ viewport: size });

    test("no vertical overflow through day → lift → rest → peek", async ({ page }) => {
      const errors = [];
      page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));

      const noOverflow = async () => {
        const ok = await page.evaluate(() => document.documentElement.scrollHeight <= window.innerHeight + 1);
        expect(ok, "page must not scroll").toBe(true);
      };

      await page.goto(url);
      await noOverflow();

      await page.locator(".liftrow").first().click();
      await expect(page.locator("#exName")).toBeVisible();
      await noOverflow();

      await page.locator("#doneBtn").click();
      await expect(page.locator("#timerBar")).toHaveClass(/active/);
      await noOverflow();

      // peek: the full workout list opens under the rest strip; opening the
      // current lift returns it in quiet mode (N11) — the set log is the
      // reference; the editor and Set Done wait for GO
      await page.locator("#detailsBtn").click();
      await expect(page.locator("#dayView")).toBeVisible();
      await noOverflow();
      await page.locator(".liftrow").first().click();
      await noOverflow();
      await expect(page.locator("#setLog")).toBeVisible();
      await expect(page.locator("#exName")).toBeHidden();
      await expect(page.locator("#doneBtn")).toBeHidden();

      expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
    });

    test("the set log keeps compact rows and leaves slack as empty space", async ({ page }) => {
      await page.goto(url);
      await page.locator(".liftrow").first().click();
      await expect(page.locator("#setLog .setrow")).toHaveCount(3);
      const m = await page.evaluate(() => {
        const rows = [...document.querySelectorAll("#setLog .setrow")];
        const rowH = rows.map((r) => r.getBoundingClientRect().height);
        const hs = rowH.map((h) => Math.round(h));
        const log = document.getElementById("setLog").getBoundingClientRect();
        const lastBottom = rows[rows.length - 1].getBoundingClientRect().bottom;
        const pillBottom = Math.max(
          ...[document.getElementById("undoSetBtn"), document.getElementById("resetLiftBtn")]
            .map((b) => b.getBoundingClientRect().bottom)
        );
        return {
          hs, rowsSum: rowH.reduce((a, b) => a + b, 0), logRaw: log.height,
          topInset: +(rows[0].getBoundingClientRect().top - log.top).toFixed(1),
          afterLast: +(log.bottom - lastBottom).toFixed(1),
          clear: +(rows[0].getBoundingClientRect().top - pillBottom).toFixed(1)
        };
      });
      const tallest = Math.max(...m.hs);
      const shortest = Math.min(...m.hs);
      expect(shortest, "rows must keep the 44px tap target").toBeGreaterThanOrEqual(44);
      expect(tallest, "a set row stays one compact line of content").toBeLessThanOrEqual(68);
      expect(m.topInset, "rows are top-aligned in the log").toBeLessThanOrEqual(2);
      expect(m.afterLast, "spare height is empty space after the last row").toBeGreaterThan(8);
      expect(m.logRaw, "the log still fills its region").toBeGreaterThanOrEqual(m.rowsSum + 2 * 4 - 1);
      expect(m.clear, "Undo/Restart (44px pills, in flow) must not touch the first set row").toBeGreaterThanOrEqual(1);
    });

    test("a long set log scrolls without stretching rows", async ({ page }) => {
      await page.goto(url);
      await page.evaluate(() => {
        const day = Gym.todayDay();
        localStorage.setItem("gym-tool-v2", JSON.stringify({
          v: 4, cur: day, idx: 0, state: {
            [day + ":0"]: {
              done: 12, load: 50, reps: 8, rir: 2,
              sets: Array.from({ length: 12 }, () => ({ load: 50, reps: 8, rir: 2 }))
            }
          }, liftHistory: {}
        }));
      });
      await page.reload();
      await page.locator(".liftrow").first().click();
      await expect(page.locator("#setLog .setrow")).toHaveCount(12);

      const m = await page.evaluate(() => {
        const log = document.getElementById("setLog");
        const rows = [...log.querySelectorAll(".setrow")];
        return {
          scrollH: log.scrollHeight,
          clientH: log.clientHeight,
          topInset: +(rows[0].getBoundingClientRect().top - log.getBoundingClientRect().top).toFixed(1),
          tallest: Math.max(...rows.map((r) => r.getBoundingClientRect().height))
        };
      });
      expect(m.scrollH, "a 12-set log must scroll").toBeGreaterThan(m.clientH);
      expect(m.topInset, "the first row stays at the top").toBeLessThanOrEqual(2);
      expect(m.tallest, "extra sets never stretch rows").toBeLessThanOrEqual(68);

      await page.locator("#setLog .setrow").last().scrollIntoViewIfNeeded();
      const lastVisible = await page.locator("#setLog .setrow").last().evaluate((el) => {
        const r = el.getBoundingClientRect(), lr = el.parentElement.getBoundingClientRect();
        return r.top >= lr.top - 1 && r.bottom <= lr.bottom + 1;
      });
      expect(lastVisible, "the last set must be reachable by scrolling the log").toBe(true);
    });

    test("no overflow with suggestion + sparkline + RIR hint (worst case)", async ({ page }) => {
      await page.goto(url);
      await page.evaluate(() => {
        const hist = [50, 52.5, 55].map((l, i) => ({ date: "2026-10-0" + (i + 1), load: l, reps: 6, rir: 2, hitTop: true, setsDone: 3 }));
        localStorage.setItem("gym-tool-v2", JSON.stringify({
          v: 2, cur: "fri", idx: 0,
          state: { "fri:0": { done: 0, load: 55, reps: 6, rir: 2, topHits: 0, lastRir: null } },
          liftHistory: { "fri:0": hist }
        }));
      });
      await page.reload();
      await page.locator(".liftrow").first().click();
      await expect(page.locator("#suggestLine")).toBeVisible();
      await page.locator("#trendToggle").click();
      await expect(page.locator("#sparkWrap")).toBeVisible();
      await expect(page.locator("#rirHint")).toBeVisible();
      const fits = await page.evaluate(() => {
        const r = document.getElementById("doneBtn").getBoundingClientRect();
        return document.documentElement.scrollHeight <= window.innerHeight + 1 && r.bottom <= window.innerHeight + 1 && r.top >= 0;
      });
      expect(fits, "Set Done must stay fully on-screen").toBe(true);

      // reset button + persistent undo pill must not push Set Done off-screen
      await page.locator("#doneBtn").click();
      await page.locator("#skipRest").click();
      await expect(page.locator("#undoSetBtn")).toBeEnabled();
      const fits2 = await page.evaluate(() => {
        const r = document.getElementById("doneBtn").getBoundingClientRect();
        return document.documentElement.scrollHeight <= window.innerHeight + 1 && r.bottom <= window.innerHeight + 1;
      });
      expect(fits2, "Set Done stays on-screen after a set").toBe(true);
    });
  });
}
