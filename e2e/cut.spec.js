/* GYM-29: the trimmed Menu, no backup nag or estimate line, direct-download
   save-failure recovery, hidden undo, and the kept workout controls. */
const { test, expect } = require("@playwright/test");
const path = require("path");
const fs = require("fs");

const url = "file://" + path.resolve(__dirname, "..", "index.html");

async function seed(page, obj) {
  await page.goto(url);
  await page.evaluate((o) => localStorage.setItem("gym-tool-v2", JSON.stringify(o)), obj);
  await page.reload();
}

async function menuSettled(page) {
  await page.waitForFunction(() => {
    const card = document.querySelector(".modal-card");
    return card && !card.classList.contains("sheet-settle") && getComputedStyle(card).transform === "none";
  });
}

const sizes = [{ width: 390, height: 667 }, { width: 390, height: 844 }];

const removedIds = [
  "exportCopy", "exportDownload", "exportCsv", "shareSummary",
  "importBtn", "importFile", "replaceBtn", "replaceFile",
  "calibInfo", "calibReset",
  "modalFoot", "screenFoot", "backupBar", "backupBarText", "backupBarSave", "backupBarDismiss", "sumEst"
];

for (const size of sizes) {
  test.describe(`trimmed Menu 390x${size.height}`, () => {
    test.use({ viewport: size });

    test("removed Menu controls and helpers are absent", async ({ page }) => {
      await page.goto(url);
      for (const id of removedIds) {
        expect(await page.evaluate((i) => document.getElementById(i), id), `#${id} must be removed`).toBeNull();
      }
      await expect(page.locator(".needs-backup")).toHaveCount(0);
      await expect(page.locator(".bbdismiss")).toHaveCount(0);
      const removedHelpers = await page.evaluate(() => {
        const s = window.Gym || {};
        return ["importRaw", "markBackup", "backupAgeDays", "backupDue", "mergePayload", "prepareMerge", "importMerge"].filter((k) => typeof s[k] !== "undefined");
      });
      expect(removedHelpers).toEqual([]);
      expect(await page.evaluate(() => typeof window.Gym.exportPayload)).toBe("function");
      await expect(page.locator("#menuBtn")).not.toContainText("Back up tonight");
      await expect(page.locator("body")).not.toContainText("Back up tonight");
      await page.locator("#menuBtn").click();
      await expect(page.locator(".modal-card")).toBeVisible();
      expect(await page.evaluate(() => {
        const card = document.querySelector(".modal-card");
        return Array.from(card.children).filter((el) => el.getClientRects().length && (el.matches(".modalrow, .modalbtn, .splitseg"))).length;
      }), "fresh Menu has 7 visible rows; hidden undo is the 8th").toBe(7);
      await expect(page.locator("#restoreSnapshot")).toBeHidden();
    });

    test("the trimmed Menu fits one screen with and without Undo", async ({ page }) => {
      await seed(page, {
        v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
        state: { "fri:0": { load: 60, reps: 6, rir: 2, done: 1, topHits: 0, lastRir: 2, exId: "fri-smith-squat", sets: [{ load: 60, reps: 6, rir: 2 }] } },
        liftHistory: {}, sessionLog: []
      });
      await page.locator("#menuBtn").click();
      await menuSettled(page);
      const fits = async () => page.evaluate(() => {
        const card = document.querySelector(".modal-card");
        const r = card.getBoundingClientRect();
        return { scrollH: card.scrollHeight, clientH: card.clientHeight, top: r.top, bottom: r.bottom, vh: window.innerHeight };
      });
      let m = await fits();
      expect(m.scrollH, "fresh Menu has no scroll").toBeLessThanOrEqual(m.clientH + 1);
      expect(m.top).toBeGreaterThanOrEqual(0);
      expect(m.bottom).toBeLessThanOrEqual(m.vh);

      await expect(page.locator("#restoreSnapshot")).toBeHidden();
      await page.locator("#resetDay").click();
      await page.locator("#resetDay").click();
      await expect(page.locator("#restoreSnapshot")).toBeVisible();
      await expect(page.locator("#restoreSnapshot")).toContainText("Undo Reset day");
      expect(await page.evaluate(() => {
        const card = document.querySelector(".modal-card");
        return Array.from(card.children).filter((el) => el.getClientRects().length && (el.matches(".modalrow, .modalbtn, .splitseg"))).length;
      }), "Menu with Undo visible has 8 rows").toBe(8);
      m = await fits();
      expect(m.scrollH, "Menu with Undo visible still fits without scrolling").toBeLessThanOrEqual(m.clientH + 1);
      expect(m.top).toBeGreaterThanOrEqual(0);
      expect(m.bottom).toBeLessThanOrEqual(m.vh);
    });

    test("no backup nag, no estimate line, and the summary has no estimate", async ({ page }) => {
      const errors = [];
      page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));
      await seed(page, {
        v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
        lastBackup: 0,
        state: {}, sessionLog: [],
        liftHistory: { "fri:0": [{ date: "2026-11-01", load: 50, reps: 6, rir: 2, hitTop: true, setsDone: 3 }] }
      });
      await expect(page.locator("#backupBar")).toHaveCount(0);
      await expect(page.locator(".needs-backup")).toHaveCount(0);
      await expect(page.locator("body")).not.toContainText("Back up tonight");
      await expect(page.locator("#sumEst")).toHaveCount(0);

      await page.locator(".liftrow").first().click();
      await page.locator("#doneBtn").click();
      await page.locator("#skipRest").click();
      await page.locator("#backBtn").click();
      await page.locator("#finishBtn").click();
      await expect(page.locator("#summary")).toBeVisible();
      await expect(page.locator("#summary")).not.toContainText("Back up tonight");
      await expect(page.locator("#summary")).not.toContainText("Estimated");
      expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
    });

    test("a failed save downloads a JSON backup in one tap, without the Menu", async ({ page }) => {
      await page.goto(url);
      await page.locator(".liftrow").first().click();
      await page.evaluate(() => {
        const orig = Storage.prototype.setItem;
        Storage.prototype.setItem = function (k, v) {
          if (String(k) === "gym-tool-v2") throw new Error("QuotaExceededError");
          return orig.call(this, k, v);
        };
      });
      await page.locator("#doneBtn").click();
      await expect(page.locator("#saveBar")).toBeVisible();
      await expect(page.locator("#saveBarText")).toContainText("Couldn't save");
      await expect(page.locator("#saveBarAction")).toHaveText("Export");
      await expect(page.locator("#modal")).toBeHidden();

      const dateKey = await page.evaluate(() => Gym.dateKey());
      const downloadPromise = page.waitForEvent("download");
      await page.locator("#saveBarAction").click();
      const dl = await downloadPromise;
      expect(dl.suggestedFilename()).toBe("gym-backup-" + dateKey + ".json");
      const body = JSON.parse(fs.readFileSync(await dl.path(), "utf8"));
      expect(body.v).toBe(5);
      const logged = Object.values(body.state).filter((r) => (r.sets || []).length === 1);
      expect(logged.length, "the downloaded copy holds the just-logged set").toBe(1);
      await expect(page.locator("#modal"), "the Menu never opens for the download").toBeHidden();
    });

    test("Reset day then hidden undo restores the day", async ({ page }) => {
      await seed(page, {
        v: 5, cur: "fri", idx: 0, bodyweight: 165, bodyweightSet: false,
        state: { "fri:0": { load: 60, reps: 6, rir: 2, done: 1, topHits: 0, lastRir: 2, exId: "fri-smith-squat", sets: [{ load: 60, reps: 6, rir: 2 }] } },
        liftHistory: {}, sessionLog: []
      });
      await page.locator("#menuBtn").click();
      await page.locator("#resetDay").click();
      await page.locator("#resetDay").click();
      await expect(page.locator("#modalMsg")).toContainText("Day reset");
      let stored = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
      expect(stored.state["fri:0"].done).toBe(0);
      expect(stored.state["fri:0"].sets).toEqual([]);
      await expect(page.locator("#restoreSnapshot")).toBeVisible();
      await expect(page.locator("#restoreSnapshot")).toContainText("Undo Reset day");
      await page.locator("#restoreSnapshot").click();
      await expect(page.locator("#modalMsg")).toContainText("Snapshot restored");
      stored = await page.evaluate(() => JSON.parse(localStorage.getItem("gym-tool-v2")));
      expect(stored.state["fri:0"].done).toBe(1);
      expect(stored.state["fri:0"].sets).toHaveLength(1);
    });

    test("workout controls still work: log, rest, adjust, finish and progress", async ({ page }) => {
      const errors = [];
      page.on("console", (msg) => { if (msg.type() === "error") errors.push(msg.text()); });
      page.on("pageerror", (e) => errors.push(String(e)));
      await page.goto(url);
      await page.locator(".liftrow").first().click();
      await page.locator("#loadUp").click();
      await page.locator("#repUp").click();
      await page.locator("#doneBtn").click();
      await expect(page.locator("#app")).toHaveClass(/resting/);
      await page.locator("#skipRest").click();
      await expect(page.locator("#app")).not.toHaveClass(/resting/);
      await expect(page.locator("#setCount")).toContainText("Set 2 of 3");
      await page.locator("#doneBtn").click();
      await page.locator("#skipRest").click();
      await page.locator("#backBtn").click();
      await expect(page.locator("#finishBtn")).toBeVisible();
      await page.locator("#finishBtn").click();
      await expect(page.locator("#summary")).toBeVisible();
      await expect(page.locator("#sumSets")).toHaveText("2");
      await page.locator("#sumDone").click();
      await page.locator("#progressBtn").click();
      await expect(page.locator("#progressView")).toBeVisible();
      await expect(page.locator("#pSets")).toHaveText("2");
      expect(errors.filter((e) => !/vibrate|AudioContext/i.test(e))).toEqual([]);
    });
  });
}
